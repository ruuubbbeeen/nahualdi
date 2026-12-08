import { stageFor } from "@/lib/kodi/logic";
import { petById, typeLabel } from "@/lib/kodi/pets";
import { SKILLS, nextEncounter, xpLevel, titleFor, type BattleReport, type SkillId } from "@/lib/kodi/rpg";
import { useKodi } from "@/lib/kodi/store";

const skillBtn = "flex h-full w-full flex-col items-start rounded-2xl border border-line px-4 py-3 text-left";

export function RpgPanel() {
  const xp = useKodi((s) => s.xp);
  const wins = useKodi((s) => s.wins);
  const losses = useKodi((s) => s.losses);
  const strategy = useKodi((s) => s.strategy);
  const species = useKodi((s) => s.species);
  const pet = petById(species);
  const foe = nextEncounter(xp, wins + losses);
  return (
    <div className="grid gap-4">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <div>
          <h2 className="font-display text-2xl">Batalla</h2>
          <p className="text-sm text-muted">Tu mascota combate sola cuando cae un pago, desde el primero. Elige solo la estrategia. Si gana, te deja un consejo para cuidar el dinero.</p>
          <p className="mt-3 text-sm">
            <span className="text-muted">Título · </span>
            {titleFor(wins, pet.id)}
            <span className="text-muted"> · {wins} {wins === 1 ? "victoria" : "victorias"}, {losses} {losses === 1 ? "retiro" : "retiros"} · nivel {xpLevel(xp)} · {stageFor(xp).name}</span>
          </p>
        </div>
        <div className="flex w-full items-center gap-3 rounded-2xl border border-line bg-bg p-3">
          <img src={foe.photo} alt="" width={56} height={56} decoding="async" className="size-[3.5rem] rounded-xl object-cover" />
          <div>
            <p className="font-semibold">{foe.name} · {typeLabel(foe.type)}</p>
            <p className="text-sm text-muted">{foe.boss ? `Jefe · potencia ${foe.power}` : `Potencia ${foe.power} de 96`}</p>
          </div>
        </div>
      </div>
      <div className="grid gap-2">
        <h3 className="font-semibold">Tus habilidades · {pet.name}</h3>
        <div className="grid gap-2 sm:grid-cols-2">
        {SKILLS.map((skill) => {
          const open = xp >= skill.minXp;
          return (
            <button
              key={skill.id}
              type="button"
              role="radio"
              aria-checked={strategy === skill.id}
              disabled={!open}
              className={skillBtn + (strategy === skill.id ? " border-gold" : "")}
              onClick={() => useKodi.getState().setStrategy(skill.id as SkillId)}
            >
              <span className="text-left">
                <span className="block font-semibold">{skill.name}{strategy === skill.id ? " · en uso" : ""}{open ? "" : ` · desde ${stageFor(skill.minXp).name}`}</span>
                <span className="text-sm text-muted">{skill.blurb}</span>
              </span>
            </button>
          );
        })}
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
