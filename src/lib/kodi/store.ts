import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { INTRO_LINE, courierName, type ChatMsg, type Movement, type Source, type Vaquita, xpFor } from "@/lib/kodi/logic";
import { petById, type SpeciesId } from "@/lib/kodi/pets";
import { autoBattle, BATTLE_MIN_XP, nextEncounter, SKILLS, type BattleReport, type SkillId } from "@/lib/kodi/rpg";

const PENDING = "nahualdi-pending";
const DEMO = "nahualdi-demo";

export type PendingCharge = {
  qrId: string;
  numRef: string;
  amountCents: number;
  concept: string;
  counterparty: string;
  vaquitaId: string | null;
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

type Data = {
  petName: string;
  species: SpeciesId;
  created: boolean;
  xp: number;
  movements: Movement[];
  vaquitas: Vaquita[];
  chat: ChatMsg[];
  lastLine: string;
  wins: number;
  losses: number;
  strategy: SkillId;
  lastBattle: BattleReport | null;
};

type Actions = {
  createAccount: (species: SpeciesId) => void;
  reopenPick: () => void;
  say: (text: string) => void;
  pushKodi: (text: string) => void;
  receive: (input: ReceiveInput) => { added: boolean; battle: BattleReport | null };
  createVaquita: (input: { title: string; goalCents: number; shareCents: number }) => void;
  addInvite: (id: string, invite: { name: string; phone: string; numRef: string; amountCents: number }) => void;
  setStrategy: (id: SkillId) => void;
  wipePayments: () => void;
};

function nameForSpecies(id: SpeciesId): string {
  return petById(id).name;
}

export function readPendingCharge(): PendingCharge | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(PENDING);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<PendingCharge>;
    if (!data.qrId || !data.numRef || !data.amountCents) return null;
    return data as PendingCharge;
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
  const strategy = raw.strategy === "escama" || raw.strategy === "mensajero" || raw.strategy === "aclarar" || raw.strategy === "coletazo" ? raw.strategy : "coletazo";
  const cap = (value: unknown, max: number) => {
    const n = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : 0;
    return Math.max(0, Math.min(max, n));
  };
  const next: Partial<Data> = {
    species,
    created: raw.created === true,
    xp: cap(raw.xp, 1_000_000),
    wins: cap(raw.wins, 100_000),
    losses: cap(raw.losses, 100_000),
    strategy,
    movements: Array.isArray(raw.movements) ? raw.movements.slice(0, 80) : [],
    vaquitas: Array.isArray(raw.vaquitas)
      ? raw.vaquitas.slice(0, 20).map((row) => {
          const v = row as Vaquita;
          return {
            ...v,
            title: typeof v?.title === "string" ? v.title.slice(0, 60) : "",
            contributions: Array.isArray(v?.contributions) ? v.contributions.slice(0, 40) : [],
            invites: Array.isArray(v?.invites) ? v.invites.slice(0, 40) : [],
          };
        })
      : [],
    chat: Array.isArray(raw.chat) ? raw.chat.slice(0, 30) : [],
    lastBattle: raw.lastBattle && typeof raw.lastBattle === "object" ? raw.lastBattle : null,
  };
  if (typeof raw.petName === "string") next.petName = raw.petName.slice(0, 40);
  if (typeof raw.lastLine === "string") next.lastLine = raw.lastLine.slice(0, 240);
  return next;
}

export const useKodi = create<Data & Actions>()(
  persist(
    (set, get) => ({
      petName: "Korilotl",
      species: "kodi",
      created: false,
      xp: 0,
      movements: [],
      vaquitas: [],
      chat: [],
      lastLine: INTRO_LINE,
      wins: 0,
      losses: 0,
      strategy: "coletazo",
      lastBattle: null,
      createAccount: (species) => {
        const pet = petById(species);
        set({ created: true, species, petName: pet.name, lastLine: `${pet.name} ya está contigo. Cada cobro lo recibe él.` });
      },
      reopenPick: () => set({ created: false }),
      say: (text) => set({ lastLine: text }),
      pushKodi: (text) =>
        set((s) => ({
          chat: [{ id: crypto.randomUUID(), role: "kodi" as const, text }, ...s.chat].slice(0, 30),
          lastLine: text,
        })),
      receive: (input) => {
        const s = get();
        if (s.movements.some((row) => row.id === input.id)) return { added: false, battle: null };
        const courier = courierName(input.direction, input.id);
        const movement: Movement = { ...input, at: Date.now(), courier };
        let vaquitas = s.vaquitas;
        if (input.vaquitaId && input.direction === "in") {
          vaquitas = s.vaquitas.map((v) => {
            if (v.id !== input.vaquitaId) return v;
            const contributions = [...v.contributions, { id: input.id, name: input.counterparty, amountCents: input.amountCents, source: input.source, numRef: input.numRef }];
            const raised = contributions.reduce((n, c) => n + c.amountCents, 0);
            return { ...v, contributions, celebrated: raised >= v.goalCents };
          });
        }
        const xp = s.xp + xpFor(input.amountCents);
        let battle: BattleReport | null = null;
        let wins = s.wins;
        let losses = s.losses;
        if (xp >= BATTLE_MIN_XP) {
          const foe = nextEncounter(xp, wins + losses);
          battle = autoBattle({
            xp,
            species: s.species,
            petName: s.petName.trim() || nameForSpecies(s.species),
            strategy: s.strategy,
            foeId: foe.id,
            foeName: foe.name,
            foePhoto: foe.photo,
            foeType: foe.type,
            foePower: foe.power,
            boss: foe.boss,
            amountCents: input.amountCents,
            wins,
          });
          if (battle.over === "win") wins += 1;
          else losses += 1;
        }
        const pet = s.petName.trim() || nameForSpecies(s.species);
        const lastLine = input.direction === "in" ? `${pet} recibió ${input.concept}.` : `${pet} mandó ${input.concept}.`;
        set({ movements: [movement, ...s.movements].slice(0, 80), vaquitas, xp, wins, losses, lastBattle: battle, lastLine });
        return { added: true, battle };
      },
      createVaquita: (input) =>
        set((s) => ({
          vaquitas: [{ id: crypto.randomUUID(), title: input.title, goalCents: input.goalCents, shareCents: input.shareCents, contributions: [], invites: [], celebrated: false }, ...s.vaquitas].slice(0, 20),
        })),
      addInvite: (id, invite) =>
        set((s) => ({
          vaquitas: s.vaquitas.map((v) => (v.id === id ? { ...v, invites: [...v.invites, { ...invite, id: crypto.randomUUID() }] } : v)),
        })),
      setStrategy: (id) => {
        const skill = SKILLS.find((item) => item.id === id);
        if (!skill || get().xp < skill.minXp) return;
        set({ strategy: id });
      },
      wipePayments: () => set({ movements: [], lastBattle: null }),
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
        vaquitas: s.vaquitas,
        chat: s.chat,
        lastLine: s.lastLine,
        wins: s.wins,
        losses: s.losses,
        strategy: s.strategy,
        lastBattle: s.lastBattle,
      }),
    },
  ),
);
