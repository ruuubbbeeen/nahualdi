import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, MessageCircle, QrCode, Send, Swords, Users } from "lucide-react";
import { BattlePlay, RpgPanel } from "@/components/kodi/rpg-panel";
import { FAQ_GROUPS } from "@/lib/kodi/faq";
import { chargeNote, fieldPhone, fieldText, inviteSettled, levelPace, makeRef, money, paymentsLeftLabel, pesosToCents, sourceLabel, stageFor, ticketNote, totals, vaquitaNote, waLink, whenLabel, type Direction, type Source } from "@/lib/kodi/logic";
import { PETS, petById, type SpeciesId } from "@/lib/kodi/pets";
import { clearPeyKey, createCodiQr, peekDemoCharge, peySession, publishQr, savePeyKey, syncCodiCharge, sendCodiPush, vaquitaPaid } from "@/lib/kodi/server";
import { type BattleReport } from "@/lib/kodi/rpg";
import { readPendingCharges, readSessionDemo, useKodi, writePendingCharges, writeSessionDemo, type PendingCharge, type ReceiveInput } from "@/lib/kodi/store";

type Tab = "cobrar" | "enviar" | "vaquita" | "reto" | "dudas";

const TOUR: { tab: Tab; title: string; body: string; show: "form" | "qr" | "battle" | "receipt" | "look" }[] = [
  { tab: "cobrar", show: "form", title: "Así cobras", body: "Toca este botón para generar el código QR. Haremos una simulación de $1.00: nadie realiza un pago real ni se mueve dinero de tu cuenta." },
  { tab: "cobrar", show: "qr", title: "Tu QR para cobrar", body: "Esta es la pantalla que verá tu cliente al pagar. Ahora mismo es una simulación de muestra; al conectar tu llave de Pey, se verá exactamente igual y el dinero caerá directo en tu cuenta bancaria." },
  { tab: "cobrar", show: "battle", title: "Tu mascota recibe el pago y combate", body: "En cuanto entra el dinero, tu ajolote enfrenta a un rival para celebrar la venta. Si gana, te deja monedas para comprar skins futuras y un consejo para cuidar mejor tus ingresos." },
  { tab: "cobrar", show: "receipt", title: "Tu comprobante", body: "Cada cobro queda guardado en esta tarjeta con el nombre de quien pagó y su número de referencia. Desde aquí puedes imprimir el ticket o compartirlo por WhatsApp al instante." },
  { tab: "enviar", show: "look", title: "Envía un cobro", body: "Ingresa el monto, el concepto y su número de celular. Le llegará un aviso directo para pagar y aquí mismo podrás confirmar cuando ya haya pagado." },
  { tab: "vaquita", show: "look", title: "La vaquita", body: "Ideal para dividir un gasto entre amigos. Define la meta total y cuánto aporta cada persona; cubre tu parte con el QR y envía su enlace de pago a los demás." },
  { tab: "reto", show: "look", title: "La batalla", body: "Al recibir un cobro, elige uno de tus tres movimientos elementales que funcionan como piedra, papel o tijera. Si ganas el combate, obtienes monedas para comprar skins futuras de tu mascota." },
  { tab: "dudas", show: "look", title: "¿Te quedó una duda?", body: "Las respuestas están aquí. El cobro de prueba se borra al terminar. Ya puedes usarla." },
];
type DataMode = "off" | "slow" | "save" | "full";

const field = "mt-1 w-full rounded-xl border border-line bg-bg px-3 py-3 text-base";
const moneyField = "w-full rounded-xl border border-line bg-bg py-3 pr-3 pl-7 text-base";
const primary = "inline-flex min-h-11 items-center justify-center rounded-full bg-gold px-4 font-semibold text-ink disabled:opacity-50";
const ghost = "inline-flex min-h-11 items-center justify-center rounded-full border border-line bg-surface px-4 disabled:opacity-50";

function readDataMode(): DataMode {
  if (typeof navigator === "undefined" || navigator.onLine === false) return "off";
  const info = (navigator as Navigator & { connection?: { effectiveType?: string; type?: string; saveData?: boolean; rtt?: number } }).connection;
  if (!info) return "full";
  if (info.effectiveType === "slow-2g" || info.effectiveType === "2g" || info.effectiveType === "3g" || (info.rtt ?? 0) >= 800) return "slow";
  if (info.type === "cellular" || info.saveData) return "save";
  return "full";
}

function pollWait(mode: DataMode, attempt: number): number {
  if (attempt < 1) return mode === "slow" ? 16_000 : mode === "save" ? 10_000 : 4_000;
  return Math.min(mode === "full" ? 12_000 : 24_000, (mode === "full" ? 4_000 : 8_000) * attempt);
}

function ambientClass(id: SpeciesId): string {
  if (id === "xiuhte") return "bg-elxidotl";
  if (id === "cacao") return "bg-cacaolotl";
  return "bg-korilotl";
}

const Ambient = memo(function Ambient({ id }: { id: SpeciesId }) {
  return (
    <div className={"ambient " + ambientClass(id)} aria-hidden="true">
      <span className="edge-left" />
      <span className="edge-right" />
      <span className="edge-particles" />
    </div>
  );
});

const PetChoices = memo(function PetChoices({ draftId, onPick }: { draftId: SpeciesId; onPick: (id: SpeciesId) => void }) {
  return (
    <ul className="grid gap-1.5">
      {PETS.map((option) => {
        const picked = draftId === option.id;
        return (
          <li key={option.id}>
            <button type="button" className={"grid w-full grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-3 rounded-2xl border px-2 py-2 text-left transition duration-300 " + (picked ? "border-gold" : "border-line")} onClick={() => onPick(option.id)}>
              <span className={"pet-gif aspect-square is-" + option.type + (picked ? " is-on" : "")}>
                <img src={option.photo} alt="" width={160} height={160} loading={picked ? "eager" : "lazy"} decoding="async" fetchPriority={picked ? "high" : "low"} className="aspect-square h-full w-full rounded-2xl object-cover" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{option.name}</span>
                <span className="line-clamp-2 text-justify text-xs leading-4 text-muted">{option.blurb}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
});

export function KodiApp() {
  const petName = useKodi((s) => s.petName);
  const species = useKodi((s) => s.species);
  const created = useKodi((s) => s.created);
  const xp = useKodi((s) => s.xp);
  const movements = useKodi((s) => s.movements);
  const archive = useKodi((s) => s.archive);
  const envios = useKodi((s) => s.envios);
  const vaquitas = useKodi((s) => s.vaquitas);
  const lastLine = useKodi((s) => s.lastLine);
  const lastBattle = useKodi((s) => s.lastBattle);
  const tourSeen = useKodi((s) => s.tourSeen);
  const [tab, setTab] = useState<Tab>("cobrar");
  const [doubt, setDoubt] = useState<string | null>(null);
  const [faqGroup, setFaqGroup] = useState(0);
  const [busy, setBusy] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dataMode, setDataMode] = useState<DataMode>("full");
  const [onlinePulse, setOnlinePulse] = useState(0);
  const [booted, setBooted] = useState(false);
  const [draftId, setDraftId] = useState<SpeciesId>("kodi");
  const [apiDraft, setApiDraft] = useState("");
  const [asDemo, setAsDemo] = useState(false);
  const [sessionLive, setSessionLive] = useState(false);
  const [amountIn, setAmountIn] = useState("");
  const [conceptIn, setConceptIn] = useState("");
  const [whoIn, setWhoIn] = useState("");
  const [amountOut, setAmountOut] = useState("");
  const [conceptOut, setConceptOut] = useState("");
  const [whoOut, setWhoOut] = useState("");
  const [phoneOut, setPhoneOut] = useState("");
  const [openQr, setOpenQr] = useState<{ id: string; qrDataUrl: string; amountCents: number; concept: string; counterparty: string; numRef: string; vaquitaId: string | null; mode: "demo" | "live" } | null>(null);
  const [sent, setSent] = useState<{ id: string; qrDataUrl: string; amountCents: number; concept: string; who: string; numRef: string; phone: string; mode: "demo" | "live" } | null>(null);
  const [envioQr, setEnvioQr] = useState<Record<string, { id: string; qrDataUrl: string; mode: "demo" | "live" }>>({});
  const [openEnvioQr, setOpenEnvioQr] = useState<string | null>(null);
  const [watch, setWatch] = useState<PendingCharge | null>(null);
  const [pendingCards, setPendingCards] = useState<PendingCharge[]>([]);
  const [shownQr, setShownQr] = useState<string | null>(null);
  const [payState, setPayState] = useState<"wait" | "pending" | "paid" | "expired">("wait");
  const [payTries, setPayTries] = useState(0);
  const [battle, setBattle] = useState<BattleReport | null>(null);
  const [receipt, setReceipt] = useState<{ direction: Direction; amountCents: number; concept: string; counterparty: string; source: Source; numRef: string } | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [printerHelp, setPrinterHelp] = useState(false);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [guestPay, setGuestPay] = useState<{ qrDataUrl: string; amountCents: number; concept: string; who: string } | null>(null);
  const [waPhone, setWaPhone] = useState("");
  const [vaquitaTitle, setVaquitaTitle] = useState("");
  const [vaquitaGoal, setVaquitaGoal] = useState("");
  const [vaquitaShare, setVaquitaShare] = useState("");
  const [inviteDraft, setInviteDraft] = useState<Record<string, { name: string; phone: string }>>({});
  const [calm, setCalm] = useState(false);
  const [grc, setGrc] = useState(false);
  const [ip, setIp] = useState(false);
  const [resetAsk, setResetAsk] = useState(false);
  const [wipeAsk, setWipeAsk] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moneyWarn, setMoneyWarn] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const practiceRef = useRef("");
  const [vaquitaFocus, setVaquitaFocus] = useState<string | null>(null);
  const vaquitaOpen = useRef(false);
  const heldBattle = useRef<BattleReport | null>(null);
  const liveQueue = useRef<PendingCharge[]>([]);
  const moneyTimer = useRef<number | null>(null);
  const busyRef = useRef(false);
  function typeMoney(raw: string, set: (value: string) => void) {
    if (moneyTimer.current) window.clearTimeout(moneyTimer.current);
    set(raw);
    if (!/^0\d+$/.test(raw.trim()) && !/^[.,]\d{1,2}$/.test(raw.trim())) return;
    moneyTimer.current = window.setTimeout(() => {
      const cents = pesosToCents(raw);
      if (cents != null) set((cents / 100).toFixed(2));
    }, 350);
  }
  const openQrRef = useRef(openQr);
  const openEnvioQrRef = useRef(openEnvioQr);
  openQrRef.current = openQr;
  openEnvioQrRef.current = openEnvioQr;
  vaquitaOpen.current = vaquitaFocus != null;

  function hidePaidQr(item: { qrId: string; numRef: string }) {
    const shown = openQrRef.current;
    if (shown && (shown.numRef === item.numRef || shown.id === item.qrId)) setOpenQr(null);
    if (openEnvioQrRef.current === item.numRef) setOpenEnvioQr(null);
    setEnvioQr((prev) => {
      if (!prev[item.numRef]) return prev;
      const next = { ...prev };
      delete next[item.numRef];
      return next;
    });
    setSent((prev) => (prev?.numRef === item.numRef ? null : prev));
  }

  function publishQueue(list: PendingCharge[]) {
    liveQueue.current = list;
    writePendingCharges(list);
    setPendingCards(list.slice());
  }

  function armWatch(next: Omit<PendingCharge, "until">) {
    const row: PendingCharge = { ...next, until: Date.now() + 15 * 60 * 1000 };
    publishQueue([row, ...liveQueue.current.filter((item) => item.numRef !== next.numRef)].slice(0, 8));
    setLinkNote(null);
    setWatch(row);
  }

  function dropWatch(numRef: string) {
    const list = liveQueue.current.filter((row) => row.numRef !== numRef);
    publishQueue(list);
    setWatch(list[0] ?? null);
    setShownQr((current) => (current === numRef ? null : current));
  }
  const pet = petById(species);
  const preview = created && (sessionLive || asDemo) ? pet : petById(draftId);
  const stage = useMemo(() => stageFor(xp), [xp]);
  const sum = useMemo(() => totals(movements), [movements]);

  useEffect(() => {
    let cancel = false;
    const giveUp = window.setTimeout(() => {
      if (!cancel) setBooted(true);
    }, 1500);
    void Promise.resolve(useKodi.persist.rehydrate()).finally(() => {
      if (cancel) return;
      if (readSessionDemo()) {
        setAsDemo(true);
        setAmountIn("85.00");
        setConceptIn("Tacos al pastor");
        setWhoIn("Cliente del puesto");
        setAmountOut("120.00");
        setConceptOut("Renta de la semana");
        setWhoOut("Diego");
        setPhoneOut("5512345678");
        setVaquitaTitle("Pastel de la oficina");
        setVaquitaGoal("600.00");
        setVaquitaShare("200.00");
      } else {
        setAmountIn("");
        setConceptIn("");
        setWhoIn("");
        setAmountOut("");
        setConceptOut("");
        setWhoOut("");
        setPhoneOut("");
        setVaquitaTitle("");
        setVaquitaGoal("");
        setVaquitaShare("");
      }
      setBooted(true);
      window.clearTimeout(giveUp);
      void peySession({ data: {} })
        .then((session) => {
          if (cancel || !session.live) return;
          setSessionLive(true);
          setAmountIn("");
          setConceptIn("");
          setWhoIn("");
          setAmountOut("");
          setConceptOut("");
          setWhoOut("");
          setPhoneOut("");
          setVaquitaTitle("");
          setVaquitaGoal("");
          setVaquitaShare("");
          const pending = readPendingCharges();
          if (pending.length > 0) {
            liveQueue.current = pending;
            setPendingCards(pending);
            setWatch(pending[0]);
          }
        })
        .catch(() => {});
    });
    return () => {
      cancel = true;
      window.clearTimeout(giveUp);
    };
  }, []);

  const showTour = booted && created && (sessionLive || asDemo) && tourSeen < 2;
  useEffect(() => {
    if (!showTour) return;
    setTab(TOUR[tourStep]?.tab ?? "cobrar");
  }, [showTour, tourStep]);
  useEffect(() => {
    if (!booted || showTour) return;
    useKodi.getState().dropPractice();
    setPickedId(null);
  }, [booted, showTour]);

  useEffect(() => {
    const sync = () => {
      const next = readDataMode();
      setDataMode((prev) => {
        if (prev === "off" && next !== "off") setOnlinePulse((n) => n + 1);
        return next;
      });
    };
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    const conn = (navigator as Navigator & { connection?: { addEventListener?: (t: string, fn: () => void) => void; removeEventListener?: (t: string, fn: () => void) => void } }).connection;
    conn?.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      conn?.removeEventListener?.("change", sync);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setCalm(mq.matches || document.hidden);
    sync();
    mq.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    for (const [key, value] of Object.entries(preview.palette)) root.style.setProperty(key, value);
    const edge = preview.id === "xiuhte" ? "#e7b34a" : preview.id === "cacao" ? "#34d399" : "#22d3ee";
    root.style.setProperty("--ambient", preview.palette["--color-bg"]);
    root.style.setProperty("--edge", edge);
    root.classList.remove("bg-korilotl", "bg-elxidotl", "bg-cacaolotl");
    root.classList.add(ambientClass(preview.id));
  }, [preview]);

  useEffect(() => {
    if (!booted) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("cobro") !== "1") return;
    const cents = pesosToCents(params.get("monto") || "");
    const exp = Number(params.get("exp"));
    const sig = params.get("sig") || "";
    if (cents == null || !sig) return;
    const concept = params.get("concepto") || "Cobro";
    const who = params.get("quien") || "Alguien";
    const ref = params.get("ref") || "";
    const vaquita = params.get("vaquita") || "";
    const caja = params.get("caja") || "";
    void peekDemoCharge({ data: { amountCents: cents, concept, who, ref, vaquita, exp, sig, caja } }).then(async (res) => {
      if (!res.ok) return setLinkNote("Ese enlace ya venció. Pide que te manden el código otra vez.");
      const qr = await createCodiQr({ data: { amountCents: cents, concept, numRef: ref || makeRef(), expiration: 900, forceDemo: true, nonce: crypto.randomUUID() } });
      if (!qr.ok) return setLinkNote("No pude mostrar el código. Pide que te lo manden otra vez.");
      setGuestPay({ qrDataUrl: qr.qrDataUrl, amountCents: cents, concept, who });
      setLinkNote("Este es el código para pagar tu parte. Solo por abrirlo no cuenta como pagado.");
    });
  }, [booted]);

  useEffect(() => {
    if (!booted || !created) return;
    let stop = false;
    const pull = () => {
      const open = useKodi.getState().vaquitas.some((v) => v.invites.some((invite) => !inviteSettled(invite, v.contributions)));
      if (!open || document.hidden) return;
      const ids = useKodi.getState().vaquitas.map((v) => v.id);
      void vaquitaPaid({ data: { ids } })
        .then((res) => {
          if (stop) return;
          for (const row of res.rows) {
            const id = `caja-${row.vaquitaId}-${row.numRef}`;
            const result = useKodi.getState().receive({
              id,
              amountCents: row.amountCents,
              concept: row.concept,
              counterparty: row.name,
              numRef: row.numRef,
              source: "aviso",
              qrId: null,
              vaquitaId: row.vaquitaId,
              direction: "in",
            });
            if (!result.added) continue;
            setPickedId(id);
            setReceipt({ direction: "in", amountCents: row.amountCents, concept: row.concept, counterparty: row.name, source: "aviso", numRef: row.numRef });
            if (result.battle) {
              if (vaquitaOpen.current) heldBattle.current = result.battle;
              else setBattle(result.battle);
            }
          }
        })
        .catch(() => {});
    };
    pull();
    const timer = window.setInterval(pull, 4000);
    const wake = () => {
      if (!document.hidden) pull();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      stop = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [booted, created, vaquitas.length]);

  useEffect(() => {
    if (!watch || !sessionLive) return;
    let stop = false;
    let attempt = 0;
    let timer = 0;
    const tick = () => {
      if (document.hidden) {
        timer = window.setTimeout(tick, 2000);
        return;
      }
      const now = Date.now();
      const pending = liveQueue.current.filter((item) => item.mode !== "demo" && !item.qrId.startsWith("demo_"));
      if (pending.length === 0) return;
      void Promise.all(
        pending.map((item) =>
          syncCodiCharge({ data: { qrId: item.qrId, numRef: item.numRef } })
            .then((res) => ({ item, res }))
            .catch(() => ({ item, res: null })),
        ),
      ).then((results) => {
        if (stop) return;
        let paidOne = false;
        let waiting = false;
        let failed = false;
        let expired = false;
        for (const { item, res } of results) {
          const late = item.until <= now;
          if (!res) {
            failed = true;
            continue;
          }
          if (res.events.length > 0) {
            let landed = false;
            for (const event of res.events) {
              if (!Number.isInteger(event.amountCents) || Math.abs(event.amountCents - item.amountCents) > 1) continue;
              if (!land({
                id: event.transactionId,
                amountCents: event.amountCents,
                concept: item.concept,
                counterparty: item.counterparty,
                numRef: event.numRef || item.numRef,
                source: "pey",
                qrId: item.qrId,
                vaquitaId: item.vaquitaId,
                direction: "in",
              })) continue;
              landed = true;
              hidePaidQr(item);
            }
            if (!landed) {
              if (late) {
                dropWatch(item.numRef);
                hidePaidQr(item);
                expired = true;
              } else waiting = true;
              continue;
            }
            paidOne = true;
            dropWatch(item.numRef);
            hidePaidQr(item);
            continue;
          }
          if (late && res.status === "pending") {
            dropWatch(item.numRef);
            hidePaidQr(item);
            expired = true;
            continue;
          }
          if (res.status === "pending" || late) waiting = true;
        }
        if (paidOne) setPayState("paid");
        else if (expired && liveQueue.current.length === 0) {
          setPayState("expired");
          setLinkNote("Este QR ya venció y Pey no marcó el pago. Si alguien ya pagó, revísalo en Pey antes de armar otro.");
        }
        else setPayState(waiting ? "pending" : "wait");
        if (failed) {
          attempt += 1;
          setPayTries(attempt);
          const note = navigator.onLine === false ? "No hay internet. El cobro sigue esperando." : "Se cortó la red. Lo seguimos revisando.";
          setError((prev) => (prev === note ? prev : note));
        } else if (waiting) {
          attempt = 0;
          setPayTries((prev) => (prev === 0 ? prev : 0));
        } else {
          attempt += 1;
          setPayTries((prev) => (prev === attempt ? prev : attempt));
        }
        if (liveQueue.current.length === 0) return;
        timer = window.setTimeout(tick, pollWait(readDataMode(), failed || !waiting ? attempt : 0));
      });
    };
    const wake = () => {
      if (!document.hidden && !stop) {
        window.clearTimeout(timer);
        tick();
      }
    };
    document.addEventListener("visibilitychange", wake);
    tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [watch, sessionLive, onlinePulse]);

  function land(input: ReceiveInput): boolean {
    const result = useKodi.getState().receive(input);
    if (input.direction === "in") {
      const kept = result.added || useKodi.getState().movements.some((row) => row.direction === "in" && row.numRef === input.numRef);
      if (kept) {
        dropWatch(input.numRef);
        if (openQrRef.current?.numRef === input.numRef) setOpenQr(null);
      }
    }
    if (!result.added) return false;
    setReceipt({ direction: input.direction, amountCents: input.amountCents, concept: input.concept, counterparty: input.counterparty, source: input.source, numRef: input.numRef });
    setPickedId(input.id);
    if (result.battle) {
      if (input.vaquitaId && vaquitaOpen.current) heldBattle.current = result.battle;
      else setBattle(result.battle);
    }
    return true;
  }

  function closeVaquita() {
    setVaquitaFocus(null);
    if (heldBattle.current) {
      setBattle(heldBattle.current);
      heldBattle.current = null;
    }
  }

  function readMoney(raw: string): number | null {
    const cents = pesosToCents(raw);
    if (cents == null) {
      setMoneyWarn(true);
      return null;
    }
    return cents;
  }

  function endTour() {
    useKodi.getState().dropPractice();
    practiceRef.current = "";
    setOpenQr(null);
    setBattle(null);
    setPickedId(null);
    if (sessionLive) {
      setAmountIn("");
      setConceptIn("");
      setWhoIn("");
      setAmountOut("");
      setConceptOut("");
      setWhoOut("");
      setPhoneOut("");
      setVaquitaTitle("");
      setVaquitaGoal("");
      setVaquitaShare("");
    } else {
      setAmountIn("85.00");
      setConceptIn("Tacos al pastor");
      setWhoIn("Cliente del puesto");
      setAmountOut("120.00");
      setConceptOut("Renta de la semana");
      setWhoOut("Diego");
      setPhoneOut("5512345678");
      setVaquitaTitle("Pastel de la oficina");
      setVaquitaGoal("600.00");
      setVaquitaShare("200.00");
    }
    setInviteDraft({});
    useKodi.getState().finishTour();
    setTab("cobrar");
    setTourStep(0);
  }

  function tourNext() {
    if (busyRef.current) return;
    const step = TOUR[tourStep];
    if (!step) return;
    if (step.show === "form") {
      setAmountIn("1.00");
      setConceptIn("Prueba del tutorial");
      setWhoIn("Cliente de prueba");
      setTourStep((n) => n + 1);
      void openCharge({ amountCents: 100, concept: "Prueba del tutorial", counterparty: "Cliente de prueba", vaquitaId: null, forceDemo: true });
      return;
    }
    if (step.show === "qr") {
      const qr = openQr;
      if (!qr) return;
      setOpenQr(null);
      practiceRef.current = qr.numRef;
      land({ id: crypto.randomUUID(), amountCents: qr.amountCents, concept: qr.concept, counterparty: qr.counterparty, numRef: qr.numRef, source: "demo", qrId: qr.id, vaquitaId: null, direction: "in" });
      setTourStep((n) => n + 1);
      return;
    }
    if (step.show === "battle") {
      setBattle(null);
      setTourStep((n) => n + 1);
      return;
    }
    if (tourStep >= TOUR.length - 1) {
      endTour();
      return;
    }
    setTourStep((n) => n + 1);
  }

  function withCents(raw: string): string {
    const cents = pesosToCents(raw);
    return cents == null ? raw : (cents / 100).toFixed(2);
  }

  async function openCharge(input: { amountCents: number; concept: string; counterparty: string; vaquitaId: string | null; forceDemo: boolean }) {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await createCodiQr({
        data: { amountCents: input.amountCents, concept: input.concept, numRef: makeRef(), expiration: 900, forceDemo: input.forceDemo, nonce: crypto.randomUUID() },
      });
      if (!res.ok) {
        setError(res.error);
        return null;
      }
      const next = { ...res, counterparty: input.counterparty, vaquitaId: input.vaquitaId };
      setOpenQr(next);
      armWatch({ qrId: res.id, numRef: res.numRef, amountCents: res.amountCents, concept: res.concept, counterparty: input.counterparty, vaquitaId: input.vaquitaId, qrDataUrl: res.qrDataUrl, mode: res.mode });
      useKodi.getState().say(res.mode === "live" ? "Este sí es un QR de CoDi. Cuando te paguen, te aviso." : "Este QR es de prueba. Si lo escanean, nadie está pagando.");
      return next;
    } catch {
      setError("Se cortó la red. Inténtalo otra vez.");
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function openWhatsApp(popup: Window | null, phone: string, warm: string, qrDataUrl: string, ref: string, concept: string, amount: string, who: string, demo: boolean) {
    let qrUrl = "";
    try {
      const saved = await publishQr({ data: { png: qrDataUrl } });
      if (saved.ok) qrUrl = `${window.location.origin}/qr/${saved.id}`;
    } catch {
      qrUrl = "";
    }
    const text = qrUrl ? chargeNote({ who, amount, concept, ref, demo, qrUrl }) : warm;
    const link = waLink(phone, text);
    try {
      if (popup && !popup.closed) {
        popup.location.href = link;
        return;
      }
    } catch {
      /* el aviso ya quedó; el navegador no dejó mover la ventana */
    }
    window.open(link, "_blank", "noopener,noreferrer");
  }

  async function sendTicket(row: { direction: Direction; amountCents: number; concept: string; counterparty: string; numRef: string; source: Source; at: number }) {
    const popup = window.open("", "nahualdi-wa");
    const png = drawTicket({
      direction: row.direction,
      amount: money(row.amountCents),
      concept: row.concept,
      who: row.counterparty,
      ref: row.numRef,
      when: whenLabel(row.at),
      how: sourceLabel(row.source),
    });
    const note = ticketNote({ who: row.counterparty, amount: money(row.amountCents), concept: row.concept, ref: row.numRef, demo: row.source === "demo" });
    try {
      const blob = await (await fetch(png)).blob();
      const file = new File([blob], "comprobante-nahualdini.png", { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: note, title: "Nahualdini" });
          popup?.close();
          return;
        } catch (err) {
          if ((err as Error).name === "AbortError") {
            popup?.close();
            return;
          }
        }
      }
    } catch {
      /* sigue el enlace */
    }
    let url = "";
    try {
      const saved = await publishQr({ data: { png } });
      if (saved.ok) url = `${window.location.origin}/qr/${saved.id}`;
    } catch {
      url = "";
    }
    const text = url ? `${note}\n\n${url}` : note;
    const link = waLink(waPhone, text);
    if (popup && !popup.closed) popup.location.href = link;
    else window.open(link, "nahualdi-wa");
  }

  function sendToPrinter() {
    const row = movements.find((m) => m.id === (pickedId ?? movements[0]?.id));
    if (!row) return;
    const html = receiptHtml({
      direction: row.direction,
      amount: money(row.amountCents),
      concept: row.concept,
      who: row.counterparty,
      ref: row.numRef,
      when: whenLabel(row.at),
      how: sourceLabel(row.source),
    });
    const page = window.open("", "nahualdi-print", "popup,width=420,height=720");
    if (page) {
      page.document.write(`<!DOCTYPE html><html><head><title>Ticket Nahualdini</title><style>${TICKET_CSS}</style></head><body>${html}</body></html>`);
      page.document.close();
      window.setTimeout(() => {
        try {
          page.focus();
          page.print();
        } catch {
          /* esta ventana no deja imprimir */
        }
      }, 80);
      return;
    }
    const ticket = document.getElementById("nahualdi-ticket");
    if (ticket) ticket.innerHTML = html;
    try { window.print(); } catch { /* la ventana de esta vista no deja imprimir */ }
  }

  const home = (!created || (!sessionLive && !asDemo));
  if (home) {
    return (
      <>
      <Ambient id={preview.id} />
      <main className="mx-auto grid max-w-lg gap-2 px-4 py-3">
        <h1 className="text-center font-display text-3xl">Bienvenido a <span className="text-gold">Nahualdini</span></h1>
        {linkNote && <p className="rounded-2xl bg-gold px-3 py-2 text-sm text-ink">{linkNote}</p>}
        {guestPay && (
          <div className="grid justify-items-center gap-2 rounded-2xl border border-line bg-surface p-3">
            <p className="text-sm">{guestPay.who} · {money(guestPay.amountCents)} · {guestPay.concept}</p>
            <img src={guestPay.qrDataUrl} alt="QR para pagar tu parte" width={256} height={256} decoding="async" className="qr-scan w-[14rem] rounded-xl bg-white p-2" />
          </div>
        )}
        <p className="text-justify text-sm leading-5 text-muted">Elige a tu ajolote elemental. Te acompañará de forma permanente y recibirá contigo cada pago que entre a tu caja.</p>
        <PetChoices draftId={draftId} onPick={setDraftId} />
        <label className="text-sm">
          Llave de acceso de Pey
          <input className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm" type="password" autoComplete="off" value={apiDraft} placeholder="Pega aquí tu API Key para activar cobros reales" onChange={(e) => setApiDraft(e.target.value)} />
        </label>
        <div className="grid gap-0.5 text-justify text-sm leading-5 text-muted">
          <p className="font-semibold text-fg">Cómo empezar</p>
          <p>1. Elige a tu ajolote. Será tu compañero permanente y celebrará cada venta contigo.</p>
          <p>2. Conecta tu llave de Pey. Pégala arriba y toca Entrar. La caja la validará al instante para activar tus cobros reales con CoDi y confirmar tus pagos automáticamente.</p>
          <p>3. Explora en modo Demo. Si aún no tienes tu llave, toca Demo para probar todas las funciones con calma y sin mover dinero real.</p>
          <p>4. Control total de tu sesión. Si decides volver al inicio, se limpiarán los datos de esta sesión y podrás elegir mascota o ingresar tu llave nuevamente.</p>
        </div>
        {error && <p className="text-sm text-gold">{error}</p>}
        <button
          type="button"
          className={primary}
          disabled={!booted || savingKey || apiDraft.trim().length < 12}
          onClick={() => {
            setError(null);
            setSavingKey(true);
            void savePeyKey({ data: { key: apiDraft.trim() } }).then((res) => {
              if (!res.ok) {
                setError(res.error);
                return;
              }
              writeSessionDemo(false);
              setAsDemo(false);
              setSessionLive(true);
              setAmountIn("");
              setConceptIn("");
              setWhoIn("");
              setAmountOut("");
              setConceptOut("");
              setWhoOut("");
              setPhoneOut("");
              setVaquitaTitle("");
              setVaquitaGoal("");
              setVaquitaShare("");
              setApiDraft("");
              const pending = readPendingCharges();
              if (pending.length > 0) {
                liveQueue.current = pending;
                setPendingCards(pending);
                setWatch(pending[0]);
              }
              useKodi.getState().createAccount(draftId);
            }).catch(() => setError("No se pudo guardar la llave. Revisa tu conexión.")).finally(() => setSavingKey(false));
          }}
        >
          {!booted ? "Un segundo…" : savingKey ? "Guardando la llave…" : "Entrar"}
        </button>
        <button
          type="button"
          className={ghost}
          disabled={!booted || savingKey}
          onClick={() => {
            writeSessionDemo(true);
            setAsDemo(true);
            setSessionLive(false);
            setAmountIn("85.00");
            setConceptIn("Tacos al pastor");
            setWhoIn("Cliente del puesto");
            setAmountOut("120.00");
            setConceptOut("Renta de la semana");
            setWhoOut("Diego");
            setPhoneOut("5512345678");
            setVaquitaTitle("Pastel de la oficina");
            setVaquitaGoal("600.00");
            setVaquitaShare("200.00");
            void clearPeyKey({ data: {} });
            useKodi.getState().createAccount(draftId);
          }}
        >
          Demo
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={primary + " w-full px-3 text-center text-xs leading-tight"} onClick={() => setGrc(true)}>Aviso de privacidad y controles de tu cuenta</button>
          <button type="button" className={primary + " w-full px-3 text-center text-xs leading-tight"} onClick={() => setIp(true)}>Propiedad intelectual y autoría</button>
        </div>
        <p className="text-center text-xs text-muted">Equipo dunfunk.</p>
        {grc && <GrcNotice onClose={() => setGrc(false)} />}
        {ip && <IpNotice onClose={() => setIp(false)} />}
      </main>
      </>
    );
  }

  const picked = movements.find((m) => m.id === (pickedId ?? movements[0]?.id)) ?? null;

  return (
    <>
    <Ambient id={preview.id} />
    <main className={"mx-auto grid max-w-6xl gap-4 px-4 py-4" + (showTour ? " pb-44" : "")}>
      {dataMode === "off" && <p className="rounded-2xl bg-gold px-3 py-2 text-sm text-ink">No hay internet. El cobro no se da por hecho hasta que vuelva la red.</p>}
      {dataMode === "slow" && <p className="rounded-2xl border border-gold px-3 py-2 text-sm">Datos móviles lentos. Revisamos el pago cada 16 segundos.</p>}
      {dataMode === "save" && <p className="rounded-2xl border border-gold px-3 py-2 text-sm">Datos móviles. Revisamos el pago cada 10 segundos para gastar menos.</p>}
      {linkNote && <p className="rounded-2xl bg-gold px-3 py-2 text-sm text-ink">{linkNote}</p>}
      {guestPay && (
        <div className="grid max-w-lg justify-items-center gap-2 rounded-2xl border border-line bg-surface p-3">
          <p className="text-sm">{guestPay.who} · {money(guestPay.amountCents)} · {guestPay.concept}</p>
          <img src={guestPay.qrDataUrl} alt="QR para pagar tu parte" width={256} height={256} decoding="async" className="qr-scan w-[14rem] rounded-xl bg-white p-2" />
        </div>
      )}
      <header className="grid max-w-full grid-cols-[minmax(0,1fr)_7.25rem] items-center gap-3 sm:grid-cols-[minmax(0,28rem)_13rem]">
        <div>
          <p className="text-xs font-semibold tracking-widest text-gold">NAHUALDINI</p>
          <h1 className="font-display text-3xl">{petName}</h1>
          <p className="text-sm text-muted">{pet.species} · {stage.name}</p>
          <p className="mt-2 rounded-2xl bg-surface px-3 py-2 text-sm">{lastLine}</p>
          <div className="mt-2 h-3 overflow-hidden rounded-full bg-surface">
            <div className="xp-bar h-full" style={{ width: `${Math.round(levelPace(xp).progress * 100)}%` }} />
          </div>
          <p className="mt-2 text-lg leading-snug text-fg">{paymentsLeftLabel(xp)}</p>
          <p className="mt-1 text-base text-muted">Entró {money(sum.inn)} · Salió {money(sum.out)}</p>
        </div>
        <div className={"pet-gif pet-gif-lg aspect-square justify-self-end is-" + pet.type + " is-on"}>
          <img src={pet.photo} alt="" width={320} height={320} loading="eager" decoding="async" fetchPriority="high" className="aspect-square h-full w-full rounded-2xl object-cover" />
        </div>
      </header>
      {watch && <p className="text-sm text-gold">{payState === "paid" ? "Ya cayó el pago." : payState === "expired" ? "Este QR ya venció. Si nadie pagó, arma otro." : payState === "pending" ? "Todavía no pagan. Seguimos revisando." : payTries > 0 ? `Sin respuesta. Reintento ${payTries}.` : "Revisando con CoDi…"}</p>}
      <div className="grid grid-cols-5 gap-1.5" role="tablist">
        {([
          ["cobrar", "Cobrar", QrCode],
          ["enviar", "Enviar", Send],
          ["vaquita", "Vaquita", Users],
          ["reto", "Batalla", Swords],
          ["dudas", "Dudas", MessageCircle],
        ] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={"min-h-11 rounded-full text-sm " + (tab === id ? "bg-gold text-ink" : "bg-surface") + (showTour && TOUR[tourStep]?.tab === id ? " ring-2 ring-offset-2 ring-offset-bg ring-gold" : "")} onClick={() => { if (!showTour) setTab(id); }}>
            <Icon size={16} className="mx-auto" />
            {label}
          </button>
        ))}
      </div>
      <section className={"grid gap-4" + (tab === "cobrar" || tab === "vaquita" ? " lg:grid-cols-2" : "")}>
        <div className="rounded-3xl border border-line bg-surface p-4">
          {tab === "cobrar" && (
            <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); const cents = readMoney(amountIn); const concept = fieldText(conceptIn); const who = fieldText(whoIn); if (cents == null) return; if (!concept) return setError("Escribe para qué es el cobro, aunque sea en dos palabras."); if (!who) return setError("Escribe quién paga."); setError(null); void openCharge({ amountCents: cents, concept, counterparty: who, vaquitaId: null, forceDemo: !sessionLive }); }}>
              <h2 className="font-display text-2xl">Cobrar</h2>
              <p className="text-justify text-sm text-muted">Ingresa el monto y el concepto del cobro, y muestra el código QR para que tu cliente pague desde su banco y en cuanto caiga el pago, tu mascota lo celebra entregándote el ticket y saliendo a combatir.</p>
              <label className="text-sm">Monto en pesos mexicanos<span className="relative mt-1 block"><span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">$</span><input className={moneyField} inputMode="decimal" maxLength={12} value={amountIn} onChange={(e) => typeMoney(e.target.value, setAmountIn)} onBlur={() => setAmountIn(withCents(amountIn))} /></span></label>
              <label className="text-sm">Por qué<input className={field} maxLength={40} value={conceptIn} onChange={(e) => setConceptIn(e.target.value)} /></label>
              <label className="text-sm">Quién paga<input className={field} maxLength={40} value={whoIn} onChange={(e) => setWhoIn(e.target.value)} /></label>
              {error && <p className="text-sm text-gold">{error}</p>}
              <button className={primary + (showTour && TOUR[tourStep]?.show === "form" ? " ring-2 ring-offset-2 ring-offset-surface ring-gold" : "")} disabled={busy || showTour} aria-busy={busy}>{busy ? "Armando el QR…" : sessionLive ? "Sacar QR de CoDi" : "Cobrar"}</button>
              {sessionLive && pendingCards.some((row) => !movements.some((m) => m.direction === "in" && m.numRef === row.numRef)) && (
                <ul className="grid gap-2 lg:hidden">
                  {pendingCards.filter((row) => !movements.some((m) => m.direction === "in" && m.numRef === row.numRef)).map((row) => (
                    <li key={row.numRef} className="rounded-2xl border border-gold bg-bg px-3 py-2 text-sm">
                      <p className="font-semibold text-gold">Cobro pendiente</p>
                      <p className="mt-1">{money(row.amountCents)} · {row.concept} · {row.counterparty}</p>
                      <p className="text-muted">Ref {row.numRef}</p>
                      <div className="mt-2 flex gap-2">
                        {row.qrDataUrl && <button type="button" className={ghost + " flex-1"} onClick={() => setShownQr((current) => (current === row.numRef ? null : row.numRef))}>{shownQr === row.numRef ? "Ocultar el QR" : "Mostrar el QR"}</button>}
                        <button type="button" className={ghost + " flex-1"} onClick={() => {
                          if (!useKodi.getState().cancelCharge(row.numRef)) return;
                          dropWatch(row.numRef);
                          if (openQrRef.current?.numRef === row.numRef) setOpenQr(null);
                        }}>Cancelar cobro</button>
                      </div>
                      {row.qrDataUrl && shownQr === row.numRef && <img src={row.qrDataUrl} alt="QR del cobro pendiente" width={256} height={256} decoding="async" className="qr-scan mx-auto mt-2 w-[14rem] rounded-xl bg-white p-2" />}
                    </li>
                  ))}
                </ul>
              )}
            </form>
          )}
          {tab === "enviar" && (
            <div className="grid gap-3">
            <form className="grid gap-3" onSubmit={(e) => {
              e.preventDefault();
              if (busyRef.current) return;
              const cents = readMoney(amountOut);
              const concept = fieldText(conceptOut);
              const who = fieldText(whoOut);
              const phone = fieldPhone(phoneOut) ?? "";
              if (cents == null) return;
              if (!concept) return setError("Escribe para qué es el cobro.");
              if (!who) return setError("Escribe a quién se lo mandas.");
              if (!phone) return setError("El celular necesita 10 dígitos, sin ceros de más.");
              const popup = window.open("", "nahualdi-wa");
              busyRef.current = true;
              setBusy(true);
              setError(null);
              void (async () => {
                try {
                  const numRef = makeRef();
                  const qr = await createCodiQr({ data: { amountCents: cents, concept: conceptOut, numRef, expiration: 900, forceDemo: !sessionLive, nonce: crypto.randomUUID() } });
                  if (!qr.ok) {
                    popup?.close();
                    return setError(qr.error);
                  }
                  setSent({ id: qr.id, qrDataUrl: qr.qrDataUrl, amountCents: cents, concept: conceptOut, who: whoOut, numRef, phone, mode: qr.mode });
                  setEnvioQr((prev) => ({ ...prev, [numRef]: { id: qr.id, qrDataUrl: qr.qrDataUrl, mode: qr.mode } }));
                  useKodi.getState().addEnvio({ who: whoOut, phone, amountCents: cents, concept: conceptOut, numRef });
                  if (qr.mode === "live") armWatch({ qrId: qr.id, numRef, amountCents: cents, concept: conceptOut, counterparty: whoOut, vaquitaId: null, qrDataUrl: qr.qrDataUrl, mode: "live" });
                  const push = await sendCodiPush({ data: { amountCents: cents, concept: conceptOut, numRef, phone, forceDemo: !sessionLive, nonce: crypto.randomUUID() } });
                  if (!push.ok) setError(push.error);
                  const warm = chargeNote({ who: whoOut, amount: money(cents), concept: conceptOut, ref: numRef, demo: qr.mode === "demo" });
                  try {
                    const blob = await (await fetch(qr.qrDataUrl)).blob();
                    const file = new File([blob], "cobro-nahualdini.png", { type: "image/png" });
                    let shared = false;
                    if (typeof navigator.canShare === "function") {
                      try {
                        shared = navigator.canShare({ files: [file] });
                      } catch {
                        shared = false;
                      }
                    }
                    if (shared) {
                      await navigator.share({ files: [file], text: warm, title: "Nahualdini" });
                      popup?.close();
                    } else {
                      await openWhatsApp(popup, phone, warm, qr.qrDataUrl, numRef, conceptOut, money(cents), whoOut, qr.mode === "demo");
                    }
                  } catch (err) {
                    if ((err as Error).name === "AbortError") popup?.close();
                    else await openWhatsApp(popup, phone, warm, qr.qrDataUrl, numRef, conceptOut, money(cents), whoOut, qr.mode === "demo");
                  }
                } catch {
                  popup?.close();
                  setError("No pude armar el aviso. Revisa tu internet e inténtalo otra vez.");
                } finally {
                  busyRef.current = false;
                  setBusy(false);
                }
              })();
            }}>
              <h2 className="font-display text-2xl">Enviar</h2>
              <p className="text-justify text-sm text-muted">Ingresa el monto, el nombre de quien te debe y su número de celular. Le llegará una notificación directa a su app bancaria (junto con un código QR por si prefiere escanearlo) sin tocar el dinero de tu cuenta, y aquí mismo podrás confirmar cuando ya haya pagado.</p>
              <label className="text-sm">Monto en pesos mexicanos<span className="relative mt-1 block"><span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">$</span><input className={moneyField} inputMode="decimal" maxLength={12} value={amountOut} onChange={(e) => typeMoney(e.target.value, setAmountOut)} onBlur={() => setAmountOut(withCents(amountOut))} /></span></label>
              <label className="text-sm">Por qué<input className={field} maxLength={40} value={conceptOut} onChange={(e) => setConceptOut(e.target.value)} /></label>
              <label className="text-sm">A quién<input className={field} maxLength={40} value={whoOut} onChange={(e) => setWhoOut(e.target.value)} /></label>
              <label className="text-sm">Su celular<input className={field} inputMode="tel" maxLength={16} value={phoneOut} onChange={(e) => setPhoneOut(e.target.value)} /></label>
              {error && <p className="text-sm text-gold">{error}</p>}
              <button className={primary} disabled={busy} aria-busy={busy}>{busy ? "Enviando…" : "Enviar aviso y QR"}</button>
            </form>
            {envios.map((row) => {
              const paid = movements.some((m) => m.direction === "in" && m.numRef === row.numRef);
              const shot = envioQr[row.numRef] ?? (sent?.numRef === row.numRef ? { id: sent.id, qrDataUrl: sent.qrDataUrl, mode: sent.mode } : undefined);
              return (
                <div key={row.id} className="flex items-start gap-2">
                  <div className="grid min-w-0 flex-1 gap-2 rounded-2xl border border-line bg-bg p-3 text-left">
                    <p className="font-semibold">{row.who}</p>
                    <p className="text-sm">{money(row.amountCents)} · {row.concept}</p>
                    <p className="text-sm text-muted">{row.phone} · Ref {row.numRef}</p>
                    <p className="text-sm">{paid ? "Ya pagó" : "Pendiente"}</p>
                    {!paid && shot && (
                      <>
                        <button type="button" className={ghost} onClick={() => setOpenEnvioQr((current) => (current === row.numRef ? null : row.numRef))}>{openEnvioQr === row.numRef ? "Ocultar QR" : "Ver el QR que se envía"}</button>
                        {openEnvioQr === row.numRef && <img src={shot.qrDataUrl} alt="QR para escanear" width={208} height={208} decoding="async" className={"qr-scan mx-auto rounded-xl bg-white p-2 " + (shot.mode === "live" ? "w-[13rem]" : "w-[10rem]")} />}
                        {shot.mode === "demo" && (
                          <button type="button" className={ghost} onClick={() => {
                            if (!useKodi.getState().envios.some((item) => item.numRef === row.numRef)) return;
                            land({ id: crypto.randomUUID(), amountCents: row.amountCents, concept: row.concept, counterparty: row.who, numRef: row.numRef, source: "demo", qrId: shot.id, vaquitaId: null, direction: "in" });
                          }}>Hacer como que ya pagó</button>
                        )}
                      </>
                    )}
                  </div>
                  {!paid && <button type="button" className={ghost} onClick={() => {
                    if (!useKodi.getState().removeEnvio(row.id)) return;
                    dropWatch(row.numRef);
                    setEnvioQr((prev) => {
                      if (!prev[row.numRef]) return prev;
                      const next = { ...prev };
                      delete next[row.numRef];
                      return next;
                    });
                    if (openQrRef.current?.numRef === row.numRef) setOpenQr(null);
                    if (sent?.numRef === row.numRef) setSent(null);
                    if (openEnvioQr === row.numRef) setOpenEnvioQr(null);
                  }}>Quitar</button>}
                </div>
              );
            })}
            </div>
          )}
          {tab === "vaquita" && (
            <div className="grid gap-4">
              <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); const title = fieldText(vaquitaTitle); const goal = readMoney(vaquitaGoal); const share = readMoney(vaquitaShare); if (!title) return setError("Ponle un nombre a la vaquita, para que sepan de qué es."); if (goal == null || share == null) return; if (share > goal) return setError("La parte de cada quien no puede ser mayor que la meta."); if (goal % share !== 0) return setError(`Con esa parte la meta no cierra. Sobrarían ${money(goal % share)}. Ajusta la meta o la parte para que no quede un centavo suelto.`); setError(null); const id = useKodi.getState().createVaquita({ title, goalCents: goal, shareCents: share }); if (id) setVaquitaFocus(id); }}>
                <h2 className="font-display text-2xl">Vaquita</h2>
                <p className="text-justify text-sm text-muted">Define el motivo de la vaquita, el monto total y cuánto aporta cada persona. Cubre tu parte con el código QR y envía la invitación por WhatsApp a los demás; aquí mismo podrás ver quién ya pagó.</p>
                <label className="text-sm">Para qué<input className={field} maxLength={40} value={vaquitaTitle} onChange={(e) => setVaquitaTitle(e.target.value)} /></label>
                <label className="text-sm">Meta en pesos mexicanos<span className="relative mt-1 block"><span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">$</span><input className={moneyField} inputMode="decimal" maxLength={12} value={vaquitaGoal} onChange={(e) => typeMoney(e.target.value, setVaquitaGoal)} onBlur={() => setVaquitaGoal(withCents(vaquitaGoal))} /></span></label>
                <label className="text-sm">Parte de cada quien, en pesos mexicanos<span className="relative mt-1 block"><span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">$</span><input className={moneyField} inputMode="decimal" maxLength={12} value={vaquitaShare} onChange={(e) => typeMoney(e.target.value, setVaquitaShare)} onBlur={() => setVaquitaShare(withCents(vaquitaShare))} /></span></label>
                {error && <p className="text-sm text-gold">{error}</p>}
                <button className={primary}>Armar la vaquita</button>
              </form>
              {vaquitas.map((v) => {
                const raised = v.contributions.reduce((n, c) => n + c.amountCents, 0);
                const sent = v.invites.map((invite) => {
                  const paid = inviteSettled(invite, v.contributions);
                  return { id: invite.id, line: `${invite.name} · Enviado · ${paid ? "Ya pagó" : "Pendiente"}` };
                });
                const paidOnly = v.contributions.filter((c) => !v.invites.some((invite) => invite.numRef === c.numRef));
                return (
                  <div key={v.id} className="flex items-center gap-2">
                    <button type="button" className="min-w-0 flex-1 rounded-2xl border border-line bg-bg p-3 text-left" onClick={() => setVaquitaFocus(v.id)}>
                      <p className="font-semibold">{v.title}</p>
                      <p className="text-sm text-muted">{money(raised)} de {money(v.goalCents)}{v.celebrated ? " · Ya se juntó" : ""}</p>
                      {paidOnly.map((c) => <p key={c.id} className="text-sm">{c.name} · {c.name.trim().toLowerCase() === "tu parte" ? "Ya pagaste" : "Ya pagó"}</p>)}
                      {sent.map((row) => <p key={row.id} className="text-sm">{row.line}</p>)}
                      {paidOnly.length === 0 && sent.length === 0 && <p className="text-sm text-muted">Todavía no hay pagos ni envíos.</p>}
                    </button>
                    <button type="button" className={ghost} onClick={() => {
                      for (const row of liveQueue.current.filter((item) => item.vaquitaId === v.id)) {
                        useKodi.getState().cancelCharge(row.numRef);
                        dropWatch(row.numRef);
                      }
                      if (openQrRef.current?.vaquitaId === v.id) setOpenQr(null);
                      useKodi.getState().removeVaquita(v.id);
                      if (vaquitaFocus === v.id) closeVaquita();
                    }}>Borrar</button>
                  </div>
                );
              })}
              {(() => {
                const v = vaquitas.find((row) => row.id === vaquitaFocus);
                if (!v) return null;
                const raised = v.contributions.reduce((n, c) => n + c.amountCents, 0);
                const mine = v.contributions.find((c) => c.name.trim().toLowerCase() === "tu parte");
                const draft = inviteDraft[v.id] ?? { name: "", phone: "" };
                return (
                  <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label={v.title}>
                    <div className="grid max-h-[80vh] w-full max-w-[24rem] gap-3 overflow-auto rounded-3xl border border-line bg-surface p-4">
                      <h2 className="font-display text-2xl">{v.title}</h2>
                      <p className="text-sm text-muted">{money(raised)} de {money(v.goalCents)}{v.celebrated ? " · Ya se juntó" : ""}</p>
                      <div className="grid gap-2 rounded-2xl bg-bg p-3">
                        <p className="font-semibold">Tu parte</p>
                        <p className="text-sm">{money(v.shareCents)}{mine ? " · Ya pagaste" : ""}</p>
                        <button type="button" className={ghost} disabled={busy} onClick={() => void openCharge({ amountCents: v.shareCents, concept: `Vaquita: ${v.title}`, counterparty: "Tu parte", vaquitaId: v.id, forceDemo: !sessionLive })}>Ver el código QR</button>
                        {openQr?.vaquitaId === v.id && (
                          <div className="grid gap-2">
                            <img src={openQr.qrDataUrl} alt="QR de tu parte" width={208} height={208} decoding="async" className={"qr-scan mx-auto rounded-xl bg-white p-2 " + (openQr.mode === "live" ? "w-[13rem]" : "w-[10rem]")} />
                            {openQr.mode === "demo" && (
                              <button type="button" className={ghost} onClick={() => { land({ id: crypto.randomUUID(), amountCents: openQr.amountCents, concept: openQr.concept, counterparty: "Tu parte", numRef: openQr.numRef, source: "demo", qrId: openQr.id, vaquitaId: v.id, direction: "in" }); dropWatch(openQr.numRef); setOpenQr(null); }}>Probar sin banco</button>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="grid gap-2">
                        <p className="font-semibold">Los demás</p>
                        {v.invites.map((invite) => {
                          const paid = inviteSettled(invite, v.contributions);
                          const dup = v.invites.filter((row) => row.name.trim().toLowerCase() === invite.name.trim().toLowerCase()).length > 1;
                          return (
                            <div key={invite.id} className="flex items-center justify-between gap-2">
                              <p className="text-sm">{invite.name} · {paid ? "Ya pagó" : "Pendiente"}</p>
                              {dup && <button type="button" className={ghost} onClick={() => useKodi.getState().removeInvite(v.id, invite.id)}>Quitar</button>}
                            </div>
                          );
                        })}
                        {v.invites.length === 0 && <p className="text-justify text-sm text-muted">Cuando le mandes su parte a alguien, su nombre aparece aquí y ves si ya pagó.</p>}
                        <input className={field} placeholder="Nombre" maxLength={40} value={draft.name} onChange={(e) => setInviteDraft({ ...inviteDraft, [v.id]: { ...draft, name: e.target.value } })} />
                        <input className={field} placeholder="Celular" inputMode="tel" maxLength={16} value={draft.phone} onChange={(e) => setInviteDraft({ ...inviteDraft, [v.id]: { ...draft, phone: e.target.value } })} />
                        <button type="button" className={ghost} disabled={busy} onClick={() => {
                          if (busyRef.current) return;
                          const phone = fieldPhone(draft.phone);
                          const who = fieldText(draft.name);
                          if (!who) return setError("Escribe el nombre de quien va a poner su parte.");
                          if (!phone) return setError("El celular necesita 10 dígitos, sin ceros de más.");
                          const concept = `Vaquita: ${v.title}`;
                          setError(null);
                          busyRef.current = true;
                          setBusy(true);
                          if (!sessionLive) {
                            const popup = window.open("", "nahualdi-wa");
                            const numRef = makeRef();
                            void (async () => {
                              const qr = await createCodiQr({ data: { amountCents: v.shareCents, concept, numRef, expiration: 900, forceDemo: true, nonce: crypto.randomUUID() } });
                              if (!qr.ok) {
                                popup?.close();
                                return setError(qr.error);
                              }
                              useKodi.getState().addInvite(v.id, { name: who, phone, numRef, amountCents: v.shareCents });
                              setInviteDraft({ ...inviteDraft, [v.id]: { name: "", phone: "" } });
                              setGuestPay({ qrDataUrl: qr.qrDataUrl, amountCents: v.shareCents, concept, who });
                              const warm = vaquitaNote({ who, amount: money(v.shareCents), title: v.title, link: "El código para pagar va en este mensaje.", demo: true });
                              await openWhatsApp(popup, phone, warm, qr.qrDataUrl, numRef, concept, money(v.shareCents), who, true);
                            })().catch(() => setError("No pude abrir WhatsApp. El código sigue aquí.")).finally(() => { busyRef.current = false; setBusy(false); });
                            return;
                          }
                          const popup = window.open("", "nahualdi-wa");
                          const numRef = makeRef();
                          void (async () => {
                            const qr = await createCodiQr({ data: { amountCents: v.shareCents, concept, numRef, expiration: 900, forceDemo: false, nonce: crypto.randomUUID() } });
                            if (!qr.ok) {
                              popup?.close();
                              return setError(qr.error);
                            }
                            useKodi.getState().addInvite(v.id, { name: who, phone, numRef, amountCents: v.shareCents });
                            setInviteDraft({ ...inviteDraft, [v.id]: { name: "", phone: "" } });
                            setGuestPay({ qrDataUrl: qr.qrDataUrl, amountCents: v.shareCents, concept, who });
                            armWatch({ qrId: qr.id, numRef, amountCents: v.shareCents, concept, counterparty: who, vaquitaId: v.id, qrDataUrl: qr.qrDataUrl, mode: "live" });
                            const warm = vaquitaNote({ who, amount: money(v.shareCents), title: v.title, link: "El código QR va junto con este mensaje.", demo: false });
                            await openWhatsApp(popup, phone, warm, qr.qrDataUrl, numRef, concept, money(v.shareCents), who, false);
                            const push = await sendCodiPush({ data: { amountCents: v.shareCents, concept, numRef, phone, forceDemo: false, nonce: crypto.randomUUID() } });
                            if (!push.ok) setError(push.error);
                          })().finally(() => { busyRef.current = false; setBusy(false); });
                        }}>Mandar el cobro por WhatsApp</button>
                        {guestPay && (
                          <img src={guestPay.qrDataUrl} alt="QR que se manda" width={256} height={256} decoding="async" className="qr-scan mx-auto w-[13rem] rounded-xl bg-white p-2" />
                        )}
                        {error && <p className="text-sm text-gold">{error}</p>}
                      </div>
                      <button type="button" className={primary} onClick={closeVaquita}>Cerrar</button>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
          {tab === "reto" && <RpgPanel />}
          {tab === "dudas" && (
            <div className={"faq-wrap grid gap-3 " + (pet.type === "fire" ? "faq-fire" : pet.type === "plant" ? "faq-plant" : "faq-water")}>
              <div className="grid gap-1">
                <h2 className="font-display text-2xl">Dudas</h2>
                <p className="text-justify text-sm text-muted">Toca una pregunta si algo no te queda claro. Si todavía te queda otra, escríbele al equipo.</p>
              </div>
              <div className="faq-tabs" role="tablist">
                {FAQ_GROUPS.map((group, index) => (
                  <button key={group.title} type="button" role="tab" aria-selected={faqGroup === index} className={"faq-tab" + (faqGroup === index ? " is-on" : "")} onClick={() => { setFaqGroup(index); setDoubt(null); }}>{group.title}</button>
                ))}
              </div>
              <div className="faq-list">
                {FAQ_GROUPS[faqGroup]?.items.map((item) => {
                  const open = doubt === item.q;
                  return (
                    <div key={item.q} className={"faq-card " + (open ? "is-open" : "")}>
                      <button type="button" className="faq-q flex w-full items-center gap-3 text-left" aria-expanded={open} onClick={() => setDoubt((current) => (current === item.q ? null : item.q))}>
                        <span className="min-w-0 flex-1">{item.q}</span>
                        <ChevronDown className="faq-chevron size-4 shrink-0" aria-hidden="true" />
                      </button>
                      <div className="faq-answer">
                        <p className="text-justify">{item.a}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="rounded-2xl border border-line bg-bg px-3 py-2 text-sm">
                <p className="font-semibold">Equipo dunfunk</p>
                <p className="text-justify text-muted">Si te queda otra duda, escríbenos. Te leemos con calma.</p>
                <a className="inline-flex items-center font-semibold text-gold" href="mailto:psicologoruben9@gmail.com">psicologoruben9@gmail.com</a>
              </div>
            </div>
          )}
        </div>
        {(tab === "cobrar" || tab === "vaquita") && (
        <div className="rounded-3xl border border-line bg-surface p-4">
          <h2 className="font-display text-2xl">Comprobantes de pago</h2>
          <p className="text-justify text-sm text-muted">Aquí se guarda el historial de todos tus cobros. Toca cualquiera para ver quién pagó, su referencia y el estado de la operación, o comparte el comprobante por WhatsApp e imprímelo cuando lo necesites.</p>
          {movements.length === 0 && pendingCards.length === 0 && <p className="mt-3 text-sm text-muted">Cuando alguien te pague, el cobro aparece aquí.</p>}
          <ul className="mt-3 grid gap-2">
            {pendingCards.filter((row) => !movements.some((m) => m.direction === "in" && m.numRef === row.numRef)).map((row) => (
              <li key={row.numRef} className="rounded-2xl border border-gold bg-bg px-3 py-2 text-sm">
                <p className="font-semibold text-gold">Cobro pendiente</p>
                <p className="mt-1">{money(row.amountCents)} · {row.concept} · {row.counterparty}</p>
                <p className="text-muted">Ref {row.numRef}</p>
                <div className="mt-2 flex gap-2">
                  {row.qrDataUrl && <button type="button" className={ghost + " flex-1"} onClick={() => setShownQr((current) => (current === row.numRef ? null : row.numRef))}>{shownQr === row.numRef ? "Ocultar el QR" : "Mostrar el QR"}</button>}
                  <button type="button" className={ghost + " flex-1"} onClick={() => {
                    if (!useKodi.getState().cancelCharge(row.numRef)) return;
                    dropWatch(row.numRef);
                    if (openQrRef.current?.numRef === row.numRef) setOpenQr(null);
                  }}>Cancelar cobro</button>
                </div>
                {row.qrDataUrl && shownQr === row.numRef && <img src={row.qrDataUrl} alt="QR del cobro pendiente" width={256} height={256} decoding="async" className={"qr-scan mx-auto mt-2 rounded-xl bg-white p-2 " + (row.mode === "live" ? "w-[14rem]" : "w-[11rem]")} />}
              </li>
            ))}
            {movements.map((m) => (
              <li key={m.id} className={"rounded-2xl bg-bg px-3 py-2 text-sm " + (picked?.id === m.id ? "ring-1 ring-gold" : "")}>
                <button type="button" className="w-full text-left" onClick={() => setPickedId(m.id)}>
                  {m.direction === "in" ? "+" : "−"}{money(m.amountCents)} · {m.concept} · {m.counterparty}
                  <span className="mt-1 block text-muted">{sourceLabel(m.source)} · {whenLabel(m.at)}</span>
                </button>
                {picked?.id === m.id && (
                  <div className="mt-2 grid gap-2 border-t border-line pt-2">
                    <p className="font-semibold">{m.direction === "in" ? "Entró" : "Salió"} {money(m.amountCents)}</p>
                    <p>{m.concept} · {m.counterparty}</p>
                    <p>Ref {m.numRef}</p>
                    {m.id === movements[0]?.id && lastBattle && <p>{lastBattle.result}</p>}
                    <label className="text-sm">WhatsApp para el ticket<input className={field} inputMode="tel" value={waPhone} onChange={(e) => setWaPhone(e.target.value)} /></label>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" className={ghost} onClick={() => { setPrinterHelp(true); sendToPrinter(); }}>Imprimir ticket</button>
                      <button type="button" className={ghost} onClick={() => void sendTicket(m)}>Enviar ticket por WhatsApp</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {movements.length > 0 && <button type="button" className={ghost + " mt-3"} onClick={() => setWipeAsk(true)}>Borrar los pagos</button>}
          {archive.some((m) => m.direction === "in" && (m.source === "pey" || m.source === "aviso")) && <button type="button" className={ghost + " mt-3"} onClick={() => setHistoryOpen(true)}>Historial</button>}
        </div>
        )}
      </section>
      <div className="mx-auto grid w-full max-w-lg gap-2">
      <button type="button" className={ghost} onClick={() => setResetAsk(true)}>
        Volver al inicio
      </button>
      <div className="grid grid-cols-2 gap-2">
      <button type="button" className={primary + " w-full px-3 text-center text-xs leading-tight"} onClick={() => setGrc(true)}>Aviso de privacidad y controles de tu cuenta</button>
      <button type="button" className={primary + " w-full px-3 text-center text-xs leading-tight"} onClick={() => setIp(true)}>Propiedad intelectual y autoría</button>
      </div>
      <p className="text-center text-xs text-muted">Equipo dunfunk.</p>
      </div>
      {showTour && TOUR[tourStep] && (
        <div className="fixed inset-x-0 bottom-0 z-[70] p-3">
          <div className="mx-auto grid max-w-lg gap-2 rounded-3xl border border-gold bg-surface p-4">
            <p className="text-xs font-semibold tracking-widest text-gold">Paso {tourStep + 1} de {TOUR.length} · Modo prueba (sin costo)</p>
            <h2 className="font-display text-2xl">{TOUR[tourStep].title}</h2>
            <p className="text-justify text-sm text-muted">{TOUR[tourStep].body}</p>
            <button type="button" className={primary} disabled={TOUR[tourStep].show === "qr" && !openQr} onClick={tourNext}>
              {TOUR[tourStep].show === "form" ? "Enséñame el QR" : TOUR[tourStep].show === "qr" ? "Mira cuando cae" : TOUR[tourStep].show === "battle" ? "Mira el comprobante" : tourStep >= TOUR.length - 1 ? "Entendido" : "Siguiente"}
            </button>
            {tourStep < TOUR.length - 1 && <button type="button" className={ghost} onClick={endTour}>Saltar</button>}
          </div>
        </div>
      )}
      {grc && <GrcNotice onClose={() => setGrc(false)} />}
      {ip && <IpNotice onClose={() => setIp(false)} />}
      {openQr && !openQr.vaquitaId && (
        <div className={"fixed inset-0 z-50 grid bg-bg/80 p-4 " + (showTour && TOUR[tourStep]?.show === "qr" ? "items-start justify-center overflow-auto pt-4 pb-48" : "place-items-center")} role="dialog" aria-modal="true" aria-label="QR de cobro">
          <div className="grid w-full max-w-[24rem] gap-3 rounded-3xl border border-line bg-surface p-4 text-center">
            <h2 className="font-display text-2xl">Ya está listo para cobrar</h2>
            <p className="text-justify text-sm text-muted">{showTour && TOUR[tourStep]?.show === "qr" ? "Tranquilo: este QR es de prueba. Nadie paga y no sale dinero." : "Enséñaselo para que se pueda escanear desde su banco y pagar en pesos mexicanos. En cuanto caiga, tu mascota lo recibe y sale a celebrarlo contigo."}</p>
            <img src={openQr.qrDataUrl} alt="QR de cobro" width={256} height={256} decoding="async" className={"qr-scan mx-auto rounded-xl bg-white p-2 " + (openQr.mode === "live" ? "w-[14rem]" : "w-[11rem]")} />
            <p className="text-sm">Ref {openQr.numRef} · {money(openQr.amountCents)}</p>
            {!(showTour && TOUR[tourStep]?.show === "qr") && openQr.mode === "demo" && (
              <button type="button" className={ghost} onClick={() => { land({ id: crypto.randomUUID(), amountCents: openQr.amountCents, concept: openQr.concept, counterparty: openQr.counterparty, numRef: openQr.numRef, source: "demo", qrId: openQr.id, vaquitaId: openQr.vaquitaId, direction: "in" }); dropWatch(openQr.numRef); setOpenQr(null); }}>
                Probar sin banco
              </button>
            )}
            {!(showTour && TOUR[tourStep]?.show === "qr") && <button type="button" className={primary} onClick={() => setOpenQr(null)}>Cerrar</button>}
          </div>
        </div>
      )}
      {showTour && TOUR[tourStep]?.show === "receipt" && movements.some((m) => m.source === "demo" && m.concept === "Prueba del tutorial") && (
        <div className="fixed inset-0 z-50 grid items-start justify-center overflow-auto bg-bg/80 p-4 pt-4 pb-48" role="dialog" aria-modal="true" aria-label="Comprobante">
          <div className="grid w-full max-w-[24rem] gap-2 rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl">Tu comprobante</h2>
            <p className="text-justify text-sm text-muted">Así queda el cobro. Es la transacción del tutorial.</p>
            {movements.filter((m) => m.source === "demo" && m.concept === "Prueba del tutorial").slice(0, 1).map((row) => (
              <div key={row.id} className="grid gap-1 text-sm">
                <p className="font-semibold">Entró {money(row.amountCents)}</p>
                <p>{row.concept} · {row.counterparty}</p>
                <p>Ref {row.numRef}</p>
                <p className="text-muted">{whenLabel(row.at)}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {moneyWarn && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label="Monto">
          <div className="grid w-full max-w-[24rem] gap-3 rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl">Ese monto no alcanza</h2>
            <p className="text-sm text-muted">Todo es en pesos mexicanos. El mínimo es $0.01 y el máximo $100,000.00. Cero, un número negativo o algo que no sea un monto no se cobra.</p>
            <button type="button" className={primary} onClick={() => setMoneyWarn(false)}>Entendido</button>
          </div>
        </div>
      )}
      {historyOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label="Historial">
          <div className="grid max-h-[80vh] w-full max-w-[24rem] gap-3 overflow-auto rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl">Historial</h2>
            <p className="text-justify text-sm text-muted">Solo los cobros que sí cayeron y luego borraste de la pantalla. Si fueron de verdad, siguen en Pey.</p>
            <ul className="grid gap-2">
              {archive.filter((m) => m.direction === "in" && (m.source === "pey" || m.source === "aviso")).map((m) => (
                <li key={m.id} className="rounded-2xl bg-bg px-3 py-2 text-sm">
                  +{money(m.amountCents)} · {m.concept} · {m.counterparty}
                  <span className="mt-1 block text-muted">Ref {m.numRef} · {sourceLabel(m.source)} · borrado {whenLabel(m.deletedAt)}</span>
                </li>
              ))}
            </ul>
            <button type="button" className={primary} onClick={() => setHistoryOpen(false)}>Cerrar</button>
          </div>
        </div>
      )}
      {wipeAsk && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label="Borrar los pagos">
          <div className="grid w-full max-w-[24rem] gap-3 rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl">¿Borrar los pagos?</h2>
            <p className="text-justify text-sm text-muted">Se van a borrar los pagos de esta pantalla con los comprobantes y lo que ves aquí. Si se cobró, aún queda en Pey, o puedes consultarlos en el historial. Esta acción no se puede deshacer en la app.</p>
            <button type="button" className={primary} onClick={() => { useKodi.getState().wipePayments(); setPickedId(null); setReceipt(null); setWipeAsk(false); }}>Sí, borrar los pagos</button>
            <button type="button" className={ghost} onClick={() => setWipeAsk(false)}>Cancelar</button>
          </div>
        </div>
      )}
      {resetAsk && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label="Volver al inicio">
          <div className="grid w-full max-w-[24rem] gap-3 rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl">¿Volver al inicio?</h2>
            <p className="text-justify text-sm text-muted">Se reiniciará toda la sesión actual y se borrarán tus pagos, la vaquita, las monedas y el progreso de tu mascota. Volverás a la pantalla principal para configurar tu cuenta y elegir un ajolote desde cero.</p>
            <button type="button" className={primary} onClick={() => {
              setResetAsk(false);
              setAsDemo(false);
              setSessionLive(false);
              liveQueue.current = [];
              setPendingCards([]);
              setShownQr(null);
              writePendingCharges([]);
              setWatch(null);
              setOpenQr(null);
              setSent(null);
              setEnvioQr({});
              setOpenEnvioQr(null);
              setBattle(null);
              heldBattle.current = null;
              setReceipt(null);
              setPickedId(null);
              setError(null);
              setPrinterHelp(false);
              setPayState("wait");
              setPayTries(0);
              setInviteDraft({});
              setVaquitaFocus(null);
              setLinkNote(null);
              setWaPhone("");
              setApiDraft("");
              setDraftId("kodi");
              setAmountIn("");
              setConceptIn("");
              setWhoIn("");
              setAmountOut("");
              setConceptOut("");
              setWhoOut("");
              setPhoneOut("");
              setVaquitaTitle("");
              setVaquitaGoal("");
              setVaquitaShare("");
              setTab("cobrar");
              setBusy(false);
              setGrc(false);
              setIp(false);
              writeSessionDemo(false);
              void clearPeyKey({ data: {} });
              useKodi.getState().reopenPick();
            }}>Sí, borrar y volver</button>
            <button type="button" className={ghost} onClick={() => setResetAsk(false)}>Cancelar</button>
          </div>
        </div>
      )}
      {picked && <article id="nahualdi-ticket" className="nahualdi-ticket" dangerouslySetInnerHTML={{ __html: receiptHtml({
        direction: picked.direction,
        amount: money(picked.amountCents),
        concept: picked.concept,
        who: picked.counterparty,
        ref: picked.numRef,
        when: whenLabel(picked.at),
        how: sourceLabel(picked.source),
      }) }} />}
      {battle && receipt && (
        <div className={"fixed inset-0 z-40 grid bg-bg/80 p-4 " + (showTour && TOUR[tourStep]?.show === "battle" ? "items-start justify-center overflow-auto pt-4 pb-48" : "place-items-center")} role="dialog" aria-modal="true" aria-label="Resultado del combate">
          <div className="w-full max-w-[28rem] rounded-3xl border border-line bg-surface p-4">
            <BattlePlay battle={battle} paid={{ title: receipt.source === "pey" ? "Ya cayó el pago" : receipt.source === "aviso" ? "Avisó que ya pagó" : "De prueba. Nadie pagó", amount: money(receipt.amountCents), detail: `${receipt.concept} · ref ${receipt.numRef}` }} onClose={() => setBattle(null)} hideClose={showTour && TOUR[tourStep]?.show === "battle"} />
          </div>
        </div>
      )}
      {printerHelp && picked && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label="Ticket">
          <div className="grid w-full max-w-[24rem] gap-3 rounded-3xl border border-line bg-surface p-4">
            <h2 className="font-display text-2xl">Ticket</h2>
            <div className="ticket-sheet" dangerouslySetInnerHTML={{ __html: receiptHtml({
              direction: picked.direction,
              amount: money(picked.amountCents),
              concept: picked.concept,
              who: picked.counterparty,
              ref: picked.numRef,
              when: whenLabel(picked.at),
              how: sourceLabel(picked.source),
            }) }} />
            <button type="button" className={primary} onClick={sendToPrinter}>Imprimir</button>
            <ol className="grid gap-1 text-justify text-sm text-muted">
              <li>1. Si no se abre la ventana, permite las ventanas emergentes.</li>
              <li>2. Prende la impresora y conéctala al mismo Wi-Fi.</li>
              <li>3. Si no sale, manda el ticket por WhatsApp.</li>
            </ol>
            <button type="button" className={ghost} onClick={() => setPrinterHelp(false)}>Cerrar</button>
          </div>
        </div>
      )}
    </main>
    </>
  );
}

function drawTicket(row: { direction: Direction; amount: string; concept: string; who: string; ref: string; when: string; how: string }): string {
  const canvas = document.createElement("canvas");
  canvas.width = 720;
  canvas.height = 980;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.fillStyle = "#f6f1e4";
  ctx.fillRect(0, 0, 720, 980);
  ctx.fillStyle = "#1c1408";
  ctx.textAlign = "center";
  ctx.font = "700 34px sans-serif";
  ctx.fillText("NAHUALDINI", 360, 110);
  const rule = (y: number) => {
    ctx.save();
    ctx.strokeStyle = "#1c1408";
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(90, y);
    ctx.lineTo(630, y);
    ctx.stroke();
    ctx.restore();
  };
  rule(150);
  ctx.font = "700 48px Georgia, serif";
  ctx.fillText(`${row.direction === "in" ? "Entró" : "Salió"} ${row.amount}`, 360, 230);
  ctx.font = "28px Georgia, serif";
  ctx.fillText(row.concept.slice(0, 42), 360, 280);
  rule(320);
  const line = (label: string, value: string, y: number) => {
    ctx.textAlign = "left";
    ctx.font = "24px sans-serif";
    ctx.fillStyle = "#5c5144";
    ctx.fillText(label, 90, y);
    ctx.textAlign = "right";
    ctx.fillStyle = "#1c1408";
    ctx.font = "700 24px sans-serif";
    ctx.fillText(value.slice(0, 28), 630, y);
  };
  line("Quién", row.who, 390);
  line("Referencia", row.ref, 450);
  line("Cuándo", row.when, 510);
  line("Origen", row.how, 570);
  rule(620);
  ctx.textAlign = "center";
  ctx.fillStyle = "#1c1408";
  ctx.font = "26px Georgia, serif";
  ctx.fillText("Este cobro ya quedó registrado.", 360, 690);
  ctx.fillText("Gracias.", 360, 730);
  ctx.font = "18px sans-serif";
  ctx.fillText("EQUIPO DUNFUNK", 360, 800);
  return canvas.toDataURL("image/png");
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&" + "amp;";
    if (ch === "<") return "&" + "lt;";
    if (ch === ">") return "&" + "gt;";
    if (ch === '"') return "&" + "quot;";
    return "&" + "#39;";
  });
}

const TICKET_CSS = `
  body { margin: 0; background: #fff; }
  .sheet { width: 72mm; margin: 0 auto; padding: 8mm 6mm 10mm; text-align: center; color: #1c1408; font-family: Georgia, "Times New Roman", serif; }
  .brand { margin: 0; letter-spacing: .16em; font-size: 18px; font-family: sans-serif; font-weight: 700; }
  .rule { border-top: 1px dashed #1c1408; margin: 4mm 0; }
  .amount { margin: 0; font-size: 26px; font-weight: 700; }
  .concept { margin: 1mm 0 0; font-size: 15px; }
  .row { display: flex; justify-content: space-between; gap: 8px; margin: 1.5mm 0; font-family: sans-serif; font-size: 12px; text-align: left; }
  .row span { color: #5c5144; }
  .thanks { margin: 0; font-size: 13px; }
  .team { margin: 2mm 0 0; letter-spacing: .18em; font-size: 10px; font-family: sans-serif; }
`;

function receiptHtml(row: { direction: Direction; amount: string; concept: string; who: string; ref: string; when: string; how: string }): string {
  const way = row.direction === "in" ? "Entró" : "Salió";
  return `<div class="sheet"><p class="brand">NAHUALDINI</p><div class="rule"></div><p class="amount">${way} ${esc(row.amount)}</p><p class="concept">${esc(row.concept)}</p><div class="rule"></div><p class="row"><span>Quién</span><b>${esc(row.who)}</b></p><p class="row"><span>Referencia</span><b>${esc(row.ref)}</b></p><p class="row"><span>Cuándo</span><b>${esc(row.when)}</b></p><p class="row"><span>Origen</span><b>${esc(row.how)}</b></p><div class="rule"></div><p class="thanks">Este cobro ya quedó registrado. Gracias.</p><p class="team">EQUIPO DUNFUNK</p></div>`;
}

function GrcNotice({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label="Aviso de privacidad">
      <div className="grid max-h-[80vh] w-full max-w-[28rem] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden rounded-3xl border border-line bg-surface p-4 text-sm">
        <h2 className="font-display text-2xl">Aviso de privacidad y controles de tu cuenta</h2>
        <div className="grid min-h-0 gap-3 overflow-auto text-justify">
        <p className="text-muted">Operado por Equipo dunfunk</p>
        <div className="grid gap-1">
          <p className="font-semibold">¿Quiénes somos y cómo contactarnos?</p>
          <p>El responsable del cuidado de tus datos es el Equipo dunfunk. Si quieres revisar, corregir, borrar o limitar el uso de tu información (tus derechos ARCO), escríbenos directamente a <a className="font-semibold text-gold" href="mailto:psicologoruben9@gmail.com">psicologoruben9@gmail.com</a>. Importante: Nahualdini es una herramienta de cobro y juego; no somos un banco, no recibimos dinero del público ni guardamos tus fondos.</p>
        </div>
        <div className="grid gap-1">
          <p className="font-semibold">¿Qué datos usamos?</p>
          <p>Únicamente lo necesario para operar tu cobro: el nombre de quien paga, el número de celular (solo si decides escribirlo), el concepto, el monto y la referencia del pago. Tu llave de acceso de Pey viaja cifrada y nunca se queda expuesta en esta página.</p>
        </div>
        <div className="grid gap-1">
          <p className="font-semibold">¿Qué datos nunca te pedimos?</p>
          <p>Jamás solicitamos tu CLABE, número de tarjeta, NIP, contraseñas bancarias ni datos sensibles o de salud.</p>
        </div>
        <div className="grid gap-1">
          <p className="font-semibold">¿Para qué usamos esta información?</p>
          <p>Para generar tu código QR de cobro con CoDi, enviarte el comprobante, organizar la vaquita entre amigos, avanzar en el combate de tu mascota y guardar el ticket dentro de este mismo dispositivo.</p>
        </div>
        <div className="grid gap-1">
          <p className="font-semibold">¿Con quién compartimos tus datos?</p>
          <p>Con Pey: únicamente los datos del cobro para que CoDi procese el pago. Con WhatsApp: solo si tú decides tocar el botón de enviar comprobante o aviso. No vendemos ni compartimos tu información con nadie más.</p>
        </div>
        <div className="grid gap-1">
          <p className="font-semibold">¿Cómo protegemos tu información?</p>
          <p>Tu llave de Pey se guarda en una cookie cifrada (a través de conexión segura HTTPS) que ningún script de la página puede leer. Los números de celular que escribes para la vaquita no se almacenan; del aviso enviado solo se conservan los últimos 4 dígitos en tu dispositivo hasta que reinicias la sesión. Verificamos la firma digital cada vez que Pey confirma un pago; si las notificaciones automáticas no están activas, la app consulta el estado directamente para mantenerte al día.</p>
        </div>
        <div className="grid gap-1">
          <p className="font-semibold">¿Cuánto tiempo guardamos los datos?</p>
          <p>El ticket, el progreso de la vaquita y el combate de tu mascota viven únicamente en la memoria de este navegador hasta que tú decidas borrar los pagos o volver al inicio. En el servidor, los datos temporales del cobro se eliminan automáticamente en cuanto el código vence.</p>
        </div>
        <div className="grid gap-1">
          <p className="font-semibold">Tus derechos y control total</p>
          <p>Además de escribirnos a nuestro correo para ejercer tus derechos ARCO, tienes el control directo en tu pantalla: puedes borrar el historial de pagos o volver al inicio en cualquier momento para limpiar todos los datos de esta sesión.</p>
        </div>
        <p className="text-muted">Este aviso cumple con la Ley Federal de Protección de Datos Personales en Posesión de los Particulares (vigente desde el 21 de marzo de 2025). Los pagos mediante CoDi son operados por Banco de México a través de Pey; Nahualdini no actúa como banco ni como institución de fondos de pago electrónico.</p>
        </div>
        <button type="button" className={primary} onClick={onClose}>Cerrar</button>
      </div>
    </div>
  );
}

function IpNotice({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-bg/80 p-4" role="dialog" aria-modal="true" aria-label="Propiedad intelectual y autoría">
      <div className="grid max-h-[80vh] w-full max-w-[28rem] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden rounded-3xl border border-line bg-surface p-4 text-sm">
        <h2 className="font-display text-2xl">Aviso de Propiedad Intelectual y Autoría</h2>
        <div className="grid min-h-0 gap-3 overflow-auto text-justify">
          <p className="font-semibold">© 2026 Rubén Muñoz Ramírez / Equipo dunfunk. Todos los derechos reservados.</p>
          <p>Nahualdini, su código fuente, arquitectura de software, diseño de interfaz (UI/UX), textos, mecánicas de gamificación, conceptos visuales y los personajes originales Korilotl, Elxidotl y Cacaolotl, así como la denominación dunfunk / Equipo dunfunk como nombre de empresa o proyecto, son creaciones originales de Rubén Muñoz Ramírez, con fecha de creación y primera divulgación pública en diciembre de 2026.</p>
          <p>Esta obra se encuentra protegida por la Ley Federal del Derecho de Autor de los Estados Unidos Mexicanos y los tratados internacionales aplicables en materia de propiedad intelectual. Queda estrictamente prohibida su reproducción total o parcial, copia, ingeniería inversa, distribución, modificación o explotación comercial sin la autorización previa y por escrito de su autor.</p>
          <p>Las marcas CoDi® (Banco de México) y Pey® pertenecen a sus respectivos titulares y se mencionan únicamente con fines de integración técnica.</p>
        </div>
        <button type="button" className={primary} onClick={onClose}>Cerrar</button>
      </div>
    </div>
  );
}
