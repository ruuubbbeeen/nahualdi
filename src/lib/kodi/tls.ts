import https from "node:https";
import tls from "node:tls";
import { X509Certificate, createHash } from "node:crypto";

const HOST = "api.pey.mx";
const DEFAULT_PINS = [
  "e0df5049378da969f51e16c67c35b30faccfbd983c2f0e31d19178f9757c36ed",
  "0f11f8b6de342fe79db85eacce963a4ce365c6166105dfa927dc1b1e54367eec",
];

function pins(): Set<string> {
  const fromEnv = (process.env.PEY_SPKI_SHA256 ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => /^[a-f0-9]{64}$/.test(item));
  return new Set(fromEnv.length > 0 ? fromEnv : DEFAULT_PINS);
}

function spkiHex(raw: Buffer | undefined): string {
  if (!raw?.length) return "";
  try {
    const key = new X509Certificate(raw).publicKey.export({ type: "spki", format: "der" });
    return createHash("sha256").update(key).digest("hex");
  } catch {
    return "";
  }
}

function identity(host: string, cert: tls.PeerCertificate): Error | undefined {
  if (host !== HOST) return new Error("certificado de otro sitio");
  const mismatch = tls.checkServerIdentity(host, cert);
  if (mismatch) return mismatch;
  const until = Date.parse(cert.valid_to);
  if (!Number.isFinite(until) || until <= Date.now()) return new Error("certificado vencido");
  const allowed = pins();
  const leaf = spkiHex(cert.raw);
  const issuer = spkiHex((cert as tls.DetailedPeerCertificate).issuerCertificate?.raw);
  if (!allowed.has(leaf) && !allowed.has(issuer)) return new Error("certificado no fijado");
  return undefined;
}

const agent = new https.Agent({ keepAlive: true, rejectUnauthorized: true, minVersion: "TLSv1.2", maxVersion: "TLSv1.3", checkServerIdentity: identity });

export function securePeyRequest(url: string, init: { method?: string; headers?: Record<string, string>; body?: string }): Promise<Response> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return Promise.reject(new Error("ssl"));
  }
  if (target.protocol !== "https:" || target.hostname !== HOST) return Promise.reject(new Error("ssl"));
  return new Promise((resolve, reject) => {
    let done = false;
    const fail = (error: unknown) => {
      if (done) return;
      done = true;
      reject(error instanceof Error ? error : new Error("ssl"));
    };
    const req = https.request(
      {
        agent,
        hostname: HOST,
        servername: HOST,
        method: init.method ?? "GET",
        path: `${target.pathname}${target.search}`,
        headers: init.headers,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
        checkServerIdentity: identity,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 512_000) {
            req.destroy(new Error("respuesta grande"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          if (done) return;
          done = true;
          resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 0 }));
        });
      },
    );
    req.setTimeout(12_000, () => req.destroy(new Error("timeout")));
    req.on("error", fail);
    if (init.body) req.write(init.body);
    req.end();
  });
}
