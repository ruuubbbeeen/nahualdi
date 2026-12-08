import { createHash } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";
import { getSql } from "@/lib/db";

type Bucket = { n: number; reset: number };
const buckets = new Map<string, Bucket>();
const g = globalThis as typeof globalThis & { __kodiRateSweep?: number };

export function allow(key: string, max: number, windowMs: number): boolean {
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

/** Same window as `allow`, but the count lives in Postgres so another server copy cannot reset it. */
export async function allowDurable(key: string, max: number, windowMs: number): Promise<boolean> {
  if (!allow(key, max, windowMs)) return false;
  try {
    const sql = await getSql();
    const now = Date.now();
    const reset = now + windowMs;
    const rows = await sql<{ n: number }>`
      insert into kodi_rate (bucket, n, reset_ms) values (${key}, 1, ${reset})
      on conflict (bucket) do update set
        n = case when kodi_rate.reset_ms <= ${now} then 1 else kodi_rate.n + 1 end,
        reset_ms = case when kodi_rate.reset_ms <= ${now} then ${reset} else kodi_rate.reset_ms end
      returning n`;
    g.__kodiRateSweep = (g.__kodiRateSweep ?? 0) + 1;
    if (g.__kodiRateSweep % 25 === 0) await sql`delete from kodi_rate where reset_ms < ${now}`;
    return Number(rows[0]?.n ?? max + 1) <= max;
  } catch {
    return false;
  }
}

export function ipFrom(headers: { get(name: string): string | null }): string {
  const one = (value: string | null | undefined) => {
    const hop = (value ?? "").split(",").map((part) => part.trim()).filter(Boolean).at(-1) ?? "";
    return hop.length > 0 && hop.length <= 64 ? hop : "";
  };
  return one(headers.get("x-real-ip")) || one(headers.get("x-vercel-forwarded-for")) || one(headers.get("x-forwarded-for")) || "local";
}

export function clientBucket(label: string): string {
  let ip = "local";
  try {
    ip = ipFrom(getRequest().headers);
  } catch {
    ip = "local";
  }
  return `${label}:${createHash("sha256").update(ip).digest("hex").slice(0, 16)}`;
}
