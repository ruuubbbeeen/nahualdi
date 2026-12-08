import { beats, petById, type SpeciesId, type TypeId } from "@/lib/kodi/pets";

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

type Foe = { name: string; type: TypeId; power: number; boss?: boolean };

const ENEMIES: Foe[] = [
  { name: "Chispa", type: "fire", power: 12 },
  { name: "Toto", type: "water", power: 14 },
  { name: "Nube", type: "water", power: 16 },
  { name: "Cente", type: "plant", power: 18 },
  { name: "Luma", type: "fire", power: 20 },
  { name: "Popo", type: "fire", power: 22 },
  { name: "Itza", type: "water", power: 24 },
  { name: "Tlal", type: "water", power: 26 },
  { name: "Brasa", type: "fire", power: 28 },
  { name: "Hoja", type: "plant", power: 30 },
  { name: "Mote", type: "plant", power: 32 },
  { name: "Copal", type: "fire", power: 34 },
  { name: "Yau", type: "water", power: 36 },
  { name: "Nene", type: "plant", power: 38 },
  { name: "Sisa", type: "plant", power: 40 },
  { name: "Puma", type: "fire", power: 42 },
  { name: "Río", type: "water", power: 44 },
  { name: "Sol", type: "fire", power: 46 },
  { name: "Nopal", type: "plant", power: 48 },
  { name: "Miel", type: "plant", power: 50 },
  { name: "Lava", type: "fire", power: 52 },
  { name: "Raíz", type: "plant", power: 54 },
  { name: "Eco", type: "water", power: 56 },
  { name: "Tiza", type: "water", power: 58 },
  { name: "Comal", type: "fire", power: 60 },
  { name: "Olote", type: "plant", power: 62 },
  { name: "Mixi", type: "water", power: 64 },
  { name: "Chapu", type: "fire", power: 66 },
  { name: "Tenoch", type: "plant", power: 68 },
  { name: "Nahui", type: "water", power: 70 },
];

const BOSSES: Foe[] = [
  { name: "Tláloc", type: "water", power: 48, boss: true },
  { name: "Mayahuel", type: "plant", power: 54, boss: true },
  { name: "Chalchiu", type: "water", power: 60, boss: true },
  { name: "Huehue", type: "fire", power: 66, boss: true },
  { name: "Xóchitl", type: "plant", power: 72, boss: true },
  { name: "Quetzal", type: "water", power: 78, boss: true },
  { name: "Coatli", type: "plant", power: 84, boss: true },
  { name: "Tezcat", type: "fire", power: 88, boss: true },
  { name: "Huitzil", type: "fire", power: 92, boss: true },
  { name: "Tonatiuh", type: "fire", power: 96, boss: true },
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
  const boss = level > 0 && level % 10 === 0 ? BOSSES[(level / 10 - 1) % BOSSES.length] : null;
  const foe = boss ?? ENEMIES[(level + fights) % ENEMIES.length];
  const id: SpeciesId = foe.type === "water" ? "kodi" : foe.type === "fire" ? "xiuhte" : "cacao";
  const photo = foe.type === "water" ? "/foe-charco.jpg" : foe.type === "fire" ? "/foe-brasa.jpg" : "/foe-hoja.jpg";
  return { name: foe.name, id, photo, type: foe.type, power: foe.power, boss: Boolean(foe.boss), level };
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
  const skillBonus = input.xp >= skill.minXp ? (skill.id === "aclarar" ? 16 : skill.id === "mensajero" ? 12 : skill.id === "escama" ? 8 : 4) : 0;
  const youPower = Math.min(96, 8 + level * 2) + edge * 18 + skillBonus;
  const them = input.foePower + (input.boss ? 8 : 0);
  const margin = youPower - them;
  const chance = margin >= 28 ? 0.86 : margin >= 16 ? 0.74 : margin >= 6 ? 0.64 : margin >= -6 ? 0.5 : margin >= -16 ? 0.34 : margin >= -28 ? 0.22 : 0.14;
  const luck = roll(input.amountCents + input.wins * 17 + input.foePower);
  const win = luck < chance;
  const kodiMax = 40 + level * 4;
  const foeMax = 36 + Math.round(input.foePower * 0.7);
  const kodiHp = win ? Math.max(8, Math.round(kodiMax * (0.35 + roll(input.amountCents + 3) * 0.4))) : 0;
  const foeHp = win ? 0 : Math.max(6, Math.round(foeMax * 0.3));
  const tip = TIPS[(input.wins + level + (win ? 0 : 2)) % TIPS.length];
  const reason = edge > 0 ? "Tu tipo pega más." : edge < 0 ? "Su tipo te tapa." : margin >= 8 ? "Llegas con más nivel." : margin <= -8 ? "Te gana en nivel." : "Va parejo.";
  const line = win
    ? `${input.petName} cierra el combate. ${reason}`
    : `${input.foeName} se queda el último golpe. ${reason}`;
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
