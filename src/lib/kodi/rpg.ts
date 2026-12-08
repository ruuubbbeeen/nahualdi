import { beats, petById, type SpeciesId, type TypeId } from "@/lib/kodi/pets";

export type SkillId = "coletazo" | "escama" | "mensajero";

export type Skill = { id: SkillId; name: string; minXp: number; blurb: string };

const MOVE_NAMES: Record<TypeId, [string, string, string]> = {
  water: ["Chapoteón", "Remolino", "Branquia"],
  fire: ["Chispazo", "Brasa", "Mazorca"],
  plant: ["Enredadera", "Espina", "Raíz"],
};

export function movesFor(type: TypeId): Skill[] {
  const [a, b, c] = MOVE_NAMES[type];
  return [
    { id: "coletazo", name: a, minXp: 0, blurb: `Vence a ${b}.` },
    { id: "escama", name: b, minXp: 0, blurb: `Vence a ${c}.` },
    { id: "mensajero", name: c, minXp: 0, blurb: `Vence a ${a}.` },
  ];
}

export const SKILLS: Skill[] = movesFor("water");

const FOE_POOL: Record<TypeId, string[]> = {
  water: ["Gotazo", "Marea", "Charco", "Riada", "Salpicón", "Ola", "Burbuja", "Cauce", "Rocío", "Laguna", "Chorro", "Poza", "Espuma", "Manantial", "Cascada", "Niebla"],
  fire: ["Ceniza", "Lumbre", "Chamusco", "Fogata", "Ascua", "Humo", "Rescoldo", "Llama", "Tizón", "Fogonazo", "Yesca", "Carbón", "Chisporroteo", "Llamarada", "Brasero", "Pavesa"],
  plant: ["Tallo", "Pétalo", "Semilla", "Bejuco", "Ortiga", "Zarcillo", "Copo", "Guía", "Brote", "Yema", "Vaina", "Liana", "Musgo", "Penca", "Savia", "Retoño"],
};

export function coinsFor(name: string): 1 | 2 | 3 {
  let n = 0;
  for (const ch of name) n = (n * 33 + ch.charCodeAt(0)) % 997;
  return ((n % 3) + 1) as 1 | 2 | 3;
}

export function foeMoves(name: string, type: TypeId): [string, string, string] {
  const pool = FOE_POOL[type];
  let n = 0;
  for (const ch of name) n = (n * 33 + ch.charCodeAt(0)) % 997;
  return [pool[n % pool.length], pool[(n + 5) % pool.length], pool[(n + 11) % pool.length]];
}

function gesture(yours: SkillId, theirs: SkillId): number {
  if (yours === theirs) return 0;
  if ((yours === "coletazo" && theirs === "escama") || (yours === "escama" && theirs === "mensajero") || (yours === "mensajero" && theirs === "coletazo")) return 1;
  return -1;
}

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
  loot: number;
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
  const moves = foeMoves(foe.name, foe.type);
  return { name: foe.name, id, photo, type: foe.type, power: foe.power, boss: Boolean(foe.boss), level, moves, coins: coinsFor(foe.name) };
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
  const yours = movesFor(you.type);
  const skill = yours.find((item) => item.id === input.strategy) ?? yours[0];
  const foeNames = foeMoves(input.foeName, input.foeType);
  const foeSkill = { id: (["coletazo", "escama", "mensajero"] as SkillId[])[Math.floor(roll(input.amountCents * 3 + input.wins * 11 + 7) * 3) % 3], name: "" };
  foeSkill.name = foeNames[["coletazo", "escama", "mensajero"].indexOf(foeSkill.id)];
  const hand = gesture(skill.id, foeSkill.id);
  const youPower = 14 + level * 3 + edge * 8 + hand * 14;
  const them = input.foePower + (input.boss ? 10 : 0);
  const margin = youPower - them;
  const chance = margin >= 18 ? 0.78 : margin >= 8 ? 0.68 : margin >= 0 ? 0.58 : margin >= -10 ? 0.4 : margin >= -18 ? 0.28 : 0.18;
  const luck = roll(input.amountCents + input.wins * 17 + input.foePower + 1);
  const win = luck < chance;
  const kodiMax = 40 + level * 4;
  const foeMax = 36 + Math.round(input.foePower * 0.7);
  const kodiHp = win ? Math.max(8, Math.round(kodiMax * (0.35 + roll(input.amountCents + 3) * 0.4))) : 0;
  const foeHp = win ? 0 : Math.max(6, Math.round(foeMax * 0.3));
  const loot = win ? coinsFor(input.foeName) : 0;
  const tip = TIPS[(input.wins + level + (win ? 0 : 2)) % TIPS.length];
  const reason = hand > 0 ? `${skill.name} le gana a ${foeSkill.name}.` : hand < 0 ? `${foeSkill.name} le gana a ${skill.name}.` : `Empate: ${skill.name} y ${foeSkill.name} se anulan.`;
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
    loot,
    log: [line, result],
    steps: [
      { line: `${input.petName} usa ${skill.name}.`, kodiHp: kodiMax, foeHp: foeMax },
      { line, kodiHp, foeHp },
    ],
  };
}
