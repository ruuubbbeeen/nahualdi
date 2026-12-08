import { getSql } from "@/lib/db";

export type InboxEvent = { transactionId: string; qrId: string; amountCents: number; numRef: string };

const g = globalThis as typeof globalThis & { __kodiInbox?: InboxEvent[] };
g.__kodiInbox ??= [];

export async function rememberPayment(event: InboxEvent) {
  if (!g.__kodiInbox?.some((row) => row.transactionId === event.transactionId)) {
    g.__kodiInbox = [event, ...(g.__kodiInbox ?? [])].slice(0, 100);
  }
  try {
    const sql = await getSql();
    const until = Date.now() + 48 * 60 * 60 * 1000;
    await sql`delete from kodi_payment where until_ms < ${Date.now()}`;
    await sql`insert into kodi_payment (transaction_id, qr_id, amount_cents, num_ref, until_ms) values (${event.transactionId}, ${event.qrId}, ${event.amountCents}, ${event.numRef}, ${until}) on conflict (transaction_id) do nothing`;
  } catch {
    /* la copia local alcanza */
  }
}

export async function paymentsFor(qrId: string, numRef: string): Promise<InboxEvent[]> {
  const local = (g.__kodiInbox ?? []).filter((row) => row.qrId === qrId || (numRef !== "" && row.numRef === numRef));
  const seen = new Set(local.map((row) => row.transactionId));
  const merged = [...local];
  try {
    const sql = await getSql();
    const now = Date.now();
    const rows = await sql<{ transaction_id: string; qr_id: string; amount_cents: number; num_ref: string }>`
      select transaction_id, qr_id, amount_cents, num_ref from kodi_payment
      where until_ms > ${now} and (qr_id = ${qrId} or (${numRef} <> '' and num_ref = ${numRef}))
      limit 20`;
    for (const row of rows) {
      if (seen.has(row.transaction_id)) continue;
      merged.push({ transactionId: row.transaction_id, qrId: row.qr_id, amountCents: row.amount_cents, numRef: row.num_ref });
    }
  } catch {
    /* seguimos con esta copia */
  }
  return merged.slice(0, 20);
}
