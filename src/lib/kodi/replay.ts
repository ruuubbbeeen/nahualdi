import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";

type Seen = Map<string, number>;
const g = globalThis as typeof globalThis & { __kodiReplay?: Seen; __kodiSweep?: number };

function memoryClaim(id: string, now: number): "new" | "replay" {
  if (!id) return "replay";
  const seen = (g.__kodiReplay ??= new Map());
  if (seen.size > 300) {
    for (const [key, until] of seen) if (until <= now) seen.delete(key);
  }
  const until = seen.get(id);
  if (until && until > now) return "replay";
  if (!until && seen.size >= 2000) return "replay";
  seen.set(id, now + 24 * 60 * 60 * 1000);
  return "new";
}

function memoryRelease(id: string) {
  g.__kodiReplay?.delete(id);
}

export async function claimNonce(id: string): Promise<"new" | "replay"> {
  const now = Date.now();
  if (memoryClaim(id, now) === "replay") return "replay";
  try {
    const sql = await getSql();
    const hash = createHash("sha256").update(id).digest("hex");
    const until = now + 24 * 60 * 60 * 1000;
    const inserted = await sql<{ id_hash: string }>`insert into kodi_nonce (id_hash, until_ms) values (${hash}, ${until}) on conflict (id_hash) do nothing returning id_hash`;
    if (inserted.length === 0) {
      memoryRelease(id);
      return "replay";
    }
    g.__kodiSweep = (g.__kodiSweep ?? 0) + 1;
    if (g.__kodiSweep % 25 === 0) await sql`delete from kodi_nonce where until_ms < ${now}`;
  } catch {
    /* esta copia ya lo reservó */
  }
  return "new";
}

export async function releaseNonce(id: string) {
  memoryRelease(id);
  try {
    const sql = await getSql();
    const hash = createHash("sha256").update(id).digest("hex");
    await sql`delete from kodi_nonce where id_hash = ${hash}`;
  } catch {
    /* ya se soltó en memoria */
  }
}
