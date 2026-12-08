import { randomBytes } from "node:crypto";

type Saved = { bytes: Uint8Array; until: number };
const g = globalThis as typeof globalThis & { __kodiQr?: Map<string, Saved> };

function bag(): Map<string, Saved> {
  g.__kodiQr ??= new Map();
  return g.__kodiQr;
}

export function keepQrPng(bytes: Uint8Array): string {
  const now = Date.now();
  const images = bag();
  for (const [id, row] of images) if (row.until < now) images.delete(id);
  while (images.size > 40) {
    const first = images.keys().next().value;
    if (!first) break;
    images.delete(first);
  }
  const id = randomBytes(9).toString("base64url");
  images.set(id, { bytes, until: now + 30 * 60 * 1000 });
  return id;
}

export function readQrPng(id: string): Uint8Array | null {
  if (!/^[\w-]{8,24}$/.test(id)) return null;
  const row = bag().get(id);
  if (!row || row.until < Date.now()) return null;
  return row.bytes;
}