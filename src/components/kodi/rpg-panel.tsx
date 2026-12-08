import { stageFor } from "@/lib/kodi/logic";
import { petById, typeLabel } from "@/lib/kodi/pets";
import { movesFor, nextEncounter, xpLevel, titleFor, type BattleReport, type SkillId } from "@/lib/kodi/rpg";
import { useKodi } from "@/lib/kodi/store";

const skillBtn = "flex h-full w-full flex-col items-start rounded-2xl border border-line px-4 py-3 text-left";

export function RpgPanel() {
  const xp = useKodi((s) => s.xp);
  const wins = useKodi((s) => s.wins);
  const losses = useKodi((s) => s.losses);
  const strategy = useKodi((s) => s.strategy);
  const species = useKodi((s) => s.species);
  const pet = petById(species);
  const skills = movesFor(pet.type);
  const [first, second, third] = skills;
  const foe = nextEncounter(xp, wins + losses);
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
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <div>
          <h2 className="font-display text-2xl">Batalla</h2>
          <p className="text-sm text-muted">Cuando cae un pago, {pet.name} combate solo. Tú nada más eliges el ataque. Si gana, te deja un consejo para cuidar el dinero.</p>
          <div className="mt-3 grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold">{titleFor(wins, pet.id)}</span>
              <span className="text-muted">Nivel {xpLevel(xp)} · {stage.name}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-bg">
              <div className="h-full bg-gold transition-[width] duration-500" style={{ width: `${Math.round(stage.progress * 100)}%` }} />
            </div>
            <p className="text-sm text-muted">{record}{stage.next ? ` La barra va hacia ${stage.next}.` : " Ya está en la última etapa."}</p>
          </div>
        </div>
        <div className="flex w-full items-center gap-3 rounded-2xl border border-line bg-bg p-3">
          <img src={foe.photo} alt="" width={56} height={56} decoding="async" className="size-[3.5rem] rounded-xl object-cover" />
          <div>
            <p className="font-semibold">{foe.name} · {typeLabel(foe.type)}</p>
            <p className="text-sm text-muted">{foe.boss ? `Jefe · fuerza ${foe.power}` : `Fuerza ${foe.power}`}</p>
          </div>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="font-semibold">Ataques · {pet.name}</h3>
        <p className="text-sm text-muted">Escoge uno. El rival saca el suyo al azar. {first.name} vence a {second.name}, {second.name} a {third.name} y {third.name} a {first.name}.</p>
        <div className="grid grid-cols-3 gap-2">
        {skills.map((skill) => (
            <button
              key={skill.id}
              type="button"
              role="radio"
              aria-checked={strategy === skill.id}
              className={skillBtn + (strategy === skill.id ? " border-gold" : "")}
              onClick={() => useKodi.getState().setStrategy(skill.id as SkillId)}
            >
              <span className="block text-left font-semibold">{skill.name}{strategy === skill.id ? " · en uso" : ""}</span>
              <span className="text-sm text-muted">{skill.blurb}</span>
            </button>
        ))}
        </div>
      </div>
    </div>
  );
}

export function BattlePlay({ battle, paid, onClose }: { battle: BattleReport; paid: { title: string; amount: string; detail: string } | null; onClose: () => void }) {
  const won = battle.over === "win";
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 items-center gap-3">
        <img src={won ? battle.petPhoto : battle.foePhoto} alt="" width={160} height={160} decoding="async" className="aspect-square w-full max-w-[10rem] rounded-2xl object-cover" />
        <div>
          <p className="text-xs font-semibold tracking-widest text-gold">{won ? "GANÓ" : "GANÓ EL RIVAL"}</p>
          <h3 className="font-display text-2xl">{won ? battle.petName : battle.foeName}</h3>
          <p className="text-sm text-muted">Perdió {won ? battle.foeName : battle.petName}</p>
          <p className="mt-2 text-sm">Estrategia: {battle.action}</p>
          {paid && (
            <p className="mt-2 text-sm">
              <span className="font-semibold">{paid.amount}</span> · {paid.detail}
            </p>
          )}
        </div>
      </div>
      {battle.tip && <p className="rounded-2xl bg-bg px-3 py-2 text-sm">Consejo. {battle.tip}</p>}
      <button type="button" className="inline-flex min-h-11 items-center justify-center rounded-full bg-gold px-4 font-semibold text-ink" onClick={onClose}>
        Ya vi
      </button>
    </div>
  );
}
