import { beats, petById, type SpeciesId, type TypeId } from "@/lib/kodi/pets";

export const BATTLE_MIN_XP = 40;
export type SkillId = "coletazo" | "escama" | "mensajero" | "aclarar";

export type Skill = { id: SkillId; name: string; minXp: number; blurb: string };

export const SKILLS: Skill[] = [
  { id: "coletazo", name: "Coletazo", minXp: 0, blurb: "Pegas de frente. También te pueden pegar fuerte." },
  { id: "escama", name: "Escama", minXp: 0, blurb: "Te cubres un turno y pegas al siguiente. Dura más." },
  { id: "mensajero", name: "Mensajero", minXp: 120, blurb: "Llega un golpe extra, sin salirte del combate." },
  { id: "aclarar", name: "Aclarar", minXp: 280, blurb: "Explicas el pago. A veces el otro se queda callado." },
];

export type BattleReport = {
  id: string;
  petName: string;
  petPhoto: string;
  foeName: string;
  foePhoto: string;
  foeId: SpeciesId;
  over: "win" | "loss";
  kodiHp: number;
  foeHp: number;
  kodiMax: number;
  foeMax: number;
  action: string;
  result: string;
  tip: string | null;
  log: string[];
  steps: { line: string; kodiHp: number; foeHp: number }[];
};

const FOES = [
  "Chispa", "Toto", "Maíz", "Nube", "Cente", "Luma", "Popo", "Itza", "Xolo", "Cacao",
  "Tlal", "Brasa", "Hoja", "Oro", "Mote", "Copal", "Yau", "Nene", "Sisa", "Kali",
  "Puma", "Río", "Sol", "Nopal", "Miel", "Lava", "Raíz", "Eco", "Tiza", "Nahui",
];

const TIPS = [
  "Aparta algo antes de gastar, aunque sea poco. Primero tú, luego el antojo.",
  "Si el QR no cuadra con el monto, no lo pagues. Pide que lo armen otra vez.",
  "Una vaquita se cierra cuando el dinero ya cayó, no cuando alguien dijo que sí.",
  "Anota para qué fue el gasto el mismo día. Mañana ya no te vas a acordar.",
  "Un pago chico también cuenta. Revísalo igual que uno grande.",
];

export function xpLevel(xp: number): number {
  return Math.min(100, Math.floor(xp / 40) + 1);
}

export function titleFor(wins: number, species: SpeciesId): string {
  const pet = petById(species);
  if (wins >= 12) return `${pet.name} guardián`;
  if (wins >= 4) return `${pet.name} de oficio`;
  return pet.name;
}

function roll(seed: number): number {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

export function nextEncounter(xp: number, fights: number) {
  const level = xpLevel(xp);
  const boss = level > 0 && level % 10 === 0;
  const index = (level * 3 + fights) % FOES.length;
  const species = (["kodi", "xiuhte", "cacao"] as SpeciesId[])[index % 3];
  const pet = petById(species);
  const power = Math.min(96, 12 + index * 2 + (boss ? 18 : 0));
  return { name: boss ? `${FOES[index]} jefe` : FOES[index], id: species, photo: pet.photo, type: pet.type, power, boss, level };
}

export function autoBattle(input: {
  xp: number;
  species: SpeciesId;
  petName: string;
  strategy: SkillId;
  foeName: string;
  foePhoto: string;
  foeType: TypeId;
  foePower: number;
  foeId: SpeciesId;
  boss: boolean;
  amountCents: number;
  wins: number;
}): BattleReport {
  const you = petById(input.species);
  const level = xpLevel(input.xp);
  const edge = beats(you.type, input.foeType);
  const skill = SKILLS.find((item) => item.id === input.strategy) ?? SKILLS[0];
  const skillBoost = input.xp >= skill.minXp ? (skill.id === "escama" ? 0.06 : skill.id === "aclarar" ? 0.08 : 0.04) : 0;
  const levelEdge = Math.max(-0.12, Math.min(0.12, (level - input.foePower / 8) * 0.015));
  const chance = 0.48 + edge * 0.14 + skillBoost + levelEdge - (input.boss ? 0.06 : 0);
  const luck = roll(input.amountCents + input.wins * 17 + input.foePower);
  const win = luck < Math.max(0.22, Math.min(0.78, chance));
  const kodiMax = 40 + level * 4;
  const foeMax = 36 + Math.round(input.foePower * 0.7);
  const kodiHp = win ? Math.max(8, Math.round(kodiMax * (0.35 + roll(input.amountCents + 3) * 0.4))) : 0;
  const foeHp = win ? 0 : Math.max(6, Math.round(foeMax * 0.3));
  const tip = win ? TIPS[(input.wins + level) % TIPS.length] : null;
  const line = win
    ? `${input.petName} aguanta y cierra el combate.`
    : `${input.foeName} se queda con el último golpe.`;
  const result = win
    ? `Ganó ${input.petName}. Perdió ${input.foeName}.`
    : `Ganó ${input.foeName}. Perdió ${input.petName}.`;
  return {
    id: `bat_${input.amountCents}_${input.wins}`,
    petName: input.petName,
    petPhoto: you.photo,
    foeName: input.foeName,
    foePhoto: input.foePhoto,
    foeId: input.foeId,
    over: win ? "win" : "loss",
    kodiHp,
    foeHp,
    kodiMax,
    foeMax,
    action: skill.name,
    result,
    tip,
    log: [line, result],
    steps: [
      { line: `${input.petName} usa ${skill.name}.`, kodiHp: kodiMax, foeHp: foeMax },
      { line, kodiHp, foeHp },
    ],
  };
}
