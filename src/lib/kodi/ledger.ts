import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";
import { ownedCharge } from "@/lib/kodi/inbox.server";

export { audit, recordCharge, roomFor } from "@/lib/kodi/inbox.server";

export async function findOwnCharge(merchant: string, qrId: string, numRef: string) {
  return ownedCharge(merchant, qrId, numRef);
}

/** One-time claim for a signed cobro link. False when it was already used. */
export async function claimLink(sig: string, untilMs: number): Promise<boolean> {
  const hash = createHash("sha256").update(sig).digest("hex");
  const sql = await getSql();
  const inserted = await sql<{ sig_hash: string }>`
    insert into kodi_link_use (sig_hash, until_ms) values (${hash}, ${untilMs})
    on conflict (sig_hash) do nothing returning sig_hash`;
  return inserted.length > 0;
}

export async function noteVaquita(input: { vaquita: string; merchant: string; name: string; amountCents: number; numRef: string; concept: string }) {
  if (!/^[\w-]{8,40}$/.test(input.vaquita) || !/^[kd][a-f0-9]{32,64}$/.test(input.merchant)) return;
  const id = createHash("sha256").update(`${input.merchant}|${input.vaquita}|${input.numRef}`).digest("hex").slice(0, 40);
  const until = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const sql = await getSql();
  await sql`
    insert into kodi_vaquita_pay (id, vaquita_id, merchant, name, amount_cents, num_ref, concept, until_ms)
    values (${id}, ${input.vaquita}, ${input.merchant}, ${input.name.slice(0, 40)}, ${input.amountCents}, ${input.numRef}, ${input.concept.slice(0, 40)}, ${until})
    on conflict (id) do nothing`;
}
