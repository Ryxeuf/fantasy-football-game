import { TacticalMarks, type Tactics } from "./TacticalMarks";
import { ThrowLine, type ThrowInfo } from "./ThrowPreview";
import { PassLine, type PassInfo } from "./PassPreview";
import { PushMarks } from "./PushMarks";
import type { Projection } from "../utils/push-preview";
import type { MovementRoute } from "@bb/game-engine";
import { pitchPaint } from "./pitchPalette";
import { PlayerDetails } from "@bb/ui";
import { Component, useEffect, useState, type ReactNode } from "react";
import type { ExtendedGameState, Position } from "@bb/game-engine";

export class PitchBoundary extends Component<{
  children: ReactNode;
  fallback: ReactNode;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function LitePitch({
  tactics,
  throwInfo,
  passInfo,
  preview,
  state,
  moving,
  path = [], targets, portraits, resolveSkill,
  selected,
  cell,
  player,
}: {
  tactics?: Tactics;
  throwInfo?: ThrowInfo;
  passInfo?: PassInfo;
  preview?: Projection;
  moving?: Position & {id:string};
  state: ExtendedGameState;
  portraits?: Record<string, string>;
  resolveSkill?: (slug: string) => { name: string; description: string } | null;
  path?: MovementRoute["steps"];
  targets: Position[];
  selected: string | null;
  cell: (p: Position) => void;
  player: (id: string) => void;
}) {
  const [focus, setFocus] = useState(selected);
  const [show, setShow] = useState(false);
  useEffect(() => { setFocus(selected); setShow(false); }, [selected, state.currentPlayer]);
  const inspected = state.players.find(p => p.id === focus);
  const key = ({ x, y }: Position) => x * state.height + y;
  const occupants = new Map(
    state.players.filter((p) => p.pos.x >= 0).map((p) => [key(p.pos), p]),
  );
  const order = new Map(path.map((p,i)=>[key(p),{step:i+1,risk:p.rolls.length>0}]));
  const legal = new Set(targets.map(key));
  return (
    <section
      className="w-full rounded-xl bg-slate-950 p-2 text-white"
      aria-label="Terrain simplifié"
      data-testid="lite-pitch"
    >
      <div className="flex items-center justify-between gap-2 p-2 text-sm">
        <span className="text-red-300">A · {state.teamNames.teamA}</span>
        <strong>
          {state.score.teamA} – {state.score.teamB}
        </strong>
        <span className="text-blue-300">B · {state.teamNames.teamB}</span>
      </div>
      {inspected && !state.preMatch && (
        <button type="button" className="mb-2 rounded-full bg-amber-300 px-3 py-2 text-sm text-slate-950"
          onClick={() => setShow(true)}>#{inspected.number} · {inspected.name} · Fiche</button>
      )}
      {inspected && show && <PlayerDetails player={inspected} ruleset={state.ruleset}
        resolveSkill={resolveSkill} portrait={portraits?.[inspected.id + ":" + inspected.position]}
        roster={inspected.team === "A" ? state.teamRosters?.teamA : state.teamRosters?.teamB}
        onClose={() => setShow(false)} />}
      <div className="overflow-auto">
        <div
          className="relative grid min-w-[345px] gap-px bg-emerald-950"
          style={{
            gridTemplateColumns: "repeat(" + state.height + ",minmax(0,1fr))",
          }}
        >
          {(throwInfo || passInfo || preview || tactics) && <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${state.height*10} ${state.width*10}`}>{tactics && <TacticalMarks info={tactics}/>}{throwInfo && <ThrowLine info={throwInfo}/>}{passInfo && <PassLine info={passInfo}/>}{preview && <PushMarks preview={preview}/>}</svg>}
          {Array.from({ length: state.width * state.height }, (_, i) => {
            const x = Math.floor(i / state.height),
              y = i % state.height;
            const p = occupants.get(i);
            const ball = p?.hasBall || (state.ball && key(state.ball) === i);
            const active = p && p.id === focus;
            const movingHere = moving && p?.id === moving.id;
            const travel = movingHere ? { transform:
              `translate(calc(${moving.y-y} * (100% + 1px)), calc(${moving.x-x} * (100% + 1px)))`,
              zIndex: 12, pointerEvents:"none" as const } : undefined;
            return (
              <button
                key={i}
                type="button"
                aria-label={[
                  "Case " + (x + 1) + ", " + (y + 1),
                  p && p.team + " #" + p.number + " " + p.name,
                  p?.stunned && (p.state === "stunned" ? "Sonné" : "À terre"),
                  ball && "Ballon",
                  order.has(i) && ("Pas " + order.get(i)?.step + (order.get(i)?.risk ? " avec jet" : "")),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className={
                  "relative grid aspect-square place-items-center text-xs font-bold " +
                  (legal.has(i)
                    ? "bg-emerald-500"
                    : pitchPaint(state.terrainSkin, x, x === 0 || x === state.width - 1)) +
                  (x === state.width / 2 ? " border-t-2 border-white" : "")
                }
                onClick={() => {
                  setFocus(p?.id ?? null);
                  setShow(false);
                  if (p && state.preMatch?.phase !== "kickoff-sequence") player(p.id);
                  else cell({ x, y });
                }}
              >
                {order.has(i) && <span className={"absolute z-10 px-1 " + (order.get(i)?.risk ? "rounded-sm bg-rose-800 text-white" : "rounded-full bg-amber-300 text-slate-950")}>{order.get(i)?.step}</span>}
                {p && (
                  <span style={travel} data-moving-player={movingHere ? p.id : undefined}
                    data-moving-cell={movingHere ? [moving.x,moving.y].join(",") : undefined}
                    className={
                      "grid h-full w-full place-items-center rounded-full border " +
                      (p.team === "A" ? "bg-red-800" : "bg-blue-800") +
                      (active ? " ring-2 ring-inset ring-yellow-300" : "") +
                      (p.stunned ? " opacity-60" : "")
                    }
                  >
                    {p.stunned ? (p.state === "stunned" ? "Zz" : "↓") : p.number}
                    {movingHere && ball && <span className="absolute right-0 top-0 h-3 w-2 rotate-45 rounded-full border border-white bg-orange-400" />}
                  </span>
                )}
                {ball && !movingHere && (
                  <span className="absolute right-0 top-0 h-3 w-2 rotate-45 rounded-full border border-white bg-orange-400" />
                )}
              </button>
            );
          })}
        </div>
      </div>
      <p className="p-2 text-xs text-white">↓ À terre · Mouvement pour se relever (3 PM, gratuit avec Rétablissement). Zz Sonné · activation impossible.</p>
    </section>
  );
}
