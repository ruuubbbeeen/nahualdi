import { createServerFn } from "@tanstack/react-start";
import { paymentsFor } from "@/lib/kodi/inbox.server";
import { allow, clientBucket } from "@/lib/kodi/limit";
import { claimNonce } from "@/lib/kodi/replay";
import { readPeyCookie } from "@/lib/kodi/session.server";
import { securePeyRequest } from "@/lib/kodi/tls";

export { clearPeyKey, peySession, savePeyKey, signDemoCharge, verifyDemoCharge } from "@/lib/kodi/session.server";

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

async function drawQr(text: string, width = 280): Promise<string> {
  const mod = await import("qrcode");
  const QRCode = mod.default ?? mod;
  return QRCode.toDataURL(text, { errorCorrectionLevel: "M", margin: 1, width, color: { dark: "#10211c", light: "#ffffff" } });
}

export const createCodiQr = createServerFn({ method: "POST" })
  .validator((input: QrInput) => input)
  .handler(async ({ data }): Promise<QrResult> => {
    const amountCents = data?.amountCents;
    const numRef = String(data?.numRef ?? "");
    const nonce = validNonce(data?.nonce);
    if (!Number.isInteger(amountCents) || amountCents < 1 || amountCents > 10_000_000 || !/^\d{4,12}$/.test(numRef) || !nonce) {
      return { ok: false, error: "Revisa el monto y el concepto." };
    }
    if (!allow(clientBucket("qr"), 30, 10 * 60_000)) return { ok: false, error: "Demasiados cobros. Espera un momento." };
    if ((await claimNonce(nonce)) === "replay") return { ok: false, error: "Esa solicitud ya se usó." };
    const concept = cleanConcept(String(data.concept ?? ""));
    const key = data.forceDemo ? "" : readPeyCookie();
    if (!data.forceDemo && key.length < 12) return { ok: false, error: "Vuelve a poner la llave de Pey." };
    const pesos = Number((amountCents / 100).toFixed(2));
    if (!key) {
      const qrDataUrl = await drawQr(`NAHUALDI PRUEBA\nNo es un cobro CoDi.\n${pesos.toFixed(2)} MXN\n${concept}\nRef ${numRef}`);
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
      if (!res.ok || !qrString || !body.id) return { ok: false, error: "Pey no armó el QR. Revisa la llave." };
      return { ok: true, mode: "live", id: body.id.slice(0, 80), qrDataUrl: await drawQr(qrString), numRef, concept, amountCents };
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
    if (!Number.isInteger(amountCents) || amountCents < 1 || !/^\d{10}$/.test(phone) || !nonce) {
      return { ok: false, error: "Revisa el monto y el celular." };
    }
    if (!allow(clientBucket("aviso"), 20, 10 * 60_000)) return { ok: false, error: "Demasiados avisos. Espera un momento." };
    if ((await claimNonce(nonce)) === "replay") return { ok: false, error: "Esa solicitud ya se usó." };
    const concept = cleanConcept(String(data.concept ?? ""));
    const key = data.forceDemo ? "" : readPeyCookie();
    if (!data.forceDemo && key.length < 12) return { ok: false, error: "Vuelve a poner la llave de Pey." };
    if (!key) return { ok: true, mode: "demo", id: `demo_${numRef}`, codiId: null, phone, numRef, concept, amountCents };
    try {
      const res = await peyFetch("https://api.pey.mx/codi/pn", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ amount: Number((amountCents / 100).toFixed(2)), concept, phone: `+52${phone}`, numRef }),
      });
      const body = (await res.json()) as { id?: string };
      if (!res.ok) return { ok: false, error: "Pey no mandó el aviso. Revisa el celular." };
      return { ok: true, mode: "live", id: (body.id ?? numRef).slice(0, 80), codiId: body.id ?? null, phone, numRef, concept, amountCents };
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
    if (!allow(clientBucket("sync"), 400, 10 * 60_000)) return { ok: true, status: "wait", events: [] };
    const local = await paymentsFor(qrId, numRef);
    if (local.length > 0) return { ok: true, status: "paid", events: local };
    const apiKey = readPeyCookie();
    if (apiKey.length < 12 || qrId.startsWith("demo_")) return { ok: true, status: "pending", events: [] };
    try {
      const res = await peyFetch(`https://api.pey.mx/transaction/codi/qr/${encodeURIComponent(qrId)}`, {
        method: "GET",
        headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) return { ok: true, status: "wait", events: [] };
      const body = (await res.json()) as { items?: { id?: string; status?: string; amount?: number; datePaid?: number }[] };
      const events: PollResult["events"] = [];
      for (const row of body.items ?? []) {
        if (row.status === "PAID" || typeof row.datePaid === "number") {
          events.push({
            transactionId: String(row.id ?? qrId).slice(0, 80),
            qrId,
            amountCents: Math.round(Number(row.amount ?? 0) * 100) || 0,
            numRef,
          });
        }
      }
      return { ok: true, status: events.length > 0 ? "paid" : "pending", events };
    } catch {
      return { ok: true, status: "wait", events: [] };
    }
  });

export const askKodi = createServerFn({ method: "POST" })
  .validator((input: { question?: string }) => input)
  .handler(async ({ data }) => {
    const question = String(data?.question ?? "").trim().slice(0, 400);
    if (!question) return { ok: false as const, error: "Escribe una duda." };
    if (!allow(clientBucket("duda"), 30, 10 * 60_000)) return { ok: false as const, error: "Demasiadas dudas. Espera un momento." };
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) return { ok: false as const, error: "Puedo las dudas de aquí: comisión, tiempos, CLABE, vaquita o si me apago." };
    try {
      const res = await fetch("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "grok-3-mini",
          max_tokens: 180,
          messages: [
            { role: "system", content: "Eres la mascota de Nahualdi. Español de México, breve, máximo 70 palabras. CoDi no cobra comisión. No inventes pagos." },
            { role: "user", content: question },
          ],
        }),
      });
      const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const text = body.choices?.[0]?.message?.content?.trim();
      return text ? { ok: true as const, text: text.slice(0, 500) } : { ok: false as const, error: "No pude responder. Intenta una de las dudas de aquí." };
    } catch {
      return { ok: false as const, error: "Se cortó la red. Pregúntame otra vez en un momento." };
    }
  });
