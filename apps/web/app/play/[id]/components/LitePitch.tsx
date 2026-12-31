import { TacticalMarks, type Tactics } from "./TacticalMarks";
import { ThrowLine, type ThrowInfo } from "./ThrowPreview";
import { PassLine, type PassInfo } from "./PassPreview";
import { PushMarks } from "./PushMarks";
import type { Projection } from "../utils/push-preview";
import type { MovementRoute } from "@bb/game-engine";
import { pitchPaint } from "./pitchPalette";
import { PlayerDetails, TeamDugout, pieceStatus, tokenColor } from "@bb/ui";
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
  private host: HTMLDivElement | null = null;
  private lost = () => this.setState({failed:true});
  componentDidMount() {
    this.host?.addEventListener("webglcontextlost", this.lost, true);
  }
  componentWillUnmount() {
    this.host?.removeEventListener("webglcontextlost", this.lost, true);
  }
  render() {
    return <div className="min-w-0 w-full" ref={node=>{this.host=node}}>
      {this.state.failed ? <>
        <p role="status" className="rounded-t-lg bg-amber-100 px-3 py-2 text-sm text-amber-950">
          Affichage graphique indisponible. Le terrain simplifié est actif.
          <button type="button" className="ml-2 min-h-11 underline" onClick={()=>this.setState({failed:false})}>Réessayer</button>
        </p>
        {this.props.fallback}
      </> : this.props.children}
    </div>;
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
      className="mx-auto max-w-2xl min-w-0 w-full rounded-xl bg-slate-950 p-2 text-white"
      aria-label="Terrain simplifié"
      data-testid="lite-pitch"
    >
      <div className="flex items-center justify-between gap-2 p-2 text-sm">
        <span className="min-w-0 truncate text-red-300">A · {state.teamNames.teamA}</span>
        <strong className="shrink-0">
          {state.score.teamA} – {state.score.teamB}
        </strong>
        <span className="min-w-0 truncate text-blue-300">B · {state.teamNames.teamB}</span>
      </div>
      {(["teamA","teamB"] as const).map(side=>state.dugouts?.[side] && (
        <details key={side} className="min-w-0 border-t border-slate-700">
          <summary className="cursor-pointer truncate px-2 py-3 text-sm">Fosse {side==="teamA"?"A":"B"} · {state.teamNames[side]}</summary>
          <TeamDugout dugout={state.dugouts[side]} allPlayers={state.players}
            teamName={state.teamNames[side]} placedPlayers={state.preMatch?.placedPlayers}
            isSetupPhase={state.preMatch?.phase==="setup"}
            onPlayerClick={id=>{setFocus(id);setShow(false);player(id)}}/>
        </details>
      ))}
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
          className="relative grid w-full min-w-0 gap-px bg-emerald-950"
          style={{
            gridTemplateColumns: "repeat(" + state.height + ",minmax(0,1fr))",
          }}
        >
          {(throwInfo || passInfo || preview || tactics) && <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${state.height*10} ${state.width*10}`}>{tactics && <TacticalMarks info={tactics}/>}{throwInfo && <ThrowLine info={throwInfo}/>}{passInfo && <PassLine info={passInfo}/>}{preview && <PushMarks preview={preview}/>}</svg>}
          {Array.from({ length: state.width * state.height }, (_, i) => {
            const x = Math.floor(i / state.height),
              y = i % state.height;
            const p = occupants.get(i);
            const status = p && pieceStatus(state,p);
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
                  status?.description,
                  ball && "Ballon",
                  order.has(i) && ("Pas " + order.get(i)?.step + (order.get(i)?.risk ? " avec jet" : "")),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className={
                  "relative grid min-w-0 aspect-square place-items-center text-xs font-bold " +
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
                  <span style={{...travel,backgroundColor:tokenColor(state,p),textShadow:"0 1px 2px black, 0 0 3px black"}} data-moving-player={movingHere ? p.id : undefined}
                    data-moving-cell={movingHere ? [moving.x,moving.y].join(",") : undefined}
                    className={
                      "absolute inset-0 grid place-items-center border-2 text-white " +
                      (p.team === "A" ? "rounded-full border-red-300" : "rounded-md border-blue-300") +
                      (active ? " ring-2 ring-inset ring-yellow-300" : "") +
                      (status?.done ? " brightness-75" : "")
                    }
                  >
                    {status?.mark || p.number}
                    {status?.available && !status.mark && <span className="absolute -left-0.5 top-1/4 h-1/2 w-1 rounded bg-emerald-300" />}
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
      <p className="p-2 text-xs text-white">A rond · B carré · Vert disponible · ✓ Déjà activé · ↓ À terre · Mouvement pour se relever (3 PM, gratuit avec Rétablissement). Zz Sonné · activation impossible.</p>
    </section>
  );
}
