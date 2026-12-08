import { randomBytes } from "node:crypto";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { getSql } from "@/lib/db";
import { isWorkspacePreview } from "@/lib/env.server";
import { signCharge, verifyCharge, type ChargeLink } from "@/lib/kodi/link";

const COOKIE = "nahualdi_pey";

function cookieOptions(maxAge: number) {
  return { httpOnly: true, secure: !isWorkspacePreview(), sameSite: "lax" as const, path: "/", maxAge };
}

export function readPeyCookie(): string {
  try {
    const raw = getRequest().headers.get("cookie") ?? "";
    const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${COOKIE}=`));
    if (!part) return "";
    return decodeURIComponent(part.slice(COOKIE.length + 1)).replace(/[\u0000-\u001F]/g, "").trim().slice(0, 200);
  } catch {
    return "";
  }
}

export function writePeyCookie(key: string, maxAge: number) {
  setCookie(COOKIE, key, cookieOptions(maxAge));
}

export async function linkSecret(): Promise<string> {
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
  try {
    return { ok: verifyCharge(await linkSecret(), link, String(data?.sig ?? "")) };
  } catch {
    return { ok: false };
  }
}
