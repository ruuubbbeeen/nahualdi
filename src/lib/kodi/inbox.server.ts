import { getSql } from "@/lib/db";

export type InboxEvent = { transactionId: string; qrId: string; amountCents: number; numRef: string; merchant: string };

const g = globalThis as typeof globalThis & { __kodiInbox?: InboxEvent[]; __kodiPaySweep?: number };
g.__kodiInbox ??= [];

export async function rememberPayment(event: InboxEvent) {
  if (!g.__kodiInbox?.some((row) => row.transactionId === event.transactionId)) {
    g.__kodiInbox = [event, ...(g.__kodiInbox ?? [])].slice(0, 100);
  }
  try {
    const sql = await getSql();
    const now = Date.now();
    const until = now + 48 * 60 * 60 * 1000;
    g.__kodiPaySweep = (g.__kodiPaySweep ?? 0) + 1;
    if (g.__kodiPaySweep % 25 === 0) await sql`delete from kodi_payment where until_ms < ${now}`;
    await sql`insert into kodi_payment (transaction_id, qr_id, amount_cents, num_ref, until_ms, merchant) values (${event.transactionId}, ${event.qrId}, ${event.amountCents}, ${event.numRef}, ${until}, ${event.merchant}) on conflict (transaction_id) do nothing`;
  } catch {
    /* la copia local alcanza */
  }
}

export async function paymentsFor(merchant: string, qrId: string, numRef: string): Promise<InboxEvent[]> {
  if (!merchant) return [];
  const local = (g.__kodiInbox ?? []).filter((row) => row.merchant === merchant && (row.qrId === qrId || (numRef !== "" && row.numRef === numRef)));
  if (local.some((row) => row.qrId === qrId)) return local.slice(0, 20);
  const seen = new Set(local.map((row) => row.transactionId));
  const merged = [...local];
  try {
    const sql = await getSql();
    const now = Date.now();
    const rows = await sql<{ transaction_id: string; qr_id: string; amount_cents: number; num_ref: string; merchant: string }>`
      select transaction_id, qr_id, amount_cents, num_ref, merchant from kodi_payment
      where merchant = ${merchant} and until_ms > ${now} and (qr_id = ${qrId} or (${numRef} <> '' and num_ref = ${numRef}))
      limit 20`;
    for (const row of rows) {
      if (seen.has(row.transaction_id)) continue;
      merged.push({ transactionId: row.transaction_id, qrId: row.qr_id, amountCents: Number(row.amount_cents), numRef: row.num_ref, merchant: row.merchant });
    }
  } catch {
    /* seguimos con esta copia */
  }
  return merged.slice(0, 20);
}
