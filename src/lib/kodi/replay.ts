import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";

type Seen = { id: string; until: number };
const g = globalThis as typeof globalThis & { __kodiReplay?: Seen[]; __kodiSweep?: number };

function memoryClaim(id: string, now: number): "new" | "replay" {
  const until = now + 24 * 60 * 60 * 1000;
  const live = (g.__kodiReplay ?? []).filter((row) => row.until > now);
  g.__kodiReplay = live;
  if (!id || live.some((row) => row.id === id)) return "replay";
  live.push({ id, until });
  if (live.length > 2000) live.splice(0, live.length - 2000);
  return "new";
}

function memoryRelease(id: string) {
  const rows = g.__kodiReplay;
  if (!rows) return;
  const at = rows.findIndex((row) => row.id === id);
  if (at >= 0) rows.splice(at, 1);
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
