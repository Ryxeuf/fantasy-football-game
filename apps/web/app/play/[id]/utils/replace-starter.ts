import { placePlayerInSetup, type ExtendedGameState } from "@bb/game-engine";

export function replaceStarter(
  state: ExtendedGameState,
  side: "A" | "B",
  incoming: string,
  outgoing: string,
) {
  const pre = state.preMatch;
  if (pre?.phase !== "setup" || pre.currentCoach !== side) return null;
  const eligible = state.players.filter(
    (p) => p.team === side && (!p.state || p.state === "active"),
  );
  const starter = eligible.find((p) => p.id === outgoing && p.pos.x >= 0);
  if (!starter || starter.isCaptain || !pre.placedPlayers.includes(outgoing)) return null;
  if (!eligible.some((p) => p.id === incoming && p.pos.x < 0)) return null;
  if (pre.placedPlayers.includes(incoming)) return null;

  const result = placePlayerInSetup(
    {
      ...state,
      players: state.players.map((p) =>
        p.id === outgoing ? { ...p, pos: { x: -1, y: -1 } } : p,
      ),
      preMatch: {
        ...pre,
        placedPlayers: pre.placedPlayers.filter((id) => id !== outgoing),
      },
    },
    incoming,
    starter.pos,
  );
  return result.success ? result.state : null;
}
