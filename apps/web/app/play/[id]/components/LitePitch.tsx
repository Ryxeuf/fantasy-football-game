import { Component, type ReactNode } from "react";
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
  state,
  targets,
  selected,
  cell,
  player,
}: {
  state: ExtendedGameState;
  targets: Position[];
  selected: string | null;
  cell: (p: Position) => void;
  player: (id: string) => void;
}) {
  const key = ({ x, y }: Position) => x * state.height + y;
  const occupants = new Map(
    state.players.filter((p) => p.pos.x >= 0).map((p) => [key(p.pos), p]),
  );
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
      <div className="overflow-auto">
        <div
          className="grid min-w-[345px] gap-px bg-emerald-950"
          style={{
            gridTemplateColumns: "repeat(" + state.height + ",minmax(0,1fr))",
          }}
        >
          {Array.from({ length: state.width * state.height }, (_, i) => {
            const x = Math.floor(i / state.height),
              y = i % state.height;
            const p = occupants.get(i);
            const ball = p?.hasBall || (state.ball && key(state.ball) === i);
            const active = p && p.id === selected;
            return (
              <button
                key={i}
                type="button"
                aria-label={[
                  "Case " + (x + 1) + ", " + (y + 1),
                  p && p.team + " #" + p.number + " " + p.name,
                  p?.stunned && (p.state === "stunned" ? "Sonné" : "À terre"),
                  ball && "Ballon",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className={
                  "relative grid aspect-square place-items-center text-xs font-bold " +
                  (legal.has(i)
                    ? "bg-emerald-500"
                    : x === 0 || x === state.width - 1
                      ? "bg-slate-700"
                      : x % 2
                        ? "bg-emerald-800"
                        : "bg-emerald-900") +
                  (x === state.width / 2 ? " border-t-2 border-white" : "")
                }
                onClick={() =>
                  p && state.preMatch?.phase !== "kickoff-sequence"
                    ? player(p.id)
                    : cell({ x, y })
                }
              >
                {p && (
                  <span
                    className={
                      "grid h-full w-full place-items-center rounded-full border " +
                      (p.team === "A" ? "bg-red-800" : "bg-blue-800") +
                      (active ? " ring-2 ring-inset ring-yellow-300" : "") +
                      (p.stunned ? " opacity-60" : "")
                    }
                  >
                    {p.stunned ? (p.state === "stunned" ? "Zz" : "↓") : p.number}
                  </span>
                )}
                {ball && (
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
