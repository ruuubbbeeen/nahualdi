import { stageFor } from "@/lib/kodi/logic";
import { petById, typeLabel } from "@/lib/kodi/pets";
import { movesFor, nextEncounter, xpLevel, titleFor, type BattleReport, type SkillId } from "@/lib/kodi/rpg";
import { useKodi } from "@/lib/kodi/store";

const skillBtn = "flex h-full w-full flex-col items-start rounded-2xl border border-line px-4 py-3 text-left";

function glowClass(src: string): string {
  if (src.includes("elxidotl") || src.includes("brasa")) return "is-fire";
  if (src.includes("cacaolotl") || src.includes("hoja")) return "is-plant";
  return "is-water";
}

export function RpgPanel() {
  const xp = useKodi((s) => s.xp);
  const wins = useKodi((s) => s.wins);
  const losses = useKodi((s) => s.losses);
  const coins = useKodi((s) => s.coins);
  const strategy = useKodi((s) => s.strategy);
  const species = useKodi((s) => s.species);
  const pet = petById(species);
  const skills = movesFor(pet.type);
  const [first, second, third] = skills;
  const foe = nextEncounter(xp, wins + losses);
  const [foeA, foeB, foeC] = foe.moves;
  const stage = stageFor(xp);
  const record = wins + losses === 0
    ? "Todavía no combate. El primer pago lo saca."
    : wins > 0 && losses === 0
      ? wins === 1 ? "Ganó su primer combate." : `Lleva ${wins} victorias sin caer.`
      : wins === losses
        ? `Van parejos, ${wins} y ${losses}.`
        : wins > losses
          ? `Va arriba, ${wins} a ${losses}.`
          : `Va abajo, ${wins} a ${losses}. El siguiente puede cambiarlo.`;
  return (
    <div className="grid gap-4">
      <div className="grid items-stretch gap-4 sm:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex h-full flex-col">
          <h2 className="font-display text-2xl">Batalla</h2>
          <p className="mt-1 text-justify text-sm text-muted">Esto no mueve tu dinero. El pago ya entró: el combate es la forma en que {pet.name} lo celebra contigo.</p>
          <div className="mt-3 grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold">{titleFor(wins, pet.id)}</span>
              <span className="text-muted">Nivel {xpLevel(xp)} · {stage.name} · {coins} {coins === 1 ? "moneda" : "monedas"}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-bg">
              <div className="h-full bg-gold transition-[width] duration-500" style={{ width: `${Math.round(stage.progress * 100)}%` }} />
            </div>
            <p className="text-sm text-muted">{record}{stage.next ? ` La barra va hacia ${stage.next}.` : " Ya está en la última etapa."}</p>
          </div>
          <div className="mt-4 grid flex-1 content-between gap-2 text-justify text-sm text-muted">
            <p><span className="font-semibold text-fg">1. Elige el ataque. </span>Son tres y uno le gana a otro, como piedra, papel o tijera. Abajo ves a cuál ataque del rival le gana el tuyo.</p>
            <p><span className="font-semibold text-fg">2. Cobra con calma. </span>Cuando el dinero cae, {pet.name} combate solo. No tienes que apretar nada más.</p>
            <p><span className="font-semibold text-fg">3. Mira el resultado. </span>Si gana, el rival suelta 1, 2 o 3 monedas y te deja un consejo para cuidar lo que cobraste. Si pierde, el pago sigue siendo tuyo.</p>
            <p><span className="font-semibold text-fg">4. Crece contigo. </span>Cada pago llena la barra. {pet.name} va dejando el huevo y se hace más grande. Las monedas, más adelante, sirven para boletos de rifa.</p>
          </div>
        </div>
        <div className="flex h-full flex-col items-center gap-3 rounded-2xl border border-line bg-bg p-3 text-center">
          <div className={"pet-gif pet-gif-lg aspect-square is-" + pet.type + " is-on"}>
            <img src={pet.photo} alt="" width={208} height={208} loading="lazy" decoding="async" className="aspect-square h-full w-full rounded-2xl object-contain" />
          </div>
          <p className="text-sm font-semibold">{pet.name}</p>
          <img src={foe.photo} alt="" width={112} height={112} loading="lazy" decoding="async" className="aspect-square w-28 rounded-2xl object-contain" />
          <div>
            <p className="font-semibold">{foe.name} · {typeLabel(foe.type)}{foe.boss ? " · Jefe" : ""}</p>
            <p className="mt-1 text-sm text-gold">Si ganas obtienes {foe.coins} {foe.coins === 1 ? "moneda" : "monedas"}</p>
          </div>
          <div className="grid w-full flex-1 grid-rows-3 gap-2">
            {[foeA, foeB, foeC].map((name) => (
              <p key={name} className="flex items-center justify-center rounded-xl bg-surface px-3 text-sm">{name}</p>
            ))}
          </div>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="font-semibold">Tu ataque · {pet.name}</h3>
        <div className="flex items-end justify-between gap-3">
          <p className="text-justify text-sm text-muted">{first.name} vence a {foeB}, {second.name} a {foeC} y {third.name} a {foeA}.</p>
          <p className="shrink-0 text-sm font-semibold text-gold">Tienes {coins} {coins === 1 ? "moneda" : "monedas"}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
        {skills.map((skill) => {
          const beats = skill.id === "coletazo" ? foeB : skill.id === "escama" ? foeC : foeA;
          return (
            <button
              key={skill.id}
              type="button"
              role="radio"
              aria-checked={strategy === skill.id}
              className={skillBtn + (strategy === skill.id ? " border-gold" : "")}
              onClick={() => useKodi.getState().setStrategy(skill.id as SkillId)}
            >
              <span className="block text-left font-semibold">{skill.name}{strategy === skill.id ? " · en uso" : ""}</span>
              <span className="text-sm text-muted">Vence a {beats}.</span>
            </button>
          );
        })}
        </div>
        <div className="rounded-2xl border border-line bg-bg px-3 py-3 text-sm">
          <p className="font-semibold">Rifas</p>
          <p className="mt-1 text-justify text-muted">Estas monedas son para después. Próximamente las cambias por boletos de rifa. El premio es para quien cobra con la app y deja crecer a su mascota.</p>
        </div>
      </div>
    </div>
  );
}

export function BattlePlay({ battle, paid, onClose, hideClose }: { battle: BattleReport; paid: { title: string; amount: string; detail: string } | null; onClose: () => void; hideClose?: boolean }) {
  const won = battle.over === "win";
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 items-center gap-3">
        <div className={"pet-gif pet-gif-lg aspect-square is-on " + glowClass(won ? battle.petPhoto : battle.foePhoto)}>
          <img src={won ? battle.petPhoto : battle.foePhoto} alt="" width={160} height={160} loading="lazy" decoding="async" className="aspect-square h-full w-full rounded-2xl object-contain" />
        </div>
        <div>
          <p className="text-xs font-semibold tracking-widest text-gold">{won ? "GANÓ" : "GANÓ EL RIVAL"}</p>
          <h3 className="font-display text-2xl">{won ? battle.petName : battle.foeName}</h3>
          <p className="text-sm text-muted">Perdió {won ? battle.foeName : battle.petName}</p>
          <p className="mt-2 text-sm">Estrategia: {battle.action}</p>
          {battle.loot > 0 && <p className="mt-2 text-sm text-gold">+{battle.loot} {battle.loot === 1 ? "moneda" : "monedas"}</p>}
          {paid && (
            <p className="mt-2 text-sm">
              <span className="block font-semibold">{paid.title}</span>
              <span className="font-semibold">{paid.amount}</span> · {paid.detail}
            </p>
          )}
        </div>
      </div>
      {battle.tip && <p className="rounded-2xl bg-bg px-3 py-2 text-justify text-sm">Consejo financiero: {battle.tip}</p>}
      {!hideClose && (
        <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-full bg-gold px-4 font-semibold text-ink" onClick={onClose}>
          Entendido
        </button>
      )}
    </div>
  );
}
