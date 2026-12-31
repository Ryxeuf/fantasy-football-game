"use client";
import { blockConsequence } from "../utils/block-consequence";
import { playCue, ROLL_MS } from "./match-timeline";
import { AwayReplay, type Recap } from "./AwayReplay";
import type { RestoredRoute } from "../hooks/useMovementPlanner";
import type { RouteMotion } from "../utils/route-motion";
import { useId, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  BLOCK_DIE_FACES,
  blockResultNameFr,
  type ExtendedGameState,
} from "@bb/game-engine";
import { TimelineDie } from "./TimelineDie";
import { apiRequest } from "../../../lib/api-client";

export interface Step {
  commandRevision?: number;
  consequence?: boolean;
  movementRevision?: number;
  playerId?: string;
  rollIds?: string[];
  timestamp?: number;
  id: string;
  title: string;
  actor: string;
  skin: string;
  result: string;
  block?: boolean;
  dice: { value: number; sides: number }[];
  playerIds?: string[];
  selectedPlayers?: { id: string; number: number; name: string }[];
}

type ChooseDie = (step: Step, index: number) => (() => void) | undefined;

export function Scene({
  choiceState,
  chooseDie,
  busy,
  step,
  index,
  total,
  next,
  previous,
  exitReplay,
  highlights,
  soundPack,
}: {
  choiceState?: ExtendedGameState;
  soundPack?: ExtendedGameState["soundPack"];
  highlights?: React.ReactNode;
  chooseDie?: ChooseDie;
  busy?: boolean;
  step: Step;
  index: number;
  total: number;
  next: () => void;
  previous?: () => void;
  exitReplay?: () => void;
}) {
  const descriptionId = useId();
  const choices = step.dice.map((_, i) => step.block ? chooseDie?.(step, i) : undefined);
  const choosing = choices.some(Boolean);
  const [settled, setSettled] = useState(false);
  const [frame, setFrame] = useState(0);
  const sounded = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) {
      try { node.showModal(); } catch { node.setAttribute("open", ""); }
    }
    if (step.dice.length && !sounded.current) {
      sounded.current = true;
      playCue("dice-roll", soundPack);
    }
    const animation = setInterval(() => setFrame(f => f + 1), 90);
    const timer = setTimeout(
      () => { setSettled(true); clearInterval(animation); },
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : ROLL_MS,
    );
    return () => {
      clearTimeout(timer);
      clearInterval(animation);
      if (node?.open) {
        if (typeof node.close === "function") node.close();
        else node.removeAttribute("open");
      }
    };
  }, []);

  const face = step.block
    ? BLOCK_DIE_FACES[(step.dice[0]?.value ?? 0) - 1]
    : undefined;
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => { e.preventDefault(); exitReplay?.(); }}
      aria-label={step.title}
      className="m-auto max-h-[90dvh] w-[min(96vw,26rem)] overflow-auto overscroll-contain rounded-3xl border border-amber-400/50 bg-slate-950 p-0 text-center text-white shadow-2xl backdrop:bg-slate-950/75"
    >
      <style>{`@keyframes arena-tumble{0%{transform:translate(-45px,-24px) rotate(-330deg) scale(.6)}65%{transform:translate(6px,7px) rotate(25deg)}85%{transform:translateY(-5px) rotate(-8deg)}100%{transform:none}}@media(prefers-reduced-motion:no-preference){.arena-die{animation:arena-tumble .82s ease-out both}}`}</style>
      <div className="bg-gradient-to-b from-emerald-900 to-slate-950 p-3 sm:p-6">
        <div className="text-xs font-bold uppercase tracking-widest text-amber-300">
          {exitReplay ? "Relecture" : "Journal"} · {index + 1} / {total}
        </div>
        {highlights}
        <h2 className="mt-4 font-heading text-2xl font-bold">{step.title}</h2>
        <p className="break-words text-sm text-emerald-100">{step.actor}</p>
        <div className="flex flex-wrap justify-center gap-2 py-4 sm:gap-5 sm:py-7">
          {!step.dice.length && !step.playerIds?.length && (step.title === "Météo" || step.title === "Coup d’envoi") && (
            <p className="text-sm text-slate-300">Seul le total a été conservé dans cette partie.</p>
          )}
          {step.playerIds?.length ? (
            <div className="w-full space-y-2" aria-live="polite">
              {settled ? step.selectedPlayers?.map(player => (
                <div key={player.id} className="flex items-center gap-3 rounded-xl bg-slate-950/60 p-2 text-left">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-amber-400 font-bold text-amber-300">{player.number}</span>
                  <span className="break-words font-bold">{player.name}</span>
                </div>
              )) : <span className="arena-die rounded-full border border-amber-400 px-5 py-3 text-amber-300">Sélection des joueurs…</span>}
            </div>
          ) : null}
          {step.dice.map(({ value, sides }, i) => {
            const content = (
              <span className="arena-die block [&>img]:max-w-full">
                <TimelineDie step={step} index={i} tick={frame} settled={settled} size={step.dice.length === 3 ? 66 : 74} />
                <span className="mt-2 block text-sm font-bold text-slate-200">
                  {face ? choosing ? "Dé " + (i+1) : "Blocage" : sides === 8 && step.title === "Déviation" ? "D8 · direction" : "D" + sides}
                </span>
              </span>
            );
            return choices[i] ? (
              <button key={i} type="button" disabled={!settled || busy}
                aria-describedby={settled && choiceState?.pendingBlock ? descriptionId+i : undefined}
                aria-label={settled ? "Choisir le dé " + (i + 1) + " · " + blockResultNameFr(BLOCK_DIE_FACES[value - 1]) : "Dé en mouvement"}
                className="rounded-xl p-1 enabled:ring-2 enabled:ring-amber-400 enabled:hover:bg-amber-800 focus-visible:outline focus-visible:outline-4 focus-visible:outline-white"
                onClick={() => { choices[i]?.(); next(); }}>
                {content}
              </button>
            ) : <div key={i}>{content}</div>;
          })}
        </div>
        {settled && step.title === "Déviation" && step.dice[0]?.sides === 8 && (
          <div className="mx-auto mb-4 grid w-28 grid-cols-3 gap-1 text-slate-300" aria-label="Direction sur le terrain">
            {[8,7,6,1,0,5,2,3,4].map((n, i) => <span key={i} className={n === step.dice[0].value ? "rounded bg-amber-400 text-slate-950 font-bold" : ""}>{["↖","↑","↗","←","•","→","↙","↓","↘"][i]}</span>)}
          </div>
        )}
        <p aria-live="polite" className="min-h-12 break-words font-bold">
          {settled
            ? face
              ? step.dice.map(d => blockResultNameFr(BLOCK_DIE_FACES[d.value - 1])).join(" · ")
              : step.result
            : "Résolution…"}
        </p>
        {settled && choosing && choiceState?.pendingBlock && <ol className="mb-3 space-y-2 text-left text-sm">{step.dice.map(({value}, i) => {
          const result = BLOCK_DIE_FACES[value - 1];
          return choices[i] && result ? <li key={i} id={descriptionId+i}><strong className="text-amber-200">Dé {i+1} · {blockResultNameFr(result)}</strong><br/>{blockConsequence(choiceState, result)}</li> : null;
        })}</ol>}
        {choosing ? <p className="font-bold text-amber-300">Touchez le dé à conserver.</p> :
        <button
          type="button"
          disabled={!settled}
          onClick={next}
          className="mt-4 w-full rounded-xl bg-amber-400 py-3 font-bold text-slate-950 disabled:opacity-40"
        >
          {index + 1 === total ? "Retour au terrain" : "Étape suivante →"}
        </button>}
        {exitReplay && (
          <div className="mt-2 flex justify-between gap-2">
            <button type="button" className="min-h-11 disabled:opacity-40"
              disabled={!previous} onClick={previous}>← Précédent</button>
            <button type="button" className="min-h-11" onClick={exitReplay}>
              Quitter la relecture
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}

const idle = () => () => {};
const ready = () => undefined;
export function RollTheatre({
  motion,
  matchId,
  chooseDie,
  busy,
  side,
  onLogTimes,
  onSteps,
  onComplete,
  onRestore,
  asyncReturn,
  onPortraits,
  state,
}: {
  matchId: string;
  motion?: RouteMotion;
  chooseDie?: ChooseDie;
  busy?: boolean;
  side: string | null;
  onPortraits?: (images: Record<string, string>) => void;
  asyncReturn?: boolean;
  onRestore?: (route?: RestoredRoute) => void;
  onComplete?: (revision: number) => void;
  onSteps?: (steps: Step[]) => void;
  onLogTimes?: (times: { id: string; timestamp: number }[]) => void;
  state: ExtendedGameState;
}) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [replay, setReplay] = useState<number | null>(null);
  const acknowledged = useRef(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadedRevision, setLoadedRevision] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [recap, setRecap] = useState<Recap>();
  const lastVisit = useRef(0);
  const [foreground, setForeground] = useState(true);
  const key = "arena-rolls:" + matchId + ":" + side;
  const revision = (state as ExtendedGameState & { commandRevision?: number })
    .commandRevision;
  useEffect(() => {
    setRecap(undefined);
    const visibility = () => {
      if (!document.hidden) {
        try { lastVisit.current = Number(localStorage.getItem(key + ":visible")); }
        catch { lastVisit.current = 0; }
      }
      setForeground(!document.hidden);
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    setReplay(null);
    setSteps([]);
    setLoadedRevision(null);
    acknowledged.current = 0;
    try {
      const confirmed = Number(localStorage.getItem(key + ":ack"));
      if (Number.isSafeInteger(confirmed) && confirmed > 0) acknowledged.current = confirmed;
      setCursor(localStorage.getItem(key));
    } catch {
      setCursor(null);
    }
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [key]);
  useEffect(() => {
    if (!side) return;
    let active = true;
    let after = "";
    const marker = key + ":visible";
    if (foreground && asyncReturn && !motion) {
      const seen = lastVisit.current;
      if (revision !== undefined && seen < revision) after = "?after=" + seen;
    }
    apiRequest<{ recap?: Recap; restoredRoute?: Omit<RestoredRoute, "matchId">; portraits?: Record<string, string>; steps: Step[]; logTimes?: { id: string; timestamp: number }[] }>(`/match/${matchId}/sequence${after}`)
      .then((data) => {
        if (active) {
          if (foreground && !document.hidden && revision !== undefined) {
            if (after) lastVisit.current = revision;
            if (data.recap?.frames.length && data.recap.revision === revision) setRecap(data.recap);
            try { localStorage.setItem(marker, String(revision)); } catch { /* optional */ }
          }
          onLogTimes?.(data.logTimes ?? []);
          onPortraits?.(data.portraits ?? {});
          onSteps?.(data.steps);
          onRestore?.(data.restoredRoute ? { ...data.restoredRoute, matchId } : undefined);
          setSteps(data.steps);
          setLoadedRevision(revision ?? 0);
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [
    matchId,
    side,
    foreground,
    asyncReturn,
    revision,
    state.preMatch?.phase,
    state.preMatch?.kickoffStep,
    state.gameLog?.length,
    onLogTimes,
    onSteps,
    onRestore,
    onPortraits,
    retry,
  ]);
  // A compacted journal can lose the exact roll id. Only skip revisions
  // explicitly acknowledged through their last scene, never merely fetched.
  const exact = steps.findIndex((s) => s.id === cursor || (cursor && s.rollIds?.includes(cursor)));
  let index = exact + 1;
  if (exact < 0 && acknowledged.current > 0) {
    while (index < steps.length && (steps[index].commandRevision ?? Infinity) <= acknowledged.current) index++;
  }
  const step = steps[index];
  const reached = useSyncExternalStore(motion?.subscribe ?? idle, motion?.atRoll ?? ready, ready);
  useEffect(() => {
    if (loadedRevision !== null) motion?.syncRolls(loadedRevision,step?.movementRevision);
  },[motion,loadedRevision,step?.id,step?.movementRevision]);
  useEffect(() => {
    if (step) setReplay(null);
  }, [step]);
  useEffect(() => {
    if (side && !failed && !step && loadedRevision === revision && revision !== undefined)
      onComplete?.(revision);
  }, [side, failed, step, loadedRevision, revision, onComplete]);
  if (!side) return null;
  if (failed)
    return (
      <button onClick={() => setRetry((r) => r + 1)}>Recharger les jets</button>
    );
  if (motion && (reached === undefined || reached !== step?.movementRevision)) return null;
  if (!step && replay !== null && steps[replay]) {
    return (
      <Scene
        soundPack={state.soundPack}
        key={"review-" + steps[replay].id}
        step={steps[replay]}
        index={replay}
        total={steps.length}
        previous={replay > 0 ? () => setReplay(replay - 1) : undefined}
        next={() => setReplay(replay + 1 < steps.length ? replay + 1 : null)}
        exitReplay={() => setReplay(null)}
      />
    );
  }
  const highlights = asyncReturn && recap && recap.revision === revision && !motion
    ? <AwayReplay steps={steps} state={state} key={revision} recap={recap} dismiss={() => setRecap(undefined)} /> : null;
  if (!step)
    return <div className="flex flex-col items-center gap-1">{highlights}{steps.length ? (
      <button
        data-rolls-complete={loadedRevision}
        className="block mx-auto py-2 text-sm font-bold text-slate-700"
        onClick={() => setReplay(0)}
      >
        Revoir les jets ({steps.length})
      </button>
    ) : null}</div>;
  return (
    <Scene
      soundPack={state.soundPack}
      choiceState={state}
      highlights={highlights}
      key={step.id}
      busy={busy}
      chooseDie={loadedRevision === (revision ?? 0) && index === steps.length - 1 ? chooseDie : undefined}
      step={step}
      index={index}
      total={steps.length}
      next={() => {
        setCursor(step.id);
        try {
          localStorage.setItem(key, step.id);
          if (step.commandRevision && step.commandRevision !== steps[index+1]?.commandRevision) {
            acknowledged.current = step.commandRevision;
            localStorage.setItem(key + ":ack", String(step.commandRevision));
          }
        } catch {
          /* session only */
        }
      }}
    />
  );
}
