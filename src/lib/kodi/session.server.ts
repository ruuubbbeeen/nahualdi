import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { databaseProblem, getSql } from "@/lib/db";
import { isWorkspacePreview } from "@/lib/env.server";
import { merchantHash } from "@/lib/kodi/inbox.server";
import { audit, claimLink, noteVaquita } from "@/lib/kodi/ledger";
import { signCharge, verifyCharge, type ChargeLink } from "@/lib/kodi/link";

const COOKIE = "nahualdi_pey";
const SID = "nahualdi_sid";
const g = globalThis as typeof globalThis & { __kodiLinkSecret?: string; __kodiWebhook?: string };

function cookieSecure(): boolean {
  return !isWorkspacePreview();
}

function hostName(base: string): string {
  return cookieSecure() ? `__Host-${base}` : base;
}

function cookieOptions(maxAge: number) {
  return { httpOnly: true, secure: cookieSecure(), sameSite: "lax" as const, path: "/", maxAge };
}

function readNamed(name: string, max: number): string {
  try {
    const raw = getRequest().headers.get("cookie") ?? "";
    const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
    if (!part) return "";
    return decodeURIComponent(part.slice(name.length + 1)).trim().slice(0, max);
  } catch {
    return "";
  }
}

function rawCookie(): string {
  return readNamed(hostName(COOKIE), 600);
}

function readSid(): string {
  const sid = readNamed(hostName(SID), 80);
  return /^[\w-]{20,80}$/.test(sid) ? sid : "";
}

function sidHash(sid: string): string {
  return createHash("sha256").update(`sid:${sid}`).digest("hex");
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
  return plain.replace(/[\u0000-\u001F]/g, "").trim().slice(0, 220);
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

function keyFromPlain(plain: string, tag: string): string {
  let key = plain;
  if (/^[a-f0-9]{16}\./.test(plain)) {
    if (tag && plain.slice(0, 16) !== tag) return "";
    key = plain.slice(17);
  }
  if (key.length < 12 || key.length > 200 || /[\s;,]/.test(key)) return "";
  return key;
}

function cleanCaja(value: unknown): string {
  const caja = String(value ?? "").trim();
  return /^[kd][a-f0-9]{32,64}$/.test(caja) ? caja : "";
}

async function ensureSid(): Promise<string> {
  const existing = readSid();
  if (existing) return existing;
  const sid = randomBytes(24).toString("base64url");
  setCookie(hostName(SID), sid, cookieOptions(60 * 60 * 12));
  if (cookieSecure()) setCookie(SID, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  return sid;
}

export function writePeyCookie(key: string, maxAge: number) {
  setCookie(hostName(COOKIE), key, cookieOptions(maxAge));
  if (cookieSecure()) setCookie(COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
}

async function rememberSession(token: string, maxAge: number) {
  const sid = await ensureSid();
  const sql = await getSql();
  const until = Date.now() + maxAge * 1000;
  const hash = sidHash(sid);
  const tag = uaTag();
  await sql`insert into kodi_session (sid, sealed, ua_hash, until_ms) values (${hash}, ${token}, ${tag}, ${until})
    on conflict (sid) do update set sealed = ${token}, ua_hash = ${tag}, until_ms = ${until}`;
}

export async function writeSealedPeyCookie(apiKey: string, maxAge: number) {
  const tag = uaTag();
  const token = seal(await linkSecret(), tag ? `${tag}.${apiKey}` : apiKey);
  try {
    await rememberSession(token, maxAge);
    writePeyCookie("", maxAge);
  } catch {
    writePeyCookie(token, maxAge);
  }
}

async function readSessionKey(sid: string): Promise<string | "miss"> {
  try {
    const sql = await getSql();
    const rows = await sql<{ sealed: string; ua_hash: string; until_ms: number }>`select sealed, ua_hash, until_ms from kodi_session where sid = ${sidHash(sid)}`;
    const row = rows[0];
    if (!row) return "miss";
    if (Number(row.until_ms) < Date.now() || !row.sealed) return "";
    const tag = uaTag();
    if (row.ua_hash && tag && row.ua_hash !== tag) return "";
    return keyFromPlain(open(await linkSecret(), row.sealed), tag);
  } catch {
    return "miss";
  }
}

export async function readPeyKey(): Promise<string> {
  const tag = uaTag();
  const sid = readSid();
  if (sid) {
    const fromDb = await readSessionKey(sid);
    if (fromDb !== "miss") return fromDb;
  }
  let secret = "";
  try {
    secret = await linkSecret();
  } catch {
    return "";
  }
  const token = rawCookie();
  if (!token.startsWith("v1.")) return "";
  try {
    const key = keyFromPlain(open(secret, token), tag);
    if (key) {
      try {
        await rememberSession(token, 60 * 60 * 12);
      } catch {
        /* seguimos con la cookie */
      }
    }
    return key;
  } catch {
    return "";
  }
}

export async function clearPeySession() {
  const sid = readSid();
  writePeyCookie("", 0);
  if (cookieSecure()) setCookie(hostName(SID), "", cookieOptions(0));
  if (!sid) return;
  if (!sid) return;
  try {
    const sql = await getSql();
    await sql`update kodi_session set sealed = '' where sid = ${sidHash(sid)}`;
  } catch {
    /* la cookie ya se borró */
  }
}

export async function cajaOf(key?: string): Promise<string> {
  const live = key ?? (await readPeyKey());
  if (live.length >= 12) return `k${merchantHash(live)}`;
  return `d${sidHash(await ensureSid()).slice(0, 32)}`;
}

export async function linkSecret(): Promise<string> {
  if (g.__kodiLinkSecret) return g.__kodiLinkSecret;
  const fromEnv = process.env.NAHUALDI_LINK_SECRET?.trim();
  if (fromEnv) {
    if (fromEnv.length < 32) throw new Error("NAHUALDI_LINK_SECRET corto");
    g.__kodiLinkSecret = fromEnv;
    return fromEnv;
  }
  const problem = databaseProblem();
  if (problem) throw new Error(problem);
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

function webhookKeyOk(value: string): boolean {
  const trimmed = value.trim();
  const raw = trimmed.startsWith("whsec_") ? trimmed.slice(6) : trimmed;
  if (!raw || trimmed.length > 200 || /[\s]/.test(trimmed)) return false;
  const key = Buffer.from(raw, "base64");
  return key.length >= 16;
}

export async function saveWebhookSecret(secret: string): Promise<boolean> {
  const trimmed = secret.trim();
  if (!webhookKeyOk(trimmed)) return false;
  const sealed = seal(await linkSecret(), trimmed);
  const sql = await getSql();
  await sql`insert into kodi_webhook (id, sealed) values (1, ${sealed}) on conflict (id) do update set sealed = ${sealed}`;
  g.__kodiWebhook = trimmed;
  return true;
}

export async function readWebhookSecret(): Promise<string> {
  const fromEnv = process.env.PEY_WEBHOOK_SECRET?.trim();
  if (fromEnv) return fromEnv;
  if (g.__kodiWebhook) return g.__kodiWebhook;
  try {
    const sql = await getSql();
    const rows = await sql<{ sealed: string }>`select sealed from kodi_webhook where id = 1`;
    const sealed = rows[0]?.sealed ?? "";
    if (!sealed) return "";
    const plain = open(await linkSecret(), sealed);
    if (!webhookKeyOk(plain)) return "";
    g.__kodiWebhook = plain;
    return plain;
  } catch {
    return "";
  }
}

export function webhookOrigin(): string {
  try {
    const headers = getRequest().headers;
    const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
    const host = headers.get("x-forwarded-host")?.split(",")[0]?.trim() || headers.get("host") || "";
    if (!host || /[\s/]/.test(host)) return "";
    return `${proto}://${host}`;
  } catch {
    return "";
  }
}

export async function signDemoLink(data: Partial<ChargeLink> | undefined): Promise<{ ok: true; sig: string } & ChargeLink | { ok: false; error: string }> {
  const amountCents = data?.amountCents;
  const concept = String(data?.concept ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
  const who = String(data?.who ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
  const ref = String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12);
  const vaquita = String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40);
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents < 1 || amountCents > 10_000_000 || !concept || !who || !ref) return { ok: false, error: "No pude armar el enlace." };
  let caja = "";
  try {
    caja = await cajaOf();
  } catch {
    return { ok: false, error: "No pude armar el enlace." };
  }
  const link: ChargeLink = { amountCents, concept, who, ref, vaquita, exp: Date.now() + 24 * 60 * 60 * 1000, caja };
  try {
    return { ok: true, ...link, sig: signCharge(await linkSecret(), link) };
  } catch {
    return { ok: false, error: "No pude armar el enlace." };
  }
}

export async function peekDemoLink(data: (Partial<ChargeLink> & { sig?: string }) | undefined): Promise<{ ok: true; amountCents: number; concept: string; who: string; ref: string } | { ok: false }> {
  const amountCents = data?.amountCents;
  const exp = data?.exp;
  const caja = cleanCaja(data?.caja);
  if (typeof amountCents !== "number" || typeof exp !== "number" || !Number.isInteger(amountCents) || !Number.isInteger(exp) || !caja) return { ok: false };
  const link: ChargeLink = {
    amountCents,
    concept: String(data?.concept ?? "").slice(0, 40),
    who: String(data?.who ?? "").slice(0, 40),
    ref: String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12),
    vaquita: String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40),
    exp,
    caja,
  };
  try {
    if (!verifyCharge(await linkSecret(), link, String(data?.sig ?? ""))) return { ok: false };
    return { ok: true, amountCents: link.amountCents, concept: link.concept, who: link.who, ref: link.ref };
  } catch {
    return { ok: false };
  }
}

export async function verifyDemoLink(data: (Partial<ChargeLink> & { sig?: string }) | undefined): Promise<{ ok: boolean }> {
  const amountCents = data?.amountCents;
  const exp = data?.exp;
  const caja = cleanCaja(data?.caja);
  if (typeof amountCents !== "number" || typeof exp !== "number" || !Number.isInteger(amountCents) || !Number.isInteger(exp) || !caja) return { ok: false };
  const link: ChargeLink = {
    amountCents,
    concept: String(data?.concept ?? "").slice(0, 40),
    who: String(data?.who ?? "").slice(0, 40),
    ref: String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12),
    vaquita: String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40),
    exp,
    caja,
  };
  const sig = String(data?.sig ?? "");
  try {
    if (!verifyCharge(await linkSecret(), link, sig)) return { ok: false };
    if (!(await claimLink(sig, link.exp))) {
      await audit(caja, "link_replay", link.ref);
      return { ok: false };
    }
    if (link.vaquita) await noteVaquita({ vaquita: link.vaquita, merchant: caja, name: link.who, amountCents: link.amountCents, numRef: link.ref, concept: link.concept });
    await audit(caja, "link_used", link.ref);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
