import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { getSql } from "@/lib/db";
import { isWorkspacePreview } from "@/lib/env.server";
import { signCharge, verifyCharge, type ChargeLink } from "@/lib/kodi/link";

const COOKIE = "nahualdi_pey";
const g = globalThis as typeof globalThis & { __kodiLinkSecret?: string };

function cookieOptions(maxAge: number) {
  return { httpOnly: true, secure: !isWorkspacePreview(), sameSite: "lax" as const, path: "/", maxAge };
}

function rawCookie(): string {
  try {
    const raw = getRequest().headers.get("cookie") ?? "";
    const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${COOKIE}=`));
    if (!part) return "";
    return decodeURIComponent(part.slice(COOKIE.length + 1)).trim().slice(0, 600);
  } catch {
    return "";
  }
}

function seal(secret: string, plain: string): string {
  const key = createHash("sha256").update(`pey:${secret}`).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${Buffer.concat([iv, tag, enc]).toString("base64url")}`;
}

function open(secret: string, token: string): string {
  if (!token.startsWith("v1.")) return "";
  const buf = Buffer.from(token.slice(3), "base64url");
  if (buf.length < 29) return "";
  const key = createHash("sha256").update(`pey:${secret}`).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  const plain = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  return plain.replace(/[\u0000-\u001F]/g, "").trim().slice(0, 200);
}

function uaTag(): string {
  try {
    const ua = getRequest().headers.get("user-agent")?.trim().slice(0, 180) ?? "";
    if (!ua) return "";
    return createHash("sha256").update(ua).digest("hex").slice(0, 16);
  } catch {
    return "";
  }
}

export function writePeyCookie(key: string, maxAge: number) {
  setCookie(COOKIE, key, cookieOptions(maxAge));
}

export async function writeSealedPeyCookie(apiKey: string, maxAge: number) {
  const tag = uaTag();
  writePeyCookie(seal(await linkSecret(), tag ? `${tag}.${apiKey}` : apiKey), maxAge);
}

export async function readPeyKey(): Promise<string> {
  const token = rawCookie();
  if (!token.startsWith("v1.")) return "";
  try {
    const plain = open(await linkSecret(), token);
    const tag = uaTag();
    let key = plain;
    if (/^[a-f0-9]{16}\./.test(plain)) {
      if (tag && plain.slice(0, 16) !== tag) return "";
      key = plain.slice(17);
    }
    if (key.length < 12 || key.length > 200 || /[\s;,]/.test(key)) return "";
    return key;
  } catch {
    return "";
  }
}

export async function linkSecret(): Promise<string> {
  if (g.__kodiLinkSecret) return g.__kodiLinkSecret;
  const fromEnv = process.env.NAHUALDI_LINK_SECRET?.trim() || process.env.PEY_WEBHOOK_SECRET?.trim();
  if (fromEnv) {
    g.__kodiLinkSecret = fromEnv;
    return fromEnv;
  }
  const sql = await getSql();
  const rows = await sql<{ secret: string }>`select secret from kodi_link_secret where id = 1`;
  if (rows[0]?.secret) {
    g.__kodiLinkSecret = rows[0].secret;
    return rows[0].secret;
  }
  const secret = randomBytes(32).toString("base64url");
  await sql`insert into kodi_link_secret (id, secret) values (1, ${secret}) on conflict (id) do nothing`;
  const again = await sql<{ secret: string }>`select secret from kodi_link_secret where id = 1`;
  const saved = again[0]?.secret || secret;
  g.__kodiLinkSecret = saved;
  return saved;
}

export async function signDemoLink(data: Partial<ChargeLink> | undefined): Promise<{ ok: true; sig: string } & ChargeLink | { ok: false; error: string }> {
  const amountCents = data?.amountCents;
  const concept = String(data?.concept ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
  const who = String(data?.who ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
  const ref = String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12);
  const vaquita = String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40);
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents < 1 || !concept || !who || !ref) return { ok: false, error: "No pude armar el enlace." };
  const link: ChargeLink = { amountCents, concept, who, ref, vaquita, exp: Date.now() + 24 * 60 * 60 * 1000 };
  try {
    return { ok: true, ...link, sig: signCharge(await linkSecret(), link) };
  } catch {
    return { ok: false, error: "No pude armar el enlace." };
  }
}

export async function verifyDemoLink(data: (Partial<ChargeLink> & { sig?: string }) | undefined): Promise<{ ok: boolean }> {
  const amountCents = data?.amountCents;
  const exp = data?.exp;
  if (typeof amountCents !== "number" || typeof exp !== "number" || !Number.isInteger(amountCents) || !Number.isInteger(exp)) return { ok: false };
  const link: ChargeLink = {
    amountCents,
    concept: String(data?.concept ?? "").slice(0, 40),
    who: String(data?.who ?? "").slice(0, 40),
    ref: String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12),
    vaquita: String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40),
    exp,
  };
  const sig = String(data?.sig ?? "");
  try {
    if (!verifyCharge(await linkSecret(), link, sig)) return { ok: false };
    const hash = createHash("sha256").update(sig).digest("hex");
    const sql = await getSql();
    const inserted = await sql<{ sig_hash: string }>`insert into kodi_link_use (sig_hash, until_ms) values (${hash}, ${link.exp}) on conflict (sig_hash) do nothing returning sig_hash`;
    if (inserted.length === 0) return { ok: false };
    if (link.vaquita) {
      const id = createHash("sha256").update(`${link.vaquita}|${link.ref}`).digest("hex").slice(0, 40);
      const until = Date.now() + 7 * 24 * 60 * 60 * 1000;
      await sql`insert into kodi_vaquita_pay (id, vaquita_id, name, amount_cents, num_ref, concept, until_ms) values (${id}, ${link.vaquita}, ${link.who}, ${link.amountCents}, ${link.ref}, ${link.concept}, ${until}) on conflict (id) do nothing`;
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
