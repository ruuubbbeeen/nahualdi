import { PNG } from "pngjs";
import QRCode from "qrcode";

const INK = [28, 20, 8] as const;
const PAPER = [255, 250, 243] as const;
const GOLD = [231, 179, 74] as const;

function mix(into: Uint8Array, i: number, rgb: readonly [number, number, number], cover: number) {
  if (cover <= 0) return;
  const a = Math.min(1, cover);
  into[i] = Math.round(into[i] * (1 - a) + rgb[0] * a);
  into[i + 1] = Math.round(into[i + 1] * (1 - a) + rgb[1] * a);
  into[i + 2] = Math.round(into[i + 2] * (1 - a) + rgb[2] * a);
  into[i + 3] = 255;
}

function stampCircle(data: Uint8Array, width: number, cx: number, cy: number, radius: number, rgb: readonly [number, number, number]) {
  const x0 = Math.max(0, Math.floor(cx - radius - 1));
  const y0 = Math.max(0, Math.floor(cy - radius - 1));
  const x1 = Math.min(width - 1, Math.ceil(cx + radius + 1));
  const y1 = Math.min(width - 1, Math.ceil(cy + radius + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cover = Math.min(1, Math.max(0, radius + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
      mix(data, (y * width + x) * 4, rgb, cover);
    }
  }
}

function stampRoundRect(data: Uint8Array, width: number, x: number, y: number, w: number, h: number, radius: number, rgb: readonly [number, number, number]) {
  const x0 = Math.max(0, Math.floor(x - 1));
  const y0 = Math.max(0, Math.floor(y - 1));
  const x1 = Math.min(width - 1, Math.ceil(x + w + 1));
  const y1 = Math.min(width - 1, Math.ceil(y + h + 1));
  const hx = w / 2 - radius;
  const hy = h / 2 - radius;
  const cx = x + w / 2;
  const cy = y + h / 2;
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = Math.abs(px + 0.5 - cx) - hx;
      const dy = Math.abs(py + 0.5 - cy) - hy;
      const ax = Math.max(dx, 0);
      const ay = Math.max(dy, 0);
      const dist = Math.min(Math.max(dx, dy), 0) + Math.hypot(ax, ay) - radius;
      mix(data, (py * width + px) * 4, rgb, Math.min(1, Math.max(0, 0.5 - dist)));
    }
  }
}

function finder(data: Uint8Array, width: number, ox: number, oy: number, cell: number) {
  const u = cell;
  stampRoundRect(data, width, ox, oy, 7 * u, 7 * u, 2 * u, INK);
  stampRoundRect(data, width, ox + u, oy + u, 5 * u, 5 * u, 1.4 * u, PAPER);
  stampRoundRect(data, width, ox + 2 * u, oy + 2 * u, 3 * u, 3 * u, u, INK);
}

function letterN(data: Uint8Array, width: number, cx: number, cy: number, size: number) {
  const thick = size * 0.16;
  const h = size * 0.62;
  const w = size * 0.46;
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  stampRoundRect(data, width, x0, y0, thick, h, thick / 2, INK);
  stampRoundRect(data, width, x0 + w - thick, y0, thick, h, thick / 2, INK);
  const steps = Math.ceil(h);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stampCircle(data, width, x0 + thick / 2 + (w - thick) * t, y0 + h * t, thick * 0.48, INK);
  }
}

export async function paintQr(text: string): Promise<string> {
  const qr = QRCode.create(text, { errorCorrectionLevel: "H" });
  const n = qr.modules.size;
  const cell = 12;
  const quiet = 4;
  const span = (n + quiet * 2) * cell;
  const png = new PNG({ width: span, height: span });
  png.data.fill(255);
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = PAPER[0];
    png.data[i + 1] = PAPER[1];
    png.data[i + 2] = PAPER[2];
  }
  const origin = (index: number) => (index + quiet) * cell;
  finder(png.data, span, origin(0), origin(0), cell);
  finder(png.data, span, origin(n - 7), origin(0), cell);
  finder(png.data, span, origin(0), origin(n - 7), cell);
  const inFinder = (row: number, col: number) => (row < 7 && col < 7) || (row < 7 && col >= n - 7) || (row >= n - 7 && col < 7);
  const mid = span / 2;
  const badge = cell * 4.6;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (!qr.modules.get(row, col) || inFinder(row, col)) continue;
      const cx = origin(col) + cell / 2;
      const cy = origin(row) + cell / 2;
      if (Math.hypot(cx - mid, cy - mid) < badge) continue;
      stampCircle(png.data, span, cx, cy, cell * 0.36, INK);
    }
  }
  stampCircle(png.data, span, mid, mid, badge, PAPER);
  stampCircle(png.data, span, mid, mid, cell * 3.5, GOLD);
  letterN(png.data, span, mid, mid, cell * 4.2);
  const buffer = PNG.sync.write(png);
  return `data:image/png;base64,${Buffer.from(buffer).toString("base64")}`;
}