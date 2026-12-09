export type SpeciesId = "kodi" | "xiuhte" | "cacao";
export type TypeId = "water" | "fire" | "plant";

export type Pet = {
  id: SpeciesId;
  name: string;
  type: TypeId;
  species: string;
  blurb: string;
  photo: string;
  palette: Record<string, string>;
};

const cream = {
  "--color-fg": "#f4efe4",
  "--color-muted": "#c9d4cc",
  "--color-gold": "#e7b34a",
  "--color-ink": "#2a2108",
};

export const PETS: Pet[] = [
  {
    id: "kodi",
    name: "Korilotl",
    type: "water",
    species: "Ajolote del agua",
    blurb: "Ajolote del agua. Recibe cada peso con serenidad y lleva tus cuentas con total claridad; si algo no cuadra, te lo avisa al momento.",
    photo: "/assets/mascots/korilotl.webp",
    palette: { ...cream, "--color-bg": "#12343f", "--color-surface": "#1a4554", "--color-surface-2": "#215264", "--color-line": "#3d6d7c" },
  },
  {
    id: "xiuhte",
    name: "Elxidotl",
    type: "fire",
    species: "Ajolote del fuego",
    blurb: "Ajolote del fuego. Se enciende cada vez que cae un pago y no deja escapar ni un solo peso. La energía del maíz y la lumbre van con él.",
    photo: "/assets/mascots/elxidotl.webp",
    palette: { ...cream, "--color-bg": "#360903", "--color-surface": "#4a1a12", "--color-surface-2": "#5c2618", "--color-line": "#7a3a28" },
  },
  {
    id: "cacao",
    name: "Cacaolotl",
    type: "plant",
    species: "Ajolote de las plantas",
    blurb: "Ajolote de las plantas. Preciso y metódico: valida cada movimiento hasta que el comprobante cuadra a la perfección. La fuerza del cacao va con él.",
    photo: "/assets/mascots/cacaolotl.webp",
    palette: { ...cream, "--color-bg": "#0d3b2e", "--color-surface": "#145444", "--color-surface-2": "#1c6854", "--color-line": "#3d9478" },
  },
];

export function petById(id: SpeciesId): Pet {
  return PETS.find((pet) => pet.id === id) ?? PETS[0];
}

export function typeLabel(type: TypeId): string {
  if (type === "water") return "Agua";
  if (type === "fire") return "Fuego";
  return "Planta";
}

export function beats(a: TypeId, b: TypeId): number {
  if (a === b) return 0;
  if ((a === "water" && b === "fire") || (a === "fire" && b === "plant") || (a === "plant" && b === "water")) return 1;
  return -1;
}
