import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { INTRO_LINE, courierName, fieldPhone, fieldText, type ChatMsg, type Envio, type Movement, type Source, type Vaquita, xpFor } from "@/lib/kodi/logic";
import { petById, type SpeciesId } from "@/lib/kodi/pets";
import { autoBattle, coinsFor, nextEncounter, SKILLS, type BattleReport, type SkillId } from "@/lib/kodi/rpg";

const PENDING = "nahualdi-pending";
const QUEUE = "nahualdi-live";
const DEMO = "nahualdi-demo";

export type PendingCharge = {
  qrId: string;
  numRef: string;
  amountCents: number;
  concept: string;
  counterparty: string;
  vaquitaId: string | null;
  until: number;
  qrDataUrl?: string;
  mode?: "demo" | "live";
};

export type ReceiveInput = {
  id: string;
  amountCents: number;
  concept: string;
  counterparty: string;
  numRef: string;
  source: Source;
  qrId: string | null;
  vaquitaId: string | null;
  direction: "in" | "out";
};

type Archived = Movement & { deletedAt: number };

type Data = {
  petName: string;
  species: SpeciesId;
  created: boolean;
  xp: number;
  movements: Movement[];
  archive: Archived[];
  vaquitas: Vaquita[];
  envios: Envio[];
  cancelled: string[];
  chat: ChatMsg[];
  lastLine: string;
  wins: number;
  losses: number;
  coins: number;
  strategy: SkillId;
  lastBattle: BattleReport | null;
  guided: boolean;
  tourSeen: number;
};

type Actions = {
  createAccount: (species: SpeciesId) => void;
  reopenPick: () => void;
  say: (text: string) => void;
  pushKodi: (text: string) => void;
  receive: (input: ReceiveInput) => { added: boolean; battle: BattleReport | null };
  createVaquita: (input: { title: string; goalCents: number; shareCents: number }) => string;
  removeVaquita: (id: string) => void;
  addInvite: (id: string, invite: { name: string; phone: string; numRef: string; amountCents: number }) => void;
  removeInvite: (vaquitaId: string, inviteId: string) => void;
  addEnvio: (input: { who: string; phone: string; amountCents: number; concept: string; numRef: string }) => void;
  removeEnvio: (id: string) => boolean;
  cancelCharge: (numRef: string) => boolean;
  setStrategy: (id: SkillId) => void;
  wipePayments: () => void;
  dropPractice: () => void;
  finishTour: () => void;
};

function nameForSpecies(id: SpeciesId): string {
  return petById(id).name;
}

export function readPendingCharge(): PendingCharge | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PENDING);
    if (!raw) return null;
    return asCharge(JSON.parse(raw) as Partial<PendingCharge>);
  } catch {
    return null;
  }
}

export function writePendingCharge(charge: PendingCharge | null) {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (!charge) sessionStorage.removeItem(PENDING);
    else sessionStorage.setItem(PENDING, JSON.stringify(charge));
  } catch {
    /* el navegador puede bloquearlo */
  }
}

function asCharge(data: Partial<PendingCharge> | null): PendingCharge | null {
  if (!data?.qrId || !data.numRef || !data.amountCents) return null;
  const qr = typeof data.qrDataUrl === "string" && data.qrDataUrl.startsWith("data:image") && data.qrDataUrl.length < 500_000 ? data.qrDataUrl : undefined;
  const mode = data.mode === "demo" || data.mode === "live" ? data.mode : String(data.qrId).startsWith("demo_") ? "demo" : "live";
  return {
    qrId: String(data.qrId).slice(0, 80),
    numRef: String(data.numRef).slice(0, 12),
    amountCents: data.amountCents,
    concept: String(data.concept ?? "Cobro").slice(0, 80),
    counterparty: String(data.counterparty ?? "Alguien").slice(0, 40),
    vaquitaId: data.vaquitaId ? String(data.vaquitaId).slice(0, 40) : null,
    until: typeof data.until === "number" && data.until > 0 ? data.until : Date.now() + 15 * 60 * 1000,
    qrDataUrl: qr,
    mode,
  };
}

export function readPendingCharges(): PendingCharge[] {
  if (typeof sessionStorage === "undefined") return [];
  try {
    const raw = sessionStorage.getItem(QUEUE);
    const parsed = raw ? (JSON.parse(raw) as Partial<PendingCharge>[]) : [];
    const list = (Array.isArray(parsed) ? parsed : []).map((row) => asCharge(row)).filter((row): row is PendingCharge => row != null);
    const one = readPendingCharge();
    if (one && !list.some((row) => row.numRef === one.numRef)) list.unshift(one);
    return list.slice(0, 8);
  } catch {
    return [];
  }
}

export function writePendingCharges(list: PendingCharge[]) {
  if (typeof sessionStorage === "undefined") return;
  try {
    const next = list.slice(0, 8);
    if (next.length === 0) {
      sessionStorage.removeItem(QUEUE);
      writePendingCharge(null);
      return;
    }
    sessionStorage.setItem(QUEUE, JSON.stringify(next));
    writePendingCharge(next[0]);
  } catch {
    try {
      const slim = list.slice(0, 8).map(({ qrDataUrl: _qr, ...row }) => row);
      if (slim.length === 0) return;
      sessionStorage.setItem(QUEUE, JSON.stringify(slim));
      writePendingCharge(slim[0]);
    } catch {
      /* el navegador puede bloquearlo */
    }
  }
}

export function readSessionDemo(): boolean {
  if (typeof sessionStorage === "undefined") return false;
  try {
    return sessionStorage.getItem(DEMO) === "1";
  } catch {
    return false;
  }
}

export function writeSessionDemo(on: boolean) {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (!on) sessionStorage.removeItem(DEMO);
    else sessionStorage.setItem(DEMO, "1");
  } catch {
    /* el navegador puede bloquearlo */
  }
}

function sanitize(raw: Partial<Data> | null): Partial<Data> {
  if (!raw || typeof raw !== "object") return {};
  const species = raw.species === "xiuhte" || raw.species === "cacao" || raw.species === "kodi" ? raw.species : "kodi";
  const movements = Array.isArray(raw.movements)
    ? raw.movements.filter((row) => row && typeof row.amountCents === "number" && (row.direction === "in" || row.direction === "out")).slice(0, 80)
    : [];
  const archive = Array.isArray(raw.archive)
    ? raw.archive.filter((row) => row && typeof row.amountCents === "number" && (row.direction === "in" || row.direction === "out")).slice(0, 80)
    : [];
  const cancelled = Array.isArray(raw.cancelled) ? raw.cancelled.filter((row) => typeof row === "string" && /^\d{4,12}$/.test(row)).slice(0, 40) : [];
  const envios = Array.isArray(raw.envios)
    ? raw.envios.filter((row) => row && typeof row.id === "string" && typeof row.numRef === "string").slice(0, 20)
    : [];
  const vaquitas = Array.isArray(raw.vaquitas) ? raw.vaquitas.filter((row) => row && typeof row.id === "string" && Array.isArray(row.contributions)).slice(0, 20) : [];
  const chat = Array.isArray(raw.chat) ? raw.chat.filter((row) => row && typeof row.text === "string").slice(0, 30) : [];
  const strategy: SkillId = raw.strategy === "escama" || raw.strategy === "mensajero" ? raw.strategy : "coletazo";
  const guided = raw.guided === false ? false : true;
  const tourSeen = typeof raw.tourSeen === "number" && raw.tourSeen >= 0 ? Math.floor(raw.tourSeen) : guided ? 1 : 0;
  const xp = typeof raw.xp === "number" && Number.isFinite(raw.xp) && raw.xp >= 0 ? Math.min(Math.floor(raw.xp), 1_000_000) : 0;
  const coins = typeof raw.coins === "number" && Number.isFinite(raw.coins) && raw.coins >= 0 ? Math.min(Math.floor(raw.coins), 1_000_000) : 0;
  return { ...raw, species, movements, archive, vaquitas, envios, cancelled, chat, strategy, xp, coins, guided, tourSeen };
}

export const useKodi = create<Data & Actions>()(
  persist(
    (set, get) => ({
      petName: "Korilotl",
      species: "kodi",
      created: false,
      xp: 0,
      movements: [],
      archive: [],
      vaquitas: [],
      envios: [],
      cancelled: [],
      chat: [],
      lastLine: INTRO_LINE,
      wins: 0,
      losses: 0,
      coins: 0,
      strategy: "coletazo",
      lastBattle: null,
      guided: true,
      tourSeen: 2,
      createAccount: (species) => {
        const pet = petById(species);
        set({
          created: true,
          species,
          petName: pet.name,
          guided: false,
          tourSeen: 0,
          xp: 0,
          movements: [],
          archive: [],
          vaquitas: [],
          envios: [],
          cancelled: [],
          chat: [],
          wins: 0,
          losses: 0,
          coins: 0,
          strategy: "coletazo",
          lastBattle: null,
          lastLine: `${pet.name} ya está contigo. Cada cobro lo recibe él.`,
        });
      },
      reopenPick: () => set({
        created: false,
        xp: 0,
        movements: [],
        archive: [],
        vaquitas: [],
        envios: [],
        cancelled: [],
        chat: [],
        lastLine: INTRO_LINE,
        wins: 0,
        losses: 0,
        coins: 0,
        strategy: "coletazo",
        lastBattle: null,
        guided: false,
        tourSeen: 0,
      }),
      say: (text) => set({ lastLine: text }),
      pushKodi: (text) =>
        set((s) => ({
          chat: [{ id: crypto.randomUUID(), role: "kodi" as const, text }, ...s.chat].slice(0, 30),
          lastLine: text,
        })),
      receive: (input) => {
        let added = false;
        let battle: BattleReport | null = null;
        set((s) => {
          if (!Number.isInteger(input.amountCents) || input.amountCents < 1 || input.amountCents > 10_000_000) return s;
          if (s.movements.some((row) => row.id === input.id)) return s;
          if (input.direction === "in" && s.cancelled.includes(input.numRef)) return s;
          const courier = courierName(input.direction, input.id);
          const movement: Movement = { ...input, at: Date.now(), courier };
          let vaquitas = s.vaquitas;
          if (input.vaquitaId && input.direction === "in") {
            vaquitas = s.vaquitas.map((v) => {
              if (v.id !== input.vaquitaId) return v;
              if (v.contributions.some((row) => row.numRef === input.numRef)) return v;
              const contributions = [...v.contributions, { id: input.id, name: input.counterparty, amountCents: input.amountCents, source: input.source, numRef: input.numRef }];
              const raised = contributions.reduce((n, c) => n + c.amountCents, 0);
              return { ...v, contributions, celebrated: raised >= v.goalCents };
            });
          }
          const xp = s.xp + xpFor(input.amountCents);
          const foe = nextEncounter(xp, s.wins + s.losses);
          battle = autoBattle({
            xp,
            species: s.species,
            petName: s.petName.trim() || nameForSpecies(s.species),
            strategy: s.strategy,
            foeName: foe.name,
            foePhoto: foe.photo,
            foeId: foe.id,
            foeType: foe.type,
            foePower: foe.power,
            boss: foe.boss,
            amountCents: input.amountCents,
            wins: s.wins,
          });
          const winsNext = s.wins + (battle.over === "win" ? 1 : 0);
          const lossesNext = s.losses + (battle.over === "loss" ? 1 : 0);
          const loot = battle.over === "win" ? coinsFor(foe.name) : 0;
          const pet = s.petName.trim() || nameForSpecies(s.species);
          const lastLine = input.direction === "in" ? `${pet} recibió ${input.concept}.` : `${pet} mandó ${input.concept}.`;
          added = true;
          return { movements: [movement, ...s.movements].slice(0, 80), vaquitas, xp, wins: winsNext, losses: lossesNext, coins: s.coins + loot, lastBattle: battle, lastLine };
        });
        return { added, battle };
      },
      createVaquita: (input) => {
        const title = fieldText(input.title);
        if (!title || !Number.isInteger(input.goalCents) || !Number.isInteger(input.shareCents) || input.goalCents < 1 || input.shareCents < 1 || input.shareCents > input.goalCents || input.goalCents > 10_000_000 || input.goalCents % input.shareCents !== 0) return "";
        const id = crypto.randomUUID();
        set((s) => ({
          vaquitas: [{ id, title, goalCents: input.goalCents, shareCents: input.shareCents, contributions: [], invites: [], celebrated: false }, ...s.vaquitas].slice(0, 20),
        }));
        return id;
      },
      removeVaquita: (id) => set((s) => ({ vaquitas: s.vaquitas.filter((v) => v.id !== id) })),
      addInvite: (id, invite) =>
        set((s) => {
          const name = fieldText(invite.name);
          const phone = fieldPhone(invite.phone);
          if (!name || !phone) return s;
          return { vaquitas: s.vaquitas.map((v) => (v.id === id ? { ...v, invites: [...v.invites, { ...invite, name, phone, id: crypto.randomUUID() }] } : v)) };
        }),
      removeInvite: (vaquitaId, inviteId) =>
        set((s) => ({
          vaquitas: s.vaquitas.map((v) => (v.id === vaquitaId ? { ...v, invites: v.invites.filter((invite) => invite.id !== inviteId) } : v)),
        })),
      addEnvio: (input) =>
        set((s) => {
          if (!Number.isInteger(input.amountCents) || input.amountCents < 1 || input.amountCents > 10_000_000) return s;
          return { envios: [{ id: crypto.randomUUID(), who: input.who.trim().slice(0, 40) || "Alguien", phone: input.phone.replace(/\D/g, "").slice(-10), amountCents: input.amountCents, concept: input.concept.slice(0, 40), numRef: input.numRef, at: Date.now() }, ...s.envios].slice(0, 20) };
        }),
      removeEnvio: (id) => {
        const current = get();
        const row = current.envios.find((item) => item.id === id);
        if (!row) return false;
        if (current.movements.some((m) => m.direction === "in" && m.numRef === row.numRef)) return false;
        set({
          envios: current.envios.filter((item) => item.id !== id),
          cancelled: [...current.cancelled, row.numRef].slice(-40),
        });
        return true;
      },
      cancelCharge: (numRef) => {
        const ref = String(numRef ?? "").slice(0, 12);
        if (!/^\d{4,12}$/.test(ref)) return false;
        const current = get();
        if (current.movements.some((m) => m.direction === "in" && m.numRef === ref)) return false;
        set({
          cancelled: current.cancelled.includes(ref) ? current.cancelled : [...current.cancelled, ref].slice(-40),
          envios: current.envios.filter((item) => item.numRef !== ref),
        });
        return true;
      },
      setStrategy: (id) => {
        if (!SKILLS.some((item) => item.id === id)) return;
        set({ strategy: id });
      },
      wipePayments: () =>
        set((s) => {
          if (s.movements.length === 0) return s;
          const deletedAt = Date.now();
          return {
            movements: [],
            lastBattle: null,
            archive: [...s.movements.map((row) => ({ ...row, deletedAt })), ...s.archive].slice(0, 80),
          };
        }),
      dropPractice: () =>
        set((s) => {
          const rows = s.movements.filter((m) => m.source === "demo" && m.concept === "Prueba del tutorial");
          if (rows.length === 0) return s;
          const fromPractice = s.lastLine.includes("Prueba del tutorial");
          const won = fromPractice && s.lastBattle?.over === "win";
          const lost = fromPractice && s.lastBattle?.over === "loss";
          return {
            movements: s.movements.filter((m) => !(m.source === "demo" && m.concept === "Prueba del tutorial")),
            lastBattle: fromPractice ? null : s.lastBattle,
            xp: Math.max(0, s.xp - rows.reduce((n, row) => n + xpFor(row.amountCents), 0)),
            coins: Math.max(0, s.coins - (won ? s.lastBattle?.loot ?? 0 : 0)),
            wins: won ? Math.max(0, s.wins - 1) : s.wins,
            losses: lost ? Math.max(0, s.losses - 1) : s.losses,
            lastLine: fromPractice ? `${s.petName} ya está contigo. Cada cobro lo recibe él.` : s.lastLine,
          };
        }),
      finishTour: () => set({ guided: true, tourSeen: 2 }),
    }),
    {
      name: "nahualdi-v1",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      merge: (persisted, current) => ({ ...current, ...sanitize((persisted ?? null) as Partial<Data> | null) }),
      partialize: (s) => ({
        petName: s.petName,
        species: s.species,
        created: s.created,
        xp: s.xp,
        movements: s.movements,
        archive: s.archive,
        vaquitas: s.vaquitas.map((v) => ({ ...v, invites: v.invites.map((invite) => ({ ...invite, phone: "" })) })),
        envios: s.envios.map((row) => ({ ...row, phone: row.phone.slice(-4) })),
        cancelled: s.cancelled,
        lastLine: s.lastLine,
        wins: s.wins,
        losses: s.losses,
        coins: s.coins,
        strategy: s.strategy,
        lastBattle: s.lastBattle,
        guided: s.guided,
        tourSeen: s.tourSeen,
      }),
    },
  ),
);

