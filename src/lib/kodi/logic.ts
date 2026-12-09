export type Direction = "in" | "out";
export type Source = "pey" | "demo" | "banco" | "aviso";

export type Movement = {
  id: string;
  at: number;
  direction: Direction;
  amountCents: number;
  concept: string;
  counterparty: string;
  source: Source;
  numRef: string;
  courier: string;
  qrId: string | null;
  vaquitaId: string | null;
};

export type Contribution = { id: string; name: string; amountCents: number; source: Source; numRef: string };
export type Invite = { id: string; name: string; phone: string; numRef: string; amountCents: number };
export type Vaquita = {
  id: string;
  title: string;
  goalCents: number;
  shareCents: number;
  contributions: Contribution[];
  invites: Invite[];
  celebrated: boolean;
};

export type Envio = {
  id: string;
  who: string;
  phone: string;
  amountCents: number;
  concept: string;
  numRef: string;
  at: number;
};

export type ChatMsg = { id: string; role: "kodi" | "user"; text: string };

export const INTRO_LINE = "Elige a tu compañero. Cada cobro lo recibe él, y te dice qué pasó.";

const moneyFmt = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whenFmt = new Intl.DateTimeFormat("es-MX", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const STAGES = [
  { name: "Huevo", min: 0 },
  { name: "Cría", min: 40 },
  { name: "Oficio", min: 120 },
  { name: "Guardián", min: 280 },
  { name: "Nahual", min: 520 },
];

export function money(cents: number): string {
  return moneyFmt.format(cents / 100);
}

export function pesosToCents(raw: string): number | null {
  const text = String(raw ?? "").trim().slice(0, 12);
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(text)) return null;
  const n = Number(text.replace(",", "."));
  if (!Number.isFinite(n) || n < 0.01 || n > 100_000) return null;
  const cents = Math.round(n * 100);
  if (!Number.isInteger(cents) || cents < 1 || cents > 10_000_000) return null;
  return cents;
}

export function fieldText(raw: string, max = 40): string | null {
  const text = String(raw ?? "").replace(/[\u0000-\u001F<>]/g, "").trim().slice(0, max);
  if (text.length < 2) return null;
  return text;
}

export function fieldPhone(raw: string): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "").slice(-10);
  return /^[2-9]\d{9}$/.test(digits) ? digits : null;
}

export function makeRef(): string {
  return String(Math.floor(1000000 + Math.random() * 9000000));
}

export function whenLabel(at: number): string {
  return whenFmt.format(at);
}

export function sourceLabel(source: Source): string {
  if (source === "pey") return "CoDi";
  if (source === "aviso") return "Avisó que ya pagó";
  if (source === "banco") return "Lo anotaste";
  return "Prueba";
}

export function courierName(direction: Direction, seed: string): string {
  const names = direction === "in" ? ["Tato", "Luma", "Nube", "Cente"] : ["Tato", "Luma", "Nube", "Cente"];
  let n = 0;
  for (const ch of seed) n += ch.charCodeAt(0);
  return names[n % names.length];
}

export function stageFor(xp: number): { name: string; next: string | null; progress: number } {
  let current = STAGES[0];
  let next = STAGES[1];
  for (let i = 0; i < STAGES.length; i++) {
    if (xp >= STAGES[i].min) {
      current = STAGES[i];
      next = STAGES[i + 1];
    }
  }
  if (!next) return { name: current.name, next: null, progress: 1 };
  const span = next.min - current.min;
  return { name: current.name, next: next.name, progress: Math.min(1, (xp - current.min) / span) };
}

export function totals(rows: Movement[]): { inn: number; out: number } {
  return rows.reduce(
    (acc, row) => {
      if (row.direction === "in") acc.inn += row.amountCents;
      else acc.out += row.amountCents;
      return acc;
    },
    { inn: 0, out: 0 },
  );
}

export function waLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, "");
  const to = digits.length === 10 ? `52${digits}` : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export function chargeNote(input: { who: string; amount: string; concept: string; ref: string; demo: boolean; qrUrl?: string }): string {
  const name = input.who.trim();
  const hello = name ? `Hola, ${name}.` : "Hola.";
  const lines = [
    hello,
    "",
    `Te escribo del puesto. Tu cuenta de hoy es de ${input.amount}, por ${input.concept}.`,
    "Puedes pagarla con CoDi desde tu banco, con calma. El QR va con este mensaje por si prefieres escanearlo.",
  ];
  if (input.qrUrl) lines.push("", input.qrUrl);
  if (input.demo) lines.push("", "Es una prueba de Nahualdini, así que todavía no hay que pagar.");
  lines.push("", `Referencia ${input.ref}.`, "Gracias, de verdad.");
  return lines.join("\n");
}

export function vaquitaNote(input: { who: string; amount: string; title: string; link: string; demo: boolean }): string {
  const name = input.who.trim();
  const hello = name && name.toLowerCase() !== "alguien" ? `Hola, ${name}.` : "Hola.";
  const lines = [
    hello,
    "",
    `Estamos juntando para ${input.title}. Tu parte es de ${input.amount}.`,
    "Cuando puedas, abre el cobro y págala con CoDi desde tu banco. Sin prisa.",
    "",
    input.link,
  ];
  if (input.demo) lines.push("", "Es una prueba de Nahualdini, así que todavía no hay que pagar.");
  lines.push("", "Gracias por sumarte.");
  return lines.join("\n");
}

export function ticketNote(input: { who: string; amount: string; concept: string; ref: string; demo: boolean }): string {
  const name = input.who.trim();
  const hello = name && name.toLowerCase() !== "alguien" ? `Hola, ${name}.` : "Hola.";
  const lines = [
    hello,
    "",
    `Te dejo el comprobante de ${input.amount}, por ${input.concept}.`,
    "La imagen va con este mensaje, para que la tengas a la mano.",
  ];
  if (input.demo) lines.push("", "Es una prueba de Nahualdini. Nadie pagó de verdad.");
  lines.push("", `Referencia ${input.ref}.`, "Gracias, de verdad.");
  return lines.join("\n");
}

export function inviteSettled(invite: { numRef: string; name: string }, contributions: { numRef: string; name: string }[]): boolean {
  return contributions.some((row) => row.numRef !== "" && row.numRef === invite.numRef);
}

export function xpFor(cents: number): number {
  if (!Number.isFinite(cents) || cents < 100) return 0;
  return Math.max(8, Math.min(40, Math.round(Math.sqrt(cents / 100) * 4)));
}
