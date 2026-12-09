import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";
import { amountMatches } from "@/lib/kodi/guard";

export type InboxEvent = { transactionId: string; qrId: string; amountCents: number; numRef: string; merchantHash: string };

export type ChargeRow = { id: string; merchantHash: string; amountCents: number; numRef: string };

const g = globalThis as typeof globalThis & { __kodiInbox?: InboxEvent[]; __kodiSweep?: number };
g.__kodiInbox ??= [];

async function sweep(sql: Awaited<ReturnType<typeof getSql>>, now: number) {
  g.__kodiSweep = (g.__kodiSweep ?? 0) + 1;
  if (g.__kodiSweep % 25 !== 0) return;
  const month = now - 30 * 24 * 60 * 60 * 1000;
  try {
    await sql`delete from kodi_charge where until_ms < ${now}`;
    await sql`delete from kodi_payment where until_ms < ${now}`;
    await sql`delete from kodi_link_use where until_ms < ${now}`;
    await sql`delete from kodi_vaquita_pay where until_ms < ${now}`;
    await sql`delete from kodi_audit where at_ms < ${month}`;
  } catch {
    /* la limpieza no bloquea el cobro */
  }
}

export function merchantHash(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

export async function recordCharge(input: { id: string; merchantHash: string; kind: "qr" | "push"; numRef: string; amountCents: number; concept: string }) {
  const now = Date.now();
  const until = now + 48 * 60 * 60 * 1000;
  const sql = await getSql();
  await sweep(sql, now);
  await sql`insert into kodi_charge (id, merchant_hash, kind, num_ref, amount_cents, concept, created_ms, until_ms)
    values (${input.id}, ${input.merchantHash}, ${input.kind}, ${input.numRef}, ${input.amountCents}, ${input.concept.slice(0, 40)}, ${now}, ${until})
    on conflict (id) do nothing`;
  const saved = await sql<{ amount_cents: number; merchant_hash: string }>`
    select amount_cents, merchant_hash from kodi_charge where id = ${input.id} and until_ms > ${now}`;
  const row = saved[0];
  if (!row || row.merchant_hash !== input.merchantHash || !amountMatches(Number(row.amount_cents), input.amountCents)) {
    throw new Error("charge_not_stored");
  }
}

export async function findCharge(qrId: string, numRef: string, amountCents: number | null): Promise<ChargeRow | null> {
  const sql = await getSql();
  const now = Date.now();
  const rows = await sql<{ id: string; merchant_hash: string; amount_cents: number; num_ref: string }>`
    select id, merchant_hash, amount_cents, num_ref from kodi_charge
    where until_ms > ${now} and (id = ${qrId} or (${numRef} <> '' and num_ref = ${numRef}))
    order by case when id = ${qrId} then 0 else 1 end, created_ms desc
    limit 5`;
  const exact = rows.find((row) => row.id === qrId);
  const near = (cents: number) => amountCents != null && amountMatches(amountCents, Number(cents));
  if (exact) {
    if (!near(exact.amount_cents)) return null;
    return { id: exact.id, merchantHash: exact.merchant_hash, amountCents: Number(exact.amount_cents), numRef: exact.num_ref };
  }
  const hits = rows.filter((row) => near(row.amount_cents));
  if (hits.length !== 1) return null;
  const byAmount = hits[0];
  return { id: byAmount.id, merchantHash: byAmount.merchant_hash, amountCents: Number(byAmount.amount_cents), numRef: byAmount.num_ref };
}

export async function ownedCharge(merchant: string, qrId: string, numRef: string): Promise<ChargeRow | null> {
  if (!merchant) return null;
  const sql = await getSql();
  const now = Date.now();
  const rows = await sql<{ id: string; merchant_hash: string; amount_cents: number; num_ref: string }>`
    select id, merchant_hash, amount_cents, num_ref from kodi_charge
    where merchant_hash = ${merchant} and until_ms > ${now} and (id = ${qrId} or (${numRef} <> '' and num_ref = ${numRef}))
    order by case when id = ${qrId} then 0 else 1 end, created_ms desc
    limit 1`;
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, merchantHash: row.merchant_hash, amountCents: Number(row.amount_cents), numRef: row.num_ref };
}

export async function pushIdsFor(merchant: string, numRef: string): Promise<string[]> {
  if (!merchant || !/^\d{1,7}$/.test(numRef)) return [];
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    select id from kodi_charge
    where merchant_hash = ${merchant} and kind = 'push' and num_ref = ${numRef} and until_ms > ${Date.now()}
    limit 3`;
  return rows.map((row) => row.id).filter((id) => id !== numRef);
}

export async function roomFor(merchant: string, cents: number): Promise<"ok" | "capped" | "down"> {
  if (!merchant) return "ok";
  const raw = Number(process.env.NAHUALDI_DAILY_CAP_CENTS ?? 5_000_000);
  const cap = Number.isFinite(raw) && raw >= 100 ? Math.min(Math.floor(raw), 100_000_000) : 5_000_000;
  try {
    const sql = await getSql();
    const since = Date.now() - 24 * 60 * 60 * 1000;
    const rows = await sql<{ total: number }>`
      select coalesce(sum(amt), 0) as total from (
        select max(amount_cents) as amt from kodi_charge
        where merchant_hash = ${merchant} and created_ms > ${since}
        group by num_ref
      ) same_ref`;
    return Number(rows[0]?.total ?? 0) + cents <= cap ? "ok" : "capped";
  } catch {
    return "down";
  }
}

export async function audit(merchant: string, action: string, detail: string) {
  try {
    const sql = await getSql();
    const now = Date.now();
    await sql`insert into kodi_audit (at_ms, merchant_hash, action, detail) values (${now}, ${merchant.slice(0, 80)}, ${action.slice(0, 40)}, ${detail.replace(/[\u0000-\u001F]/g, "").slice(0, 160)})`;
    await sweep(sql, now);
  } catch {
    /* la bitácora no bloquea el cobro */
  }
}

export async function vaquitaPays(merchant: string, ids: string[]) {
  const clean = [...new Set(ids.map((id) => String(id)).filter((id) => /^[\w-]{8,40}$/.test(id)))].slice(0, 20);
  if (!/^[kd][a-f0-9]{32,64}$/.test(merchant) || clean.length === 0) return [];
  try {
    const sql = await getSql();
    const now = Date.now();
    const marks = clean.map((_, i) => `$${i + 2}`).join(", ");
    const rows = await sql.query<{ vaquita_id: string; name: string; amount_cents: number; num_ref: string; concept: string }>(
      `select vaquita_id, name, amount_cents, num_ref, concept from kodi_vaquita_pay where merchant = $1 and vaquita_id in (${marks}) and until_ms > $${clean.length + 2} limit 40`,
      [merchant, ...clean, now],
    );
    return rows.map((row) => ({ vaquitaId: row.vaquita_id, name: row.name, amountCents: Number(row.amount_cents), numRef: row.num_ref, concept: row.concept }));
  } catch {
    return [];
  }
}

export async function rememberPayment(event: InboxEvent) {
  if (!g.__kodiInbox?.some((row) => row.transactionId === event.transactionId)) {
    g.__kodiInbox = [event, ...(g.__kodiInbox ?? [])].slice(0, 100);
  }
  try {
    const sql = await getSql();
    const now = Date.now();
    const until = now + 48 * 60 * 60 * 1000;
    await sweep(sql, now);
    await sql`insert into kodi_payment (transaction_id, qr_id, amount_cents, num_ref, until_ms, merchant_hash)
      values (${event.transactionId}, ${event.qrId}, ${event.amountCents}, ${event.numRef}, ${until}, ${event.merchantHash})
      on conflict (transaction_id) do nothing`;
  } catch {
    /* la copia local alcanza */
  }
}

export async function paymentsFor(merchant: string, qrId: string, numRef: string): Promise<InboxEvent[]> {
  if (!merchant) return [];
  const local = (g.__kodiInbox ?? []).filter((row) => row.merchantHash === merchant && (row.qrId === qrId || (numRef !== "" && row.numRef === numRef)));
  if (local.some((row) => row.qrId === qrId)) return local.slice(0, 20);
  const seen = new Set(local.map((row) => row.transactionId));
  const merged = [...local];
  try {
    const sql = await getSql();
    const now = Date.now();
    const rows = await sql<{ transaction_id: string; qr_id: string; amount_cents: number; num_ref: string; merchant_hash: string }>`
      select transaction_id, qr_id, amount_cents, num_ref, merchant_hash from kodi_payment
      where merchant_hash = ${merchant} and until_ms > ${now} and (qr_id = ${qrId} or (${numRef} <> '' and num_ref = ${numRef}))
      limit 20`;
    for (const row of rows) {
      if (seen.has(row.transaction_id)) continue;
      merged.push({
        transactionId: row.transaction_id,
        qrId: row.qr_id,
        amountCents: Number(row.amount_cents),
        numRef: row.num_ref,
        merchantHash: row.merchant_hash,
      });
    }
  } catch {
    /* seguimos con esta copia */
  }
  return merged.slice(0, 20);
}
