import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";
import { amountMatches } from "@/lib/kodi/guard";

const DAY = 24 * 60 * 60 * 1000;

export type ChargeRow = {
  id: string;
  merchant: string;
  num_ref: string;
  amount_cents: number;
  concept: string;
};

export function dailyCapCents(): number {
  const raw = Number(process.env.NAHUALDI_DAILY_CAP_CENTS ?? 5_000_000);
  if (!Number.isFinite(raw) || raw < 100) return 5_000_000;
  return Math.min(Math.floor(raw), 100_000_000);
}

export async function audit(merchant: string, action: string, detail: string) {
  try {
    const sql = await getSql();
    const now = Date.now();
    await sql`insert into kodi_audit (at_ms, merchant, action, detail) values (${now}, ${merchant.slice(0, 80)}, ${action.slice(0, 40)}, ${detail.replace(/[\u0000-\u001F]/g, "").slice(0, 160)})`;
    if (now % 17 === 0) await sql`delete from kodi_audit where at_ms < ${now - 14 * DAY}`;
  } catch {
    /* la bitácora no bloquea el cobro */
  }
}

export async function roomFor(merchant: string, cents: number): Promise<boolean> {
  try {
    const sql = await getSql();
    const since = Date.now() - DAY;
    const rows = await sql<{ total: number }>`select coalesce(sum(amount_cents), 0) as total from kodi_charge where merchant = ${merchant} and created_ms > ${since}`;
    return Number(rows[0]?.total ?? 0) + cents <= dailyCapCents();
  } catch {
    return true;
  }
}

export async function recordCharge(row: ChargeRow) {
  const sql = await getSql();
  const now = Date.now();
  await sql`insert into kodi_charge (id, merchant, num_ref, amount_cents, concept, created_ms, until_ms) values (${row.id}, ${row.merchant}, ${row.num_ref}, ${row.amount_cents}, ${row.concept}, ${now}, ${now + 2 * DAY}) on conflict (id) do nothing`;
  await audit(row.merchant, "charge_created", `${row.amount_cents} ${row.id}`);
}

export async function findCharge(qrId: string, numRef: string, amountCents: number): Promise<ChargeRow | null> {
  const sql = await getSql();
  const now = Date.now();
  const rows = await sql<ChargeRow>`select id, merchant, num_ref, amount_cents, concept from kodi_charge where until_ms > ${now} and (id = ${qrId} or (${numRef} <> '' and num_ref = ${numRef})) limit 8`;
  const byId = rows.find((row) => row.id === qrId);
  if (byId) return amountMatches(byId.amount_cents, amountCents) ? byId : null;
  const hits = rows.filter((row) => amountMatches(row.amount_cents, amountCents));
  return hits.length === 1 ? hits[0] : null;
}

export async function findOwnCharge(merchant: string, qrId: string, numRef: string): Promise<ChargeRow | null> {
  const sql = await getSql();
  const now = Date.now();
  const rows = await sql<ChargeRow>`select id, merchant, num_ref, amount_cents, concept from kodi_charge where merchant = ${merchant} and until_ms > ${now} and (id = ${qrId} or (${numRef} <> '' and num_ref = ${numRef})) limit 4`;
  return rows.find((row) => row.id === qrId) ?? (rows.length === 1 ? rows[0] : null);
}

export async function claimLink(sig: string, untilMs: number): Promise<boolean> {
  const hash = createHash("sha256").update(sig).digest("hex");
  const sql = await getSql();
  const inserted = await sql<{ sig_hash: string }>`insert into kodi_link_use (sig_hash, until_ms) values (${hash}, ${untilMs}) on conflict (sig_hash) do nothing returning sig_hash`;
  return inserted.length > 0;
}

export async function noteVaquita(row: { vaquitaId: string; merchant: string; name: string; amountCents: number; numRef: string; concept: string }) {
  if (!/^[\w-]{8,40}$/.test(row.vaquitaId)) return;
  const id = createHash("sha256").update(`${row.merchant}|${row.vaquitaId}|${row.numRef}`).digest("hex").slice(0, 40);
  const sql = await getSql();
  const until = Date.now() + 7 * DAY;
  await sql`insert into kodi_vaquita_pay (id, vaquita_id, merchant, name, amount_cents, num_ref, concept, until_ms) values (${id}, ${row.vaquitaId}, ${row.merchant}, ${row.name.slice(0, 40)}, ${row.amountCents}, ${row.numRef}, ${row.concept.slice(0, 40)}, ${until}) on conflict (id) do nothing`;
}

export async function vaquitaRows(merchant: string, ids: string[]) {
  const clean = [...new Set(ids.filter((id) => /^[\w-]{8,40}$/.test(id)))].slice(0, 20);
  if (!merchant || clean.length === 0) return [];
  try {
    const sql = await getSql();
    const now = Date.now();
    const marks = clean.map((_, i) => `$${i + 2}`).join(", ");
    const rows = await sql.query<{ vaquita_id: string; name: string; amount_cents: number; num_ref: string; concept: string }>(
      `select vaquita_id, name, amount_cents, num_ref, concept from kodi_vaquita_pay where merchant = $1 and vaquita_id in (${marks}) and until_ms > $${clean.length + 2} limit 40`,
      [merchant, ...clean, now],
    );
    return rows.map((row) => ({
      vaquitaId: row.vaquita_id,
      name: row.name,
      amountCents: Number(row.amount_cents),
      numRef: row.num_ref,
      concept: row.concept,
    }));
  } catch {
    return [];
  }
}
