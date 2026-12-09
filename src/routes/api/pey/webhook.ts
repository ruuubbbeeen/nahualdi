import { createFileRoute } from "@tanstack/react-router";
import { verifyWebhookHmac } from "@/lib/kodi/hmac";
import { findCharge, rememberPayment, audit } from "@/lib/kodi/inbox.server";
import { allowDurable, clientBucket, ipFrom } from "@/lib/kodi/limit";
import { claimNonce, releaseNonce } from "@/lib/kodi/replay";
import { readWebhookSecret } from "@/lib/kodi/session.server";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

async function handlePost({ request }: { request: Request }): Promise<Response> {
  if (process.env.VERCEL_ENV === "production") {
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    if (proto !== "https") return json({ ok: false, error: "se requiere https" }, 400);
  }
  const raw = await request.text();
  if (raw.length > 100_000) return json({ ok: false, error: "payload grande" }, 413);
  if (!(await allowDurable(clientBucket("webhook-ip"), 300, 10 * 60_000))) return json({ ok: false, error: "demasiados avisos" }, 429);
  const verdict = verifyWebhookHmac({
    secret: process.env.PEY_WEBHOOK_SECRET?.trim() || (await readWebhookSecret()),
    id: request.headers.get("webhook-id") ?? "",
    timestamp: request.headers.get("webhook-timestamp") ?? "",
    signature: request.headers.get("webhook-signature") ?? "",
    raw,
  });
  if (verdict === "missing") return json({ ok: false, error: "falta PEY_WEBHOOK_SECRET" }, 503);
  if (verdict === "bad") return json({ ok: false, error: "firma inválida" }, 401);
  const allowlist = (process.env.PEY_WEBHOOK_IPS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if (allowlist.length > 0) {
    const ip = ipFrom(request.headers);
    if (!allowlist.includes(ip)) return json({ ok: false, error: "origen no permitido" }, 403);
  }
  if (!(await allowDurable(clientBucket("webhook"), 120, 10 * 60_000))) return json({ ok: false, error: "demasiados avisos" }, 429);
  const hookId = request.headers.get("webhook-id")?.trim() ?? "";
  const claimed = await claimNonce(hookId);
  if (claimed === "replay") return json({ ok: true, duplicate: true });
  if (claimed === "down") return json({ ok: false, error: "no se pudo guardar" }, 503);
  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return json({ ok: true, ignored: true });
    body = parsed as Record<string, unknown>;
  } catch {
    await releaseNonce(hookId);
    return json({ ok: false, error: "json inválido" }, 400);
  }
  const nested = body.data;
  const payload = nested && typeof nested === "object" && !Array.isArray(nested) ? { ...body, ...(nested as Record<string, unknown>) } : body;
  const type = typeof payload.type === "string" ? payload.type : "";
  const allowed = type === "codi.qr.payment_received" || type === "codi.pn.payment_received" || type === "payment_link.status_updated";
  if (!allowed || (type === "payment_link.status_updated" && payload.status !== "paid")) return json({ ok: true, ignored: true });
  const transactionId = typeof payload.transactionId === "string" ? payload.transactionId.slice(0, 80) : "";
  const amount = typeof payload.amount === "number" ? payload.amount : Number(payload.amount);
  const amountCents = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : null;
  if (!transactionId || amountCents == null) return json({ ok: true, ignored: true });
  const qrRaw = payload.codiQrId ?? payload.qrId ?? "";
  const qrId = typeof qrRaw === "string" && qrRaw ? qrRaw.slice(0, 80) : transactionId;
  const numRef = String(payload.numRef ?? "").replace(/\D/g, "").slice(0, 12);
  let charge: Awaited<ReturnType<typeof findCharge>> = null;
  try {
    charge = await findCharge(qrId, numRef, amountCents);
  } catch {
    await releaseNonce(hookId);
    return json({ ok: false, error: "no se pudo guardar" }, 500);
  }
  if (!charge) {
    await audit("webhook", "webhook_ignored", (qrId || numRef).slice(0, 80));
    return json({ ok: true, ignored: true });
  }
  try {
    await rememberPayment({ transactionId, qrId: charge.id, amountCents: charge.amountCents, numRef: charge.numRef || numRef, merchantHash: charge.merchantHash });
    await audit(charge.merchantHash, "webhook_ok", charge.id);
  } catch {
    await releaseNonce(hookId);
    return json({ ok: false, error: "no se pudo guardar" }, 500);
  }
  return json({ ok: true });
}

export const Route = createFileRoute("/api/pey/webhook")({
  server: { handlers: { POST: handlePost } },
});
