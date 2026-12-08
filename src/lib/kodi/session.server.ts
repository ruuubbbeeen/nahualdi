import { randomBytes } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { getSql } from "@/lib/db";
import { isWorkspacePreview } from "@/lib/env.server";
import { signCharge, verifyCharge, type ChargeLink } from "@/lib/kodi/link";
import { allow, clientBucket } from "@/lib/kodi/limit";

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

export const savePeyKey = createServerFn({ method: "POST" })
  .validator((input: { key?: string }) => input)
  .handler(async ({ data }) => {
    if (!allow(clientBucket("llave"), 8, 10 * 60_000)) return { ok: false as const, error: "Demasiados intentos. Espera un momento." };
    const key = String(data?.key ?? "").trim();
    if (key.length < 12 || key.length > 200) return { ok: false as const, error: "Esa llave se ve incompleta." };
    setCookie(COOKIE, key, cookieOptions(60 * 60 * 12));
    return { ok: true as const };
  });

export const clearPeyKey = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    setCookie(COOKIE, "", cookieOptions(0));
    return { ok: true as const };
  });

export const peySession = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => ({ live: readPeyCookie().length >= 12 }));

async function linkSecret(): Promise<string> {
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

export const signDemoCharge = createServerFn({ method: "POST" })
  .validator((input: ChargeLink) => input)
  .handler(async ({ data }) => {
    if (!allow(clientBucket("enlace"), 40, 10 * 60_000)) return { ok: false as const, error: "Demasiados intentos. Espera un momento." };
    const amountCents = data?.amountCents;
    const concept = String(data?.concept ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
    const who = String(data?.who ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40);
    const ref = String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12);
    const vaquita = String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40);
    if (!Number.isInteger(amountCents) || amountCents < 1 || !concept || !who || !ref) return { ok: false as const, error: "No pude armar el enlace." };
    const link: ChargeLink = { amountCents, concept, who, ref, vaquita, exp: Date.now() + 24 * 60 * 60 * 1000 };
    try {
      return { ok: true as const, ...link, sig: signCharge(await linkSecret(), link) };
    } catch {
      return { ok: false as const, error: "No pude armar el enlace." };
    }
  });

export const verifyDemoCharge = createServerFn({ method: "POST" })
  .validator((input: ChargeLink & { sig?: string }) => input)
  .handler(async ({ data }) => {
    const link: ChargeLink = {
      amountCents: data?.amountCents,
      concept: String(data?.concept ?? "").slice(0, 40),
      who: String(data?.who ?? "").slice(0, 40),
      ref: String(data?.ref ?? "").replace(/\D/g, "").slice(0, 12),
      vaquita: String(data?.vaquita ?? "").replace(/[^\w-]/g, "").slice(0, 40),
      exp: data?.exp,
    };
    if (!Number.isInteger(link.amountCents) || !Number.isInteger(link.exp)) return { ok: false as const };
    try {
      return { ok: verifyCharge(await linkSecret(), link, String(data?.sig ?? "")) };
    } catch {
      return { ok: false as const };
    }
  });
