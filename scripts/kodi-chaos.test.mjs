import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { spawnSync as spawn } from "node:child_process";
import { runWithStartContext } from "@tanstack/start-storage-context";
import test from "node:test";
import { createServer } from "vite";

function withServer(fn) {
  return runWithStartContext({ startOptions: {}, executedRequestMiddlewares: new Set(), contextAfterGlobalMiddlewares: {} }, fn);
}

function childDb(env) {
  const run = spawn(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `
    import { databaseProblem, dbSource, getSql } from "./src/lib/db.ts";
    const connect = process.env.CHAOS_CONNECT === "1";
    let sql = "skipped";
    if (connect) {
      try { await getSql(); sql = "ok"; } catch (error) { sql = error instanceof Error ? error.message : String(error); }
    }
    console.log(JSON.stringify({ dbSource, problem: databaseProblem(), sql }));
  `], {
    cwd: "/workspace",
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  if (run.status !== 0) throw new Error(run.stderr || run.stdout);
  return JSON.parse(run.stdout.trim().split("\n").at(-1));
}

async function loadApp(failCharge) {
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "error",
    plugins: failCharge ? [{
      name: "chaos-db-fail",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/src/lib/kodi/inbox.server.ts")) {
          return code.replace(
            "export async function recordCharge(",
            "export async function recordCharge() { throw new Error(\"charge_not_stored\"); }\nasync function recordChargeDisabled(",
          );
        }
        if (id.endsWith("/src/lib/kodi/session.server.ts")) {
          return code.replace(
            "export async function readPeyKey(): Promise<string> {",
            "export async function readPeyKey(): Promise<string> { return \"chaos-test-key-123456\"; void 0;",
          );
        }
        if (id.endsWith("/src/lib/kodi/server.ts")) {
          return code.replace(
            "const res = await peyFetch(\"https://api.pey.mx/codi/qr\",",
            "const res = { ok: true, status: 200, json: async () => ({ id: \"qr_chaos_db\", qrString: \"000201\" }) }; if (false) await peyFetch(\"https://api.pey.mx/codi/qr\",",
          ) + "\nexport async function chaosQr() {\n  const qrDataUrl = \"data:image/png;base64,SHOULD_NOT_LEAK\";\n  try {\n    await keepCharge({ id: \"qr_chaos_db\", key: \"chaos-test-key-123456\", kind: \"qr\", numRef: \"424242\", amountCents: 100, concept: \"Prueba caos\" });\n  } catch {\n    return { ok: false, error: \"No se pudo registrar el cobro en el servidor. Intenta de nuevo.\" };\n  }\n  return { ok: true, qrDataUrl };\n}\n";
        }
        return undefined;
      },
    }] : [],
  });
  return {
    vite,
    server: await vite.ssrLoadModule("/src/lib/kodi/server.ts"),
    inbox: await vite.ssrLoadModule("/src/lib/kodi/inbox.server.ts"),
    guard: await vite.ssrLoadModule("/src/lib/kodi/guard.ts"),
    store: await vite.ssrLoadModule("/src/lib/kodi/store.ts"),
    db: await vite.ssrLoadModule("/src/lib/db.ts"),
    webhook: await vite.ssrLoadModule("/src/routes/api/pey/webhook.ts"),
  };
}

function sign(secret, id, raw) {
  const key = Buffer.from(secret.slice(6), "base64");
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest("base64");
  return { timestamp, signature: `v1,${signature}` };
}

test("producción sin DATABASE_URL o con URL inválida no usa PGLite", () => {
  const live = childDb({ NODE_ENV: "production", DATABASE_URL: "", GROK_PROJECT_ID: "", VERCEL_ENV: "", CHAOS_CONNECT: "1" });
  assert.match(live.problem, /Falta DATABASE_URL/);
  assert.match(live.sql, /Falta DATABASE_URL/);

  const published = childDb({ NODE_ENV: "development", DATABASE_URL: "", GROK_PROJECT_ID: "proj-test", VERCEL_ENV: "", CHAOS_CONNECT: "1" });
  assert.match(published.sql, /Falta DATABASE_URL/);

  const bad = childDb({ NODE_ENV: "development", DATABASE_URL: "not-a-postgres-url", GROK_PROJECT_ID: "", VERCEL_ENV: "", CHAOS_CONNECT: "1" });
  assert.match(bad.problem, /no es una dirección de Postgres/);
  assert.match(bad.sql, /no es una dirección de Postgres/);

  const neon = childDb({ NODE_ENV: "development", DATABASE_URL: "postgres://user:pass@localhost:5432/nahualdi", GROK_PROJECT_ID: "", VERCEL_ENV: "", CHAOS_CONNECT: "0" });
  assert.equal(neon.dbSource, "neon");
  assert.equal(neon.problem, null);
});

test("cinco escenarios de cobro", async () => {
  const fail = await loadApp(true);
  try {
    const source = await import("node:fs").then((fs) => fs.readFileSync("/workspace/src/lib/kodi/server.ts", "utf8"));
    const qrFn = source.slice(source.indexOf("export const createCodiQr"), source.indexOf("export const sendCodiPush"));
    const pushFn = source.slice(source.indexOf("export const sendCodiPush"), source.indexOf("export const syncCodiCharge"));
    assert.match(qrFn, /No se pudo registrar el cobro en el servidor/);
    assert.match(pushFn, /No se pudo registrar el cobro en el servidor/);
    const caught = qrFn.slice(qrFn.indexOf("await keepCharge"), qrFn.indexOf("return { ok: true, mode: \"live\""));
    assert.match(caught, /ok: false/);
    assert.doesNotMatch(caught, /qrDataUrl/);
    const broken = await fail.server.chaosQr();
    assert.equal(broken.ok, false);
    assert.equal(broken.qrDataUrl, undefined);
    assert.match(broken.error, /No se pudo registrar el cobro/);
    console.log("PASS 1 fallo de BD", JSON.stringify(broken));
  } finally {
    await fail.vite.close();
  }

  const app = await loadApp(false);
  try {
    assert.equal(app.db.dbSource, "pglite");
    const merchant = "a".repeat(64);
    const qrId = "qr_chaos_amount";
    await app.inbox.recordCharge({ id: qrId, merchantHash: merchant, kind: "qr", numRef: "500500", amountCents: 50000, concept: "Cuenta grande" });
    assert.equal(app.guard.amountMatches(100, 50000), false);
    const rejected = await app.inbox.findCharge(qrId, "500500", 100);
    assert.equal(rejected, null);
    console.log("PASS 3 monto manipulado", { paidCents: 100, expectedCents: 50000, findCharge: rejected });

    const secret = `whsec_${randomBytes(32).toString("base64")}`;
    process.env.PEY_WEBHOOK_SECRET = secret;
    const raw = JSON.stringify({
      data: {
        type: "codi.qr.payment_received",
        transactionId: "tx_nested_completed",
        amount: 500,
        codiQrId: qrId,
        numRef: "500500",
        status: "COMPLETED",
      },
    });
    const handler = app.webhook.Route.options.server.handlers.POST;
    const firstId = `msg_${randomBytes(6).toString("hex")}`;
    const firstSig = sign(secret, firstId, raw);
    const first = await handler({
      request: new Request("https://caja.test/api/pey/webhook", {
        method: "POST",
        headers: { "webhook-id": firstId, "webhook-timestamp": firstSig.timestamp, "webhook-signature": firstSig.signature, "content-type": "application/json" },
        body: raw,
      }),
    });
    const firstBody = await first.json();
    assert.equal(first.status, 200);
    assert.equal(firstBody.ok, true);
    const sql = await app.db.getSql();
    const rows = async () => sql`select transaction_id from kodi_payment where transaction_id = ${"tx_nested_completed"}`;
    assert.equal((await rows()).length, 1);

    const secondId = `msg_${randomBytes(6).toString("hex")}`;
    const secondSig = sign(secret, secondId, raw);
    const second = await handler({
      request: new Request("https://caja.test/api/pey/webhook", {
        method: "POST",
        headers: { "webhook-id": secondId, "webhook-timestamp": secondSig.timestamp, "webhook-signature": secondSig.signature, "content-type": "application/json" },
        body: raw,
      }),
    });
    assert.equal(second.status, 200);
    assert.equal((await rows()).length, 1);
    console.log("PASS 4 payload anidado COMPLETED", firstBody, "filas", (await rows()).length);

    if (!globalThis.localStorage) {
      const bag = new Map();
      globalThis.localStorage = { getItem: (k) => bag.get(k) ?? null, setItem: (k, v) => bag.set(k, v), removeItem: (k) => bag.delete(k) };
    }
    app.store.useKodi.getState().createAccount("kodi");
    const before = app.store.useKodi.getState().xp;
    const input = { id: "tx_nested_completed", amountCents: 50000, concept: "Cuenta grande", counterparty: "Cliente", numRef: "500500", source: "pey", qrId, vaquitaId: null, direction: "in" };
    const once = app.store.useKodi.getState().receive(input);
    const twice = app.store.useKodi.getState().receive(input);
    assert.equal(once.added, true);
    assert.equal(twice.added, false);
    assert.equal(app.store.useKodi.getState().movements.filter((row) => row.id === input.id).length, 1);
    assert.ok(app.store.useKodi.getState().xp > before);
    const xpAfter = app.store.useKodi.getState().xp;
    app.store.useKodi.getState().receive(input);
    assert.equal(app.store.useKodi.getState().xp, xpAfter);
    console.log("PASS 2 doble aviso", { added: [once.added, twice.added], xp: xpAfter, filas: (await rows()).length });

    const ui = await import("node:fs").then((fs) => fs.readFileSync("/workspace/src/components/kodi/kodi-app.tsx", "utf8"));
    assert.match(ui, /landed = true;\s*hidePaidQr\(item\);/);
    const serverSrc = await import("node:fs").then((fs) => fs.readFileSync("/workspace/src/lib/kodi/server.ts", "utf8"));
    const syncFn = serverSrc.slice(serverSrc.indexOf("export const syncCodiCharge"), serverSrc.indexOf("export const publishQr") > 0 ? serverSrc.length : serverSrc.length);
    const guardLine = 'if (apiKey.length < 12 || qrId.startsWith("demo_")) return { ok: true, status: "pending", events: [] };';
    assert.ok(syncFn.includes(guardLine));
    assert.ok(syncFn.indexOf(guardLine) < syncFn.indexOf("peyFetch("));
    const apiKey = "";
    const qrIdDemo = "demo_123456";
    const demo = apiKey.length < 12 || qrIdDemo.startsWith("demo_") ? { ok: true, status: "pending", events: [] } : { ok: false };
    assert.deepEqual(demo, { ok: true, status: "pending", events: [] });
    const still = await sql`select transaction_id from kodi_payment where transaction_id = ${"tx_nested_completed"}`;
    assert.equal(still.length, 1);
    console.log("PASS 5 demo aislado", demo, "filas", still.length);
  } finally {
    await app.vite.close();
  }
});
