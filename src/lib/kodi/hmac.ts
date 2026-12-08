import { createHmac, timingSafeEqual } from "node:crypto";

function keyOf(secret: string): Buffer | null {
  const raw = secret.trim().startsWith("whsec_") ? secret.trim().slice(6) : secret.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length >= 16 ? key : null;
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

export function verifyWebhookHmac(input: { secret?: string; id: string; timestamp: string; signature: string; raw: string; nowMs?: number }): "missing" | "ok" | "bad" {
  if (!input.secret?.trim()) return "missing";
  const key = keyOf(input.secret);
  if (!key) return "bad";
  const id = input.id.trim();
  const ts = input.timestamp.trim();
  if (!/^[\w.-]{1,200}$/.test(id) || !/^\d{10,13}$/.test(ts) || !input.signature.trim()) return "bad";
  const seconds = ts.length >= 13 ? Math.floor(Number(ts) / 1000) : Number(ts);
  const now = (input.nowMs ?? Date.now()) / 1000;
  if (Math.abs(now - seconds) > 300) return "bad";
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${input.raw}`).digest("base64");
  const parts = input.signature.trim().split(" ").filter((part) => part.startsWith("v1,")).map((part) => part.slice(3));
  return parts.some((part) => same(part, expected)) ? "ok" : "bad";
}
