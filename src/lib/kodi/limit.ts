import { createHash } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { getSql } from "@/lib/db";

type Bucket = { n: number; reset: number };
const buckets = new Map<string, Bucket>();

function memoryAllow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > 300) {
    for (const [name, row] of buckets) {
      if (row.reset <= now) buckets.delete(name);
    }
  }
  const row = buckets.get(key);
  if (!row || row.reset <= now) {
    if (!row && buckets.size >= 500) return false;
    buckets.set(key, { n: 1, reset: now + windowMs });
    return true;
  }
  if (row.n >= max) return false;
  row.n += 1;
  return true;
}

export async function allow(key: string, max: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  const reset = now + windowMs;
  try {
    const sql = await getSql();
    const rows = await sql<{ n: number }>`
      insert into kodi_bucket (bucket_key, n, reset_ms) values (${key}, 1, ${reset})
      on conflict (bucket_key) do update set
        n = case when kodi_bucket.reset_ms <= ${now} then 1 else kodi_bucket.n + 1 end,
        reset_ms = case when kodi_bucket.reset_ms <= ${now} then ${reset} else kodi_bucket.reset_ms end
      returning n`;
    if (now % 23 === 0) await sql`delete from kodi_bucket where reset_ms < ${now}`;
    return Number(rows[0]?.n ?? 1) <= max;
  } catch {
    return memoryAllow(key, max, windowMs);
  }
}

export function clientBucket(label: string): string {
  let ip = "local";
  try {
    ip = (getRequest().headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim().slice(0, 64) || "local";
  } catch {
    ip = "local";
  }
  return `${label}:${createHash("sha256").update(ip).digest("hex").slice(0, 16)}`;
}
