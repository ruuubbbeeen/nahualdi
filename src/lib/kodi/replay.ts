import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";

type Seen = { until: number };
const g = globalThis as typeof globalThis & { __kodiReplayMap?: Map<string, Seen>; __kodiSweep?: number };

function replayMap(): Map<string, Seen> {
  g.__kodiReplayMap ??= new Map();
  return g.__kodiReplayMap;
}

function memoryClaim(id: string, now: number): "new" | "replay" {
  if (!id) return "replay";
  const map = replayMap();
  const hit = map.get(id);
  if (hit && hit.until > now) return "replay";
  if (map.size > 2000) {
    for (const [key, row] of map) {
      if (row.until <= now) map.delete(key);
    }
    if (map.size > 2000) {
      const oldest = map.keys().next().value;
      if (oldest) map.delete(oldest);
    }
  }
  map.set(id, { until: now + 24 * 60 * 60 * 1000 });
  return "new";
}

function memoryRelease(id: string) {
  replayMap().delete(id);
}

export async function claimNonce(id: string): Promise<"new" | "replay" | "down"> {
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
    memoryRelease(id);
    return "down";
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
