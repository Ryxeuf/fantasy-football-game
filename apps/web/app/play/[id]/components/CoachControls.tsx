import {
  placePlayerInSetup,
  type ExtendedGameState,
  type Move,
} from "@bb/game-engine";
import { useState } from "react";

export function formation(
  state: ExtendedGameState,
  side: "A" | "B",
  deep: boolean,
) {
  const pre = state.preMatch;
  if (pre?.phase !== "setup" || pre.currentCoach !== side) return null;
  const squad = state.players
    .filter((p) => p.team === side && (!p.state || p.state === "active"))
    .slice(0, 11);
  let draft: ExtendedGameState = {
    ...state,
    preMatch: { ...pre, placedPlayers: [] },
    players: state.players.map((p) =>
      p.team === side ? { ...p, pos: { x: -1, y: -1 } } : p,
    ),
  };
  const rows = [6, 7, 8, 2, 12, 4, 10, 5, 9, 6, 8];
  for (const [i, player] of squad.entries()) {
    const x = i < 3 ? 12 : i < 7 ? (deep ? 8 : 10) : deep ? 4 : 7;
    const result = placePlayerInSetup(draft, player.id, {
      x: side === "A" ? x : 25 - x,
      y: rows[i],
    });
    if (!result.success) return null;
    draft = result.state;
  }
  return draft;
}

const labels = {
  MOVE: "Déplacement",
  BLOCK: "Blocage",
  BLITZ: "Blitz",
  PASS: "Passe",
  HANDOFF: "Transmission",
  STAND_UP: "Se relever",
  END_PLAYER_TURN: "Fin d’activation",
};
const button =
  "rounded-lg border border-slate-500 px-3 py-2 text-sm hover:bg-slate-700 disabled:opacity-50";
export function CoachControls({
  state,
  moves,
  select,
  play,
  busy,
}: {
  state: ExtendedGameState;
  moves: Move[];
  select: (id: string) => void;
  play: (move: Move) => Promise<void>;
  busy: boolean;
}) {
  const [choice, setChoice] = useState<Move | null>(null);
  const players = state.players.filter(
    (p) => p.team === state.currentPlayer && p.pos.x >= 0,
  );
  const player = players.find((p) => p.id === state.selectedPlayerId);
  const available = moves.filter(
    (m) => "playerId" in m && m.playerId === player?.id && m.type in labels,
  );
  const describe = (m: Move) => {
    const target =
      "targetId" in m && state.players.find((p) => p.id === m.targetId);
    const cell = "to" in m ? " · " + (m.to.x + 1) + ", " + (m.to.y + 1) : "";
    return (
      labels[m.type as keyof typeof labels] +
      (target ? " → #" + target.number : "") +
      cell
    );
  };
  const chosen = available.find(
    (m) => JSON.stringify(m) === JSON.stringify(choice),
  );
  const pickup =
    chosen?.type === "MOVE" &&
    state.ball?.x === chosen.to.x &&
    state.ball?.y === chosen.to.y;
  const marked =
    player &&
    state.players.some(
      (p) =>
        p.team !== player.team &&
        p.pos.x >= 0 &&
        !p.stunned &&
        Math.max(
          Math.abs(p.pos.x - player.pos.x),
          Math.abs(p.pos.y - player.pos.y),
        ) === 1,
    );
  return (
    <section
      aria-label="Commandes du coach"
      className="mx-auto my-2 max-w-3xl space-y-2 rounded-xl bg-slate-950 p-3 text-white"
    >
      <div className="flex items-center justify-between gap-2">
        <strong>
          {player
            ? "#" +
              player.number +
              " · " +
              player.name +
              " · " +
              player.pm +
              " PM"
            : "Choisissez une figurine"}
        </strong>
        {moves.some((m) => m.type === "END_TURN") && (
          <button
            className={button}
            data-testid="coach-end"
            disabled={busy}
            onClick={() => void play({ type: "END_TURN" })}
          >
            Fin du tour
          </button>
        )}
      </div>
      <div className="flex gap-2 overflow-x-auto">
        {players.map((p) => (
          <button
            key={p.id}
            disabled={busy}
            data-testid="coach-player"
            aria-pressed={p.id === player?.id}
            title={p.name}
            className={
              button +
              " shrink-0 aria-pressed:bg-amber-400 aria-pressed:text-slate-950"
            }
            onClick={() => {
              setChoice(null);
              select(p.id);
            }}
          >
            #{p.number}
            {p.hasBall ? " 🏈" : ""}
          </button>
        ))}
      </div>
      <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
        {available.map((m, i) => (
          <button
            key={i}
            className={button}
            disabled={busy}
            data-testid={"action-" + m.type}
            onClick={() => setChoice(m)}
          >
            {describe(m)}
          </button>
        ))}
      </div>
      {chosen && (
        <div className="flex flex-wrap items-center gap-2 text-amber-200">
          <span>
            {describe(chosen)}
            {pickup && " · Ramassage"}
            {chosen.type === "MOVE" && marked && " · Esquive possible"}
            {chosen.type === "MOVE" && player && player.pm <= 0 && " · Sprint"}
            {chosen.type === "PASS" && " · Passe et réception"}
          </span>
          <button
            disabled={busy}
            className={button}
            onClick={() => {
              setChoice(null);
              void play(chosen);
            }}
          >
            Confirmer
          </button>
          <button className={button} onClick={() => setChoice(null)}>
            Annuler
          </button>
        </div>
      )}
    </section>
  );
}
