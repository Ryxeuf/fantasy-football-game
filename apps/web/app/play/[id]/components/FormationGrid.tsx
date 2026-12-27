"use client";
import { pitchPaint } from "./pitchPalette";
import {
  placePlayerInSetup,
  type ExtendedGameState,
  type Position,
} from "@bb/game-engine";

interface Props {
  state: ExtendedGameState;
  selected: string | null;
  pick: (id: string) => void;
  place: (pos: Position) => void;
}
export function FormationGrid({ state, selected, pick, place }: Props) {
  const side = state.preMatch.currentCoach;
  const occupied = new Map(
    state.players
      .filter((p) => p.pos.x >= 0)
      .map((p) => [p.pos.x * state.height + p.pos.y, p]),
  );
  const rows = [
    ...new Set(state.preMatch.legalSetupPositions.map((p) => p.x)),
  ].sort((a, b) => (side === "A" ? b - a : a - b));
  return (
    <section
      className="mx-auto max-w-md rounded-xl bg-slate-950 p-1 text-white shadow-xl"
      aria-label="Placement tactile"
    >
      <div className="py-2 text-center text-xs font-bold text-amber-300">
        Ligne d’engagement · 3 joueurs au centre
      </div>
      <div
        className="grid gap-px bg-emerald-950"
        style={{
          gridTemplateColumns: "repeat(" + state.height + ", minmax(0, 1fr))",
        }}
      >
        {rows.flatMap((x, row) =>
          Array.from({ length: state.height }, (_, y) => {
            const player = occupied.get(x * state.height + y);
            const wing = y < 4 || y >= state.height - 4;
            const available =
              !!selected &&
              !player &&
              placePlayerInSetup(state, selected, { x, y }).success;
            const turf = available
              ? "bg-emerald-500"
              : pitchPaint(state.terrainSkin, row, x === 0 || x === state.width - 1);
            return (
              <button
                type="button"
                key={x + "-" + y}
                disabled={!player && !available}
                aria-label={
                  player ? "Déplacer " + player.name : "Case " + x + ", " + y
                }
                onClick={() => (player ? pick(player.id) : place({ x, y }))}
                className={`aspect-square min-w-0 touch-manipulation grid place-items-center text-xs font-bold ${turf} ${!row && !wing ? "border-t-2 border-amber-300" : ""} ${wing ? "brightness-75" : ""}`}
              >
                {player ? (
                  <span
                    className={`grid h-full w-full place-items-center rounded-full border border-white ${selected === player.id ? "bg-amber-300 text-black" : side === "A" ? "bg-red-700" : "bg-blue-700"}`}
                  >
                    {player.number}
                  </span>
                ) : available ? (
                  "·"
                ) : (
                  ""
                )}
              </button>
            );
          }),
        )}
      </div>
      <p className="px-2 py-2 text-center text-xs text-slate-200">
        2 joueurs maximum par aile · Touchez un numéro pour le déplacer
      </p>
    </section>
  );
}
