import { createHash } from "node:crypto";
import { getRequest } from "@tanstack/react-start/server";

type Bucket = { n: number; reset: number };
const buckets = new Map<string, Bucket>();

export function allow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > 300) {
    for (const [name, row] of buckets) {
      if (row.reset <= now) buckets.delete(name);
    }
  }
  const row = buckets.get(key);
  if (!row || row.reset <= now) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return true;
  }
  if (row.n >= max) return false;
  row.n += 1;
  return true;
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
