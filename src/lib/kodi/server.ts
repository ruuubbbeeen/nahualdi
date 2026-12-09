import { createServerFn } from "@tanstack/react-start";
import { audit, merchantHash, ownedCharge, paymentsFor, pushIdsFor, recordCharge, rememberPayment, roomFor, vaquitaPays } from "@/lib/kodi/inbox.server";
import { allowDurable, clientBucket } from "@/lib/kodi/limit";
import { claimNonce } from "@/lib/kodi/replay";
import { amountMatches } from "@/lib/kodi/guard";
import { cajaOf, clearPeySession, readPeyKey, readWebhookSecret, saveWebhookSecret, signDemoLink, verifyDemoLink, webhookOrigin, writeSealedPeyCookie } from "@/lib/kodi/session.server";
import { paintQr } from "@/lib/kodi/qr-art";
import { keepQrPng } from "@/lib/kodi/qr-share";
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
  return raw.replace(/[\u0000-\u001F<>]/g, "").trim().slice(0, 40) || "Cobro";
}

function validNonce(value: unknown): string | null {
  return typeof value === "string" && /^[\w-]{16,80}$/.test(value.trim()) ? value.trim() : null;
}

const expectedCache = new Map<string, { cents: number | null; at: number }>();

function rememberExpected(key: string, cents: number | null, now: number) {
  if (expectedCache.size >= 200) {
    for (const [name, row] of expectedCache) if (now - row.at >= 15_000) expectedCache.delete(name);
    while (expectedCache.size >= 200) {
      const oldest = expectedCache.keys().next().value;
      if (!oldest) break;
      expectedCache.delete(oldest);
    }
  }
  expectedCache.set(key, { cents, at: now });
}

async function expectedAmount(merchant: string, qrId: string, numRef: string): Promise<number | null> {
  const key = `${merchant}:${qrId}:${numRef}`;
  const now = Date.now();
  const hit = expectedCache.get(key);
  if (hit?.cents != null && now - hit.at < 20 * 60_000) return hit.cents;
  try {
    const cents = (await ownedCharge(merchant, qrId, numRef))?.amountCents ?? null;
    if (cents != null) rememberExpected(key, cents, now);
    return cents ?? hit?.cents ?? null;
  } catch {
    return hit?.cents ?? null;
  }
}

function pinExpected(merchant: string, qrId: string, numRef: string, cents: number) {
  rememberExpected(`${merchant}:${qrId}:${numRef}`, cents, Date.now());
}

function sameAmount(paid: number, expected: number): boolean {
  return amountMatches(paid, expected) && paid > 0;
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

async function drawQr(text: string): Promise<string> {
  return paintQr(text);
}

async function keepCharge(input: { id: string; key: string; kind: "qr" | "push"; numRef: string; amountCents: number; concept: string }) {
  try {
    await recordCharge({ ...input, merchantHash: merchantHash(input.key) });
  } catch {
    /* el cobro ya salió; el aviso de Pey sigue siendo la fuente */
  }
}

export const savePeyKey = createServerFn({ method: "POST" })
  .validator((input: { key?: string }) => input)
  .handler(async ({ data }) => {
    if (!(await allowDurable(clientBucket("llave"), 8, 10 * 60_000))) return { ok: false as const, error: "Demasiados intentos. Espera un momento." };
    const key = String(data?.key ?? "").trim();
    if (key.length < 12 || key.length > 200 || /[\s;,]/.test(key)) return { ok: false as const, error: "Esa llave se ve incompleta." };
    try {
      const probe = await peyFetch("https://api.pey.mx/transaction/api-key", {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${key}` },
      });
      if (probe.status === 401 || probe.status === 403) return { ok: false as const, error: "Pey no aceptó esa llave. Revísala en el portal." };
      if (!probe.ok && probe.status !== 429) return { ok: false as const, error: "Pey no contestó. Inténtalo en un momento." };
    } catch {
      return { ok: false as const, error: "No pude hablar con Pey. Revisa tu internet e inténtalo otra vez." };
    }
    try {
      await writeSealedPeyCookie(key, 60 * 60 * 12);
    } catch {
      return { ok: false as const, error: "No pude guardar la llave. En el servidor faltan la base o el secreto." };
    }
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
  .handler(async () => ({ live: (await readPeyKey()).length >= 12 }));

export const webhookStatus = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const origin = webhookOrigin();
    const fromEnv = Boolean(process.env.PEY_WEBHOOK_SECRET?.trim());
    const ready = fromEnv || (await readWebhookSecret()).length > 0;
    return { url: origin ? `${origin}/api/pey/webhook` : "", ready, locked: fromEnv };
  });

export const savePeyWebhook = createServerFn({ method: "POST" })
  .validator((input: { secret?: string }) => input)
  .handler(async ({ data }) => {
    if (process.env.PEY_WEBHOOK_SECRET?.trim()) return { ok: true as const, locked: true };
    if ((await readPeyKey()).length < 12) return { ok: false as const, error: "Primero entra con la llave de Pey." };
    if (!(await allowDurable(clientBucket("webhook-secret"), 8, 10 * 60_000))) return { ok: false as const, error: "Demasiados intentos. Espera un momento." };
    try {
      const ok = await saveWebhookSecret(String(data?.secret ?? ""));
      if (!ok) return { ok: false as const, error: "Ese secreto no se ve completo. Debe empezar con whsec_." };
      return { ok: true as const, locked: false };
    } catch {
      return { ok: false as const, error: "No se pudo guardar. Inténtalo otra vez." };
    }
  });

export const signDemoCharge = createServerFn({ method: "POST" })
  .validator((input: { amountCents?: number; concept?: string; who?: string; ref?: string; vaquita?: string; exp?: number }) => input)
  .handler(async ({ data }) => {
    if (!(await allowDurable(clientBucket("enlace"), 40, 10 * 60_000))) return { ok: false as const, error: "Demasiados intentos. Espera un momento." };
    return signDemoLink(data);
  });

export const verifyDemoCharge = createServerFn({ method: "POST" })
  .validator((input: { amountCents?: number; concept?: string; who?: string; ref?: string; vaquita?: string; exp?: number; sig?: string; caja?: string }) => input)
  .handler(async ({ data }) => verifyDemoLink(data));

export const vaquitaPaid = createServerFn({ method: "POST" })
  .validator((input: { ids?: string[] }) => input)
  .handler(async ({ data }) => {
    if (!(await allowDurable(clientBucket("vaquita"), 120, 10 * 60_000))) return { rows: [] as { vaquitaId: string; name: string; amountCents: number; numRef: string; concept: string }[] };
    const ids = (Array.isArray(data?.ids) ? data.ids : []).map((id) => String(id)).filter((id) => /^[\w-]{8,40}$/.test(id)).slice(0, 20);
    return { rows: await vaquitaPays(await cajaOf(), ids) };
  });

export const publishQr = createServerFn({ method: "POST" })
  .validator((input: { png?: string }) => input)
  .handler(async ({ data }) => {
    if (!(await allowDurable(clientBucket("qr-img"), 30, 10 * 60_000))) return { ok: false as const };
    const raw = String(data?.png ?? "");
    const b64 = raw.includes(",") ? raw.slice(raw.indexOf(",") + 1) : raw;
    if (b64.length < 80 || b64.length > 400_000) return { ok: false as const };
    const id = keepQrPng(Buffer.from(b64, "base64"));
    return { ok: true as const, id };
  });

export const createCodiQr = createServerFn({ method: "POST" })
  .validator((input: QrInput) => input)
  .handler(async ({ data }): Promise<QrResult> => {
    const amountCents = data?.amountCents;
    const numRef = String(data?.numRef ?? "");
    const nonce = validNonce(data?.nonce);
    if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 10_000_000 || !/^\d{1,7}$/.test(numRef) || !nonce) {
      return { ok: false, error: "Revisa el monto y el concepto." };
    }
    if (!(await allowDurable(clientBucket("qr"), 30, 10 * 60_000))) return { ok: false, error: "Demasiados cobros. Espera un momento." };
    const nonceState = await claimNonce(nonce);
    if (nonceState === "replay") return { ok: false, error: "Esa solicitud ya se usó." };
    if (nonceState === "down") return { ok: false, error: "No pude guardar la solicitud. Inténtalo otra vez." };
    const concept = cleanConcept(String(data.concept ?? ""));
    const key = data.forceDemo ? "" : await readPeyKey();
    if (!data.forceDemo && key.length < 12) return { ok: false, error: "Vuelve a poner la llave de Pey." };
    if (key) {
      const room = await roomFor(merchantHash(key), amountCents);
      if (room === "capped") {
        await audit(merchantHash(key), "charge_capped", String(amountCents));
        return { ok: false, error: "Hoy ya llegaste al tope de cobros. Mañana puedes seguir." };
      }
      if (room === "down") return { ok: false, error: "No pude revisar el tope. Inténtalo en un momento." };
    }
    const pesos = Number((amountCents / 100).toFixed(2));
    if (!key) {
      const qrDataUrl = await drawQr(`NAHUALDINI PRUEBA\nNo es un cobro CoDi.\n${pesos.toFixed(2)} MXN\n${concept}\nRef ${numRef}`);
      return { ok: true, mode: "demo", id: `demo_${numRef}`, qrDataUrl, numRef, concept, amountCents };
    }
    try {
      const res = await peyFetch("https://api.pey.mx/codi/qr", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ amount: pesos, concept, expiration: 900, numRef }),
      });
      const body = (await res.json()) as { id?: string; qrString?: string; qr?: string; message?: string };
      const qrString = body.qrString || body.qr || "";
      if (!res.ok || !qrString || !body.id) {
        const message = String(body.message ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 140);
        return { ok: false, error: message || "Pey no armó el QR. Revisa la llave y que tu cuenta CoDi esté activa." };
      }
      const id = body.id.slice(0, 80);
      pinExpected(merchantHash(key), id, numRef, amountCents);
      await keepCharge({ id, key, kind: "qr", numRef, amountCents, concept });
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
    const numRef = String(data?.numRef ?? "").replace(/\D/g, "");
    const nonce = validNonce(data?.nonce);
    if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 10_000_000 || !/^[2-9]\d{9}$/.test(phone) || !/^\d{1,7}$/.test(numRef) || !nonce) {
      return { ok: false, error: "Revisa el monto y el celular." };
    }
    if (!(await allowDurable(clientBucket("aviso"), 20, 10 * 60_000))) return { ok: false, error: "Demasiados avisos. Espera un momento." };
    const nonceState = await claimNonce(nonce);
    if (nonceState === "replay") return { ok: false, error: "Esa solicitud ya se usó." };
    if (nonceState === "down") return { ok: false, error: "No pude guardar la solicitud. Inténtalo otra vez." };
    const concept = cleanConcept(String(data.concept ?? ""));
    const key = data.forceDemo ? "" : await readPeyKey();
    if (!data.forceDemo && key.length < 12) return { ok: false, error: "Vuelve a poner la llave de Pey." };
    if (key) {
      const room = await roomFor(merchantHash(key), amountCents);
      if (room === "capped") {
        await audit(merchantHash(key), "charge_capped", String(amountCents));
        return { ok: false, error: "Hoy ya llegaste al tope de cobros. Mañana puedes seguir." };
      }
      if (room === "down") return { ok: false, error: "No pude revisar el tope. Inténtalo en un momento." };
    }
    if (!key) return { ok: true, mode: "demo", id: `demo_${numRef}`, codiId: null, phone, numRef, concept, amountCents };
    try {
      const res = await peyFetch("https://api.pey.mx/codi/pn", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ amount: Number((amountCents / 100).toFixed(2)), concept, phoneNumber: phone, expiration: 900, numRef }),
      });
      const body = (await res.json()) as { transactionId?: string; codiId?: string; message?: string };
      if (!res.ok || !body.transactionId) {
        const message = String(body.message ?? "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 140);
        return { ok: false, error: message || "Pey no mandó el aviso. Revisa el celular y que tu cuenta CoDi esté activa." };
      }
      const id = body.transactionId.slice(0, 80);
      pinExpected(merchantHash(key), id, numRef, amountCents);
      await keepCharge({ id, key, kind: "push", numRef, amountCents, concept });
      return { ok: true, mode: "live", id, codiId: body.codiId ?? null, phone, numRef, concept, amountCents };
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
    if (!(await allowDurable(clientBucket("sync"), 400, 10 * 60_000))) return { ok: true, status: "wait", events: [] };
    const apiKey = await readPeyKey();
    if (apiKey.length < 12 || qrId.startsWith("demo_")) return { ok: true, status: "pending", events: [] };
    const merchant = merchantHash(apiKey);
    const expected = await expectedAmount(merchant, qrId, numRef);
    if (expected == null) return { ok: true, status: "pending", events: [] };
    const local = await paymentsFor(merchant, qrId, numRef);
    const matched = local.filter((row) => sameAmount(row.amountCents, expected));
    if (matched.length > 0) {
      return { ok: true, status: "paid", events: matched.map(({ transactionId, qrId: id, amountCents, numRef: ref }) => ({ transactionId, qrId: id, amountCents, numRef: ref })) };
    }
    try {
      const res = await peyFetch(`https://api.pey.mx/transaction/codi/qr/${encodeURIComponent(qrId)}`, {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
      });
      const body = res.ok
        ? ((await res.json()) as { items?: { id?: string; status?: string; amount?: number | string; datePaid?: number }[]; transactions?: { id?: string; status?: string; amount?: number | string; datePaid?: number }[] } | { id?: string; status?: string; amount?: number | string; datePaid?: number }[])
        : { items: [] };
      const list = Array.isArray(body) ? body : body.items ?? body.transactions ?? [];
      const events: PollResult["events"] = [];
      for (const row of list) {
        const status = String(row.status ?? "").toUpperCase();
        if (status !== "PAID" && status !== "COMPLETED" && typeof row.datePaid !== "number") continue;
        const reported = Math.round(Number(row.amount ?? 0) * 100) || 0;
        if (reported <= 0 || !amountMatches(reported, expected)) continue;
        const amountCents = reported > 0 ? reported : expected;
        const event = { transactionId: String(row.id ?? qrId).slice(0, 80), qrId, amountCents, numRef };
        events.push(event);
        try {
          await rememberPayment({ ...event, merchantHash: merchant });
        } catch {
          /* el aviso igual le llega al puesto */
        }
      }
      if (events.length === 0) {
        for (const pushId of await pushIdsFor(merchant, numRef)) {
          const one = await peyFetch(`https://api.pey.mx/transaction/${encodeURIComponent(pushId)}`, {
            method: "GET",
            headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
          });
          if (!one.ok) continue;
          const row = (await one.json()) as { id?: string; status?: string; amount?: number | string; datePaid?: number };
          const status = String(row.status ?? "").toUpperCase();
          if (status !== "PAID" && typeof row.datePaid !== "number") continue;
          const reported = Math.round(Number(row.amount ?? 0) * 100) || 0;
          if (reported <= 0 || !amountMatches(reported, expected)) continue;
          const event = { transactionId: String(row.id ?? pushId).slice(0, 80), qrId, amountCents: reported, numRef };
          events.push(event);
          try {
            await rememberPayment({ ...event, merchantHash: merchant });
          } catch {
            /* el aviso igual le llega al puesto */
          }
        }
      }
      return { ok: true, status: events.length > 0 ? "paid" : "pending", events };
    } catch {
      return { ok: true, status: "wait", events: [] };
    }
  });
