import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { getSql } from "@/lib/db";
import { isWorkspacePreview } from "@/lib/env.server";
import { audit, claimLink, noteVaquita } from "@/lib/kodi/ledger";
import { signCharge, verifyCharge, type ChargeLink } from "@/lib/kodi/link";

const SID = "nahualdi_sid";
const TWELVE_H = 60 * 60 * 12;

export type Merchant = { id: string; key: string; live: boolean; sidHash: string };

function cookieOptions(maxAge: number) {
  return { httpOnly: true, secure: !isWorkspacePreview(), sameSite: "lax" as const, path: "/", maxAge };
}

function hashSid(sid: string): string {
  return createHash("sha256").update(sid).digest("hex");
}

function merchantId(key: string, sidHash: string): string {
  if (key.length >= 12) return `k${createHash("sha256").update(key).digest("hex")}`;
  return `d${sidHash.slice(0, 32)}`;
}

function readSid(): string {
  try {
    const raw = getRequest().headers.get("cookie") ?? "";
    const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${SID}=`));
    if (!part) return "";
    const sid = decodeURIComponent(part.slice(SID.length + 1));
    return /^[\w-]{20,80}$/.test(sid) ? sid : "";
  } catch {
    return "";
  }
}

function uaOf(): string {
  try {
    const ua = getRequest().headers.get("user-agent")?.trim().slice(0, 180) ?? "";
    if (!ua) return "";
    return createHash("sha256").update(ua).digest("hex").slice(0, 20);
  } catch {
    return "";
  }
}

async function seal(plain: string): Promise<string> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await sealKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

async function unseal(packed: string): Promise<string> {
  if (!packed) return "";
  const buf = Buffer.from(packed, "base64url");
  if (buf.length < 29) return "";
  const decipher = createDecipheriv("aes-256-gcm", await sealKey(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
}

let secretMemo: Promise<string> | null = null;
let sealKeyMemo: Buffer | null = null;

async function loadSecret(): Promise<string> {
  const fromEnv = process.env.NAHUALDI_LINK_SECRET?.trim() || process.env.PEY_WEBHOOK_SECRET?.trim();
  if (fromEnv) return fromEnv;
  const sql = await getSql();
  const rows = await sql<{ secret: string }>`select secret from kodi_link_secret where id = 1`;
  if (rows[0]?.secret) return rows[0].secret;
  const secret = randomBytes(32).toString("base64url");
  await sql`insert into kodi_link_secret (id, secret) values (1, ${secret}) on conflict (id) do nothing`;
  const again = await sql<{ secret: string }>`select secret from kodi_link_secret where id = 1`;
  return again[0]?.secret || secret;
}

async function sealKey(): Promise<Buffer> {
  if (sealKeyMemo) return sealKeyMemo;
  sealKeyMemo = createHash("sha256").update(`nahualdi-seal:${await linkSecret()}`).digest();
  return sealKeyMemo;
}

async function openSession() {
  let sid = readSid();
  if (!sid) sid = randomBytes(24).toString("base64url");
  setCookie(SID, sid, cookieOptions(TWELVE_H));
  const sidHash = hashSid(sid);
  const ua = uaOf();
  const sql = await getSql();
  const rows = await sql<{ key_enc: string; ua_hash: string; until_ms: number }>`select key_enc, ua_hash, until_ms from kodi_session where sid_hash = ${sidHash}`;
  return { sidHash, ua, sql, row: rows[0] ?? null };
}

export async function peekMerchant(): Promise<{ live: boolean }> {
  const sid = readSid();
  if (!sid) return { live: false };
  const sql = await getSql();
  const rows = await sql<{ key_enc: string; ua_hash: string; until_ms: number }>`select key_enc, ua_hash, until_ms from kodi_session where sid_hash = ${hashSid(sid)}`;
  const row = rows[0];
  if (!row || Number(row.until_ms) < Date.now() || !row.key_enc) return { live: false };
  const ua = uaOf();
  if (row.ua_hash && ua && row.ua_hash !== ua) return { live: false };
  try {
    return { live: (await unseal(row.key_enc)).trim().length >= 12 };
  } catch {
    return { live: false };
  }
}

export async function currentMerchant(): Promise<Merchant> {
  const opened = await openSession();
  const now = Date.now();
  const until = now + TWELVE_H * 1000;
  if (!opened.row) {
    await opened.sql`insert into kodi_session (sid_hash, key_enc, ua_hash, until_ms) values (${opened.sidHash}, '', ${opened.ua}, ${until}) on conflict (sid_hash) do nothing`;
    return { id: merchantId("", opened.sidHash), key: "", live: false, sidHash: opened.sidHash };
  }
  let key = "";
  const expired = Number(opened.row.until_ms) < now;
  const uaMismatch = Boolean(opened.row.ua_hash && opened.ua && opened.row.ua_hash !== opened.ua);
  if (!expired && !uaMismatch && opened.row.key_enc) {
    try {
      key = (await unseal(opened.row.key_enc)).trim();
    } catch {
      key = "";
    }
  }
  if (key.length < 12) key = "";
  if ((expired || uaMismatch) && opened.row.key_enc) {
    await opened.sql`update kodi_session set key_enc = '', ua_hash = ${opened.ua || opened.row.ua_hash}, until_ms = ${until} where sid_hash = ${opened.sidHash}`;
  }
  return { id: merchantId(key, opened.sidHash), key, live: key.length >= 12, sidHash: opened.sidHash };
}

export async function actingMerchant(forceDemo: boolean): Promise<Merchant> {
  const session = await currentMerchant();
  if (!forceDemo && session.live) return session;
  return { id: `d${session.sidHash.slice(0, 32)}`, key: "", live: false, sidHash: session.sidHash };
}

export async function savePeySession(key: string): Promise<void> {
  const opened = await openSession();
  const enc = await seal(key);
  const until = Date.now() + TWELVE_H * 1000;
  await opened.sql`insert into kodi_session (sid_hash, key_enc, ua_hash, until_ms) values (${opened.sidHash}, ${enc}, ${opened.ua}, ${until}) on conflict (sid_hash) do update set key_enc = ${enc}, ua_hash = ${opened.ua}, until_ms = ${until}`;
  await audit(merchantId(key, opened.sidHash), "key_saved", "llave guardada");
}

export async function clearPeySession(): Promise<void> {
  const opened = await openSession();
  const until = Date.now() + TWELVE_H * 1000;
  await opened.sql`insert into kodi_session (sid_hash, key_enc, ua_hash, until_ms) values (${opened.sidHash}, '', ${opened.ua}, ${until}) on conflict (sid_hash) do update set key_enc = ''`;
}

export async function linkSecret(): Promise<string> {
  if (!secretMemo) {
    secretMemo = loadSecret().catch((error) => {
      secretMemo = null;
      throw error;
    });
  }
  return secretMemo;
}

function cleanCaja(value: unknown): string {
  const caja = String(value ?? "").trim();
  return /^[kd][a-f0-9]{32,64}$/.test(caja) ? caja : "";
}

export async function signDemoLink(data: Partial<ChargeLink> | undefined): Promise<({ ok: true; sig: string } & ChargeLink) | { ok: false; error: string }> {
  const amountCents = data?.amountCents;
  const concept = String(data?.concept ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
  const who = String(data?.who ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
  const ref = String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12);
  const vaquita = String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40);
  if (typeof amountCents !== "number" || !Number.isInteger(amountCents) || amountCents < 1 || !concept || !who || !ref) return { ok: false, error: "No pude armar el enlace." };
  const caja = (await currentMerchant()).id;
  const link: ChargeLink = { amountCents, concept, who, ref, vaquita, exp: Date.now() + 24 * 60 * 60 * 1000, caja };
  try {
    return { ok: true, ...link, sig: signCharge(await linkSecret(), link) };
  } catch {
    return { ok: false, error: "No pude armar el enlace." };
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
    if (link.vaquita) await noteVaquita({ vaquitaId: link.vaquita, merchant: caja, name: link.who, amountCents: link.amountCents, numRef: link.ref, concept: link.concept });
    await audit(caja, "link_used", link.ref);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
