import { createServerFn } from "@tanstack/react-start";
import { paymentsFor, rememberPayment } from "@/lib/kodi/inbox.server";
import { audit, findOwnCharge, recordCharge, roomFor, vaquitaRows, type ChargeRow } from "@/lib/kodi/ledger";
import { amountMatches } from "@/lib/kodi/guard";
import { allow, clientBucket } from "@/lib/kodi/limit";
import { claimNonce } from "@/lib/kodi/replay";
import { actingMerchant, clearPeySession, currentMerchant, peekMerchant, savePeySession, signDemoLink, verifyDemoLink } from "@/lib/kodi/session.server";
import { securePeyRequest } from "@/lib/kodi/tls";

type QrInput = { amountCents: number; concept: string; numRef: string; expiration: number; forceDemo: boolean; nonce: string };
type PushInput = { amountCents: number; concept: string; numRef: string; phone: string; forceDemo: boolean; nonce: string };

export type QrResult =
  | { ok: true; mode: "demo" | "live"; id: string; qrDataUrl: string; numRef: string; concept: string; amountCents: number }
  | { ok: false; error: string };

export type PushResult =
  | { ok: true; mode: "demo" | "live"; id: string; codiId: string | null; phone: string; numRef: string; concept: string; amountCents: number }
  | { ok: false; error: string };

export type PollResult = {
  ok: true;
  status: "wait" | "pending" | "paid";
  events: { transactionId: string; qrId: string; amountCents: number; numRef: string }[];
};

function cleanConcept(raw: string): string {
  return raw.replace(/[\u0000-\u001F]/g, "").trim().slice(0, 40) || "Cobro";
}

function validNonce(value: unknown): string | null {
  return typeof value === "string" && /^[\w-]{16,80}$/.test(value.trim()) ? value.trim() : null;
}

function validMoney(amountCents: unknown): amountCents is number {
  return Number.isInteger(amountCents) && (amountCents as number) >= 1 && (amountCents as number) <= 10_000_000;
}

async function peyFetch(url: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<Response> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await securePeyRequest(url, init);
      if (res.ok || (res.status !== 429 && res.status < 500) || attempt === 2) return res;
    } catch (error) {
      last = error;
      if (attempt === 2) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
  }
  throw last instanceof Error ? last : new Error("pey");
}

let qrReady: Promise<(text: string, width: number) => Promise<string>> | null = null;

async function drawQr(text: string, width = 280): Promise<string> {
  qrReady ??= import("qrcode").then((mod) => {
    const QRCode = mod.default ?? mod;
    return (value: string, size: number) => QRCode.toDataURL(value, { errorCorrectionLevel: "M", margin: 1, width: size, color: { dark: "#10211c", light: "#ffffff" } });
  });
  return (await qrReady)(text, width);
}

const ownChargeCache = new Map<string, { at: number; row: ChargeRow }>();

async function ownCharge(merchant: string, qrId: string, numRef: string): Promise<ChargeRow | null> {
  const key = `${merchant}|${qrId}|${numRef}`;
  const now = Date.now();
  const hit = ownChargeCache.get(key);
  if (hit && now - hit.at < 12_000) return hit.row;
  const row = await findOwnCharge(merchant, qrId, numRef);
  if (row) {
    ownChargeCache.set(key, { at: now, row });
    if (ownChargeCache.size > 200) {
      for (const [name, cached] of ownChargeCache) if (now - cached.at >= 12_000) ownChargeCache.delete(name);
    }
  }
  return row;
}

async function keepCharge(merchant: string, id: string, numRef: string, amountCents: number, concept: string) {
  try {
    await recordCharge({ id, merchant, num_ref: numRef, amount_cents: amountCents, concept });
    ownChargeCache.set(`${merchant}|${id}|${numRef}`, { at: Date.now(), row: { id, merchant, num_ref: numRef, amount_cents: amountCents, concept } });
  } catch {
    /* el cobro sigue; el aviso sin bitácora no se acredita */
  }
}

export const savePeyKey = createServerFn({ method: "POST" })
  .validator((input: { key?: string }) => input)
  .handler(async ({ data }) => {
    if (!(await allow(clientBucket("llave"), 8, 10 * 60_000))) return { ok: false as const, error: "Demasiados intentos. Espera un momento." };
    const key = String(data?.key ?? "").trim();
    if (key.length < 12 || key.length > 200 || /[\s;,]/.test(key)) return { ok: false as const, error: "Esa llave se ve incompleta." };
    await savePeySession(key);
    return { ok: true as const };
  });

export const clearPeyKey = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    await clearPeySession();
    return { ok: true as const };
  });

export const peySession = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => peekMerchant());

export const signDemoCharge = createServerFn({ method: "POST" })
  .validator((input: { amountCents?: number; concept?: string; who?: string; ref?: string; vaquita?: string; exp?: number }) => input)
  .handler(async ({ data }) => {
    if (!(await allow(clientBucket("enlace"), 40, 10 * 60_000))) return { ok: false as const, error: "Demasiados intentos. Espera un momento." };
    return signDemoLink(data);
  });

export const verifyDemoCharge = createServerFn({ method: "POST" })
  .validator((input: { amountCents?: number; concept?: string; who?: string; ref?: string; vaquita?: string; exp?: number; sig?: string; caja?: string }) => input)
  .handler(async ({ data }) => verifyDemoLink(data));

export const vaquitaPaid = createServerFn({ method: "POST" })
  .validator((input: { ids?: string[] }) => input)
  .handler(async ({ data }) => {
    if (!(await allow(clientBucket("vaquita"), 120, 10 * 60_000))) return { rows: [] };
    const ids = (Array.isArray(data?.ids) ? data.ids : []).map((id) => String(id)).filter((id) => /^[\w-]{8,40}$/.test(id)).slice(0, 20);
    const who = await currentMerchant();
    return { rows: await vaquitaRows(who.id, ids) };
  });

export const createCodiQr = createServerFn({ method: "POST" })
  .validator((input: QrInput) => input)
  .handler(async ({ data }): Promise<QrResult> => {
    const amountCents = data?.amountCents;
    const numRef = String(data?.numRef ?? "");
    const nonce = validNonce(data?.nonce);
    if (!validMoney(amountCents) || !/^\d{4,12}$/.test(numRef) || !nonce) return { ok: false, error: "Revisa el monto y el concepto." };
    const who = await actingMerchant(Boolean(data.forceDemo));
    if (!data.forceDemo && !who.live) return { ok: false, error: "Vuelve a poner la llave de Pey." };
    if (!(await allow(clientBucket("qr"), 30, 10 * 60_000))) return { ok: false, error: "Demasiados cobros. Espera un momento." };
    if (!(await roomFor(who.id, amountCents))) {
      await audit(who.id, "charge_capped", String(amountCents));
      return { ok: false, error: "Hoy ya llegaste al tope de cobros. Mañana puedes seguir." };
    }
    if ((await claimNonce(nonce)) === "replay") return { ok: false, error: "Esa solicitud ya se usó." };
    const concept = cleanConcept(String(data.concept ?? ""));
    const pesos = Number((amountCents / 100).toFixed(2));
    if (!who.live) {
      const id = `demo_${numRef}`;
      await keepCharge(who.id, id, numRef, amountCents, concept);
      const qrDataUrl = await drawQr(`NAHUALDI PRUEBA\nNo es un cobro CoDi.\n${pesos.toFixed(2)} MXN\n${concept}\nRef ${numRef}`);
      return { ok: true, mode: "demo", id, qrDataUrl, numRef, concept, amountCents };
    }
    try {
      const res = await peyFetch("https://api.pey.mx/codi/qr", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${who.key}` },
        body: JSON.stringify({ amount: pesos, concept, expiration: 900, numRef }),
      });
      const body = (await res.json()) as { id?: string; qrString?: string; qr?: string; message?: string };
      const qrString = body.qrString || body.qr || "";
      if (!res.ok || !qrString || !body.id) return { ok: false, error: "Pey no armó el QR. Revisa la llave." };
      const id = body.id.slice(0, 80);
      await keepCharge(who.id, id, numRef, amountCents, concept);
      return { ok: true, mode: "live", id, qrDataUrl: await drawQr(qrString), numRef, concept, amountCents };
    } catch {
      return { ok: false, error: "Se cortó la red al armar el QR. Inténtalo otra vez." };
    }
  });

export const sendCodiPush = createServerFn({ method: "POST" })
  .validator((input: PushInput) => input)
  .handler(async ({ data }): Promise<PushResult> => {
    const amountCents = data?.amountCents;
    const phone = String(data?.phone ?? "").replace(/\D/g, "").slice(-10);
    const numRef = String(data?.numRef ?? "").replace(/\D/g, "").slice(0, 7) || "1";
    const nonce = validNonce(data?.nonce);
    if (!validMoney(amountCents) || !/^\d{10}$/.test(phone) || !nonce) return { ok: false, error: "Revisa el monto y el celular." };
    const who = await actingMerchant(Boolean(data.forceDemo));
    if (!data.forceDemo && !who.live) return { ok: false, error: "Vuelve a poner la llave de Pey." };
    if (!(await allow(clientBucket("aviso"), 20, 10 * 60_000))) return { ok: false, error: "Demasiados avisos. Espera un momento." };
    if (!(await roomFor(who.id, amountCents))) {
      await audit(who.id, "charge_capped", String(amountCents));
      return { ok: false, error: "Hoy ya llegaste al tope de cobros. Mañana puedes seguir." };
    }
    if ((await claimNonce(nonce)) === "replay") return { ok: false, error: "Esa solicitud ya se usó." };
    const concept = cleanConcept(String(data.concept ?? ""));
    if (!who.live) {
      const id = `demo_${numRef}`;
      await keepCharge(who.id, id, numRef, amountCents, concept);
      return { ok: true, mode: "demo", id, codiId: null, phone, numRef, concept, amountCents };
    }
    try {
      const res = await peyFetch("https://api.pey.mx/codi/pn", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${who.key}` },
        body: JSON.stringify({ amount: Number((amountCents / 100).toFixed(2)), concept, phone: `+52${phone}`, numRef }),
      });
      const body = (await res.json()) as { id?: string };
      if (!res.ok) return { ok: false, error: "Pey no mandó el aviso. Revisa el celular." };
      const id = (body.id ?? numRef).slice(0, 80);
      await keepCharge(who.id, id, numRef, amountCents, concept);
      return { ok: true, mode: "live", id, codiId: body.id ?? null, phone, numRef, concept, amountCents };
    } catch {
      return { ok: false, error: "Se cortó la red al enviar. Inténtalo otra vez." };
    }
  });

export const syncCodiCharge = createServerFn({ method: "POST" })
  .validator((input: { qrId?: string; numRef?: string }) => input)
  .handler(async ({ data }): Promise<PollResult> => {
    const qrId = String(data?.qrId ?? "");
    const numRef = String(data?.numRef ?? "").replace(/\D/g, "").slice(0, 12);
    if (!/^[\w.-]{1,80}$/.test(qrId)) return { ok: true, status: "wait", events: [] };
    if (!(await allow(clientBucket("sync"), 400, 10 * 60_000))) return { ok: true, status: "wait", events: [] };
    const who = await actingMerchant(false);
    const charge = await ownCharge(who.id, qrId, numRef);
    if (!charge) return { ok: true, status: "wait", events: [] };
    const local = await paymentsFor(who.id, charge.id, charge.num_ref);
    if (local.length > 0) {
      return { ok: true, status: "paid", events: local.map((event) => ({ transactionId: event.transactionId, qrId: event.qrId, amountCents: charge.amount_cents, numRef: event.numRef })) };
    }
    if (!who.live || qrId.startsWith("demo_")) return { ok: true, status: "pending", events: [] };
    try {
      const res = await peyFetch(`https://api.pey.mx/transaction/codi/qr/${encodeURIComponent(qrId)}`, {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${who.key}` },
      });
      if (!res.ok) return { ok: true, status: "wait", events: [] };
      const body = (await res.json()) as { items?: { id?: string; status?: string; amount?: number; datePaid?: number }[] };
      const events: PollResult["events"] = [];
      for (const row of body.items ?? []) {
        if (row.status !== "PAID" && typeof row.datePaid !== "number") continue;
        const got = Math.round(Number(row.amount ?? 0) * 100);
        const amountCents = got === 0 ? charge.amount_cents : got;
        if (!amountMatches(charge.amount_cents, amountCents)) continue;
        const transactionId = String(row.id ?? qrId).slice(0, 80);
        await rememberPayment({ transactionId, qrId: charge.id, amountCents: charge.amount_cents, numRef: charge.num_ref, merchant: who.id });
        events.push({ transactionId, qrId: charge.id, amountCents: charge.amount_cents, numRef: charge.num_ref });
      }
      return { ok: true, status: events.length > 0 ? "paid" : "pending", events };
    } catch {
      return { ok: true, status: "wait", events: [] };
    }
  });
