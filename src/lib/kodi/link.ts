import { createHmac, timingSafeEqual } from "node:crypto";

export type ChargeLink = {
  amountCents: number;
  concept: string;
  who: string;
  ref: string;
  vaquita: string;
  exp: number;
  caja: string;
};

function pack(link: ChargeLink): string {
  return JSON.stringify([link.amountCents, link.concept, link.who, link.ref, link.vaquita, link.exp, link.caja]);
}

export function signCharge(secret: string, link: ChargeLink): string {
  return createHmac("sha256", secret).update(pack(link)).digest("base64url");
}

export function verifyCharge(secret: string, link: ChargeLink, sig: string, now = Date.now()): boolean {
  if (!secret || !sig || !/^[kd][a-f0-9]{32,64}$/.test(link.caja)) return false;
  if (link.exp < now || link.exp > now + 48 * 60 * 60 * 1000) return false;
  const expected = signCharge(secret, link);
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}
