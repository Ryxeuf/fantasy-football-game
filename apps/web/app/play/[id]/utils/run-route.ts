import type { ExtendedGameState, Position } from "@bb/game-engine";

export function revision(s: ExtendedGameState) {
  return (
    (s as ExtendedGameState & { commandRevision?: number }).commandRevision ?? 0
  );
}

type Ack = {
  success: boolean;
  gameState?: unknown;
  error?: string;
  isMyTurn?: boolean;
};

export async function runRoute(
  initial: ExtendedGameState,
  id: string,
  steps: Position[],
  send: (to: Position, expected: number) => Promise<Ack>,
  accept: (state: ExtendedGameState, mine: boolean) => void,
  active: () => boolean,
) {
  let expected = revision(initial);
  for (const { x, y } of steps) {
    if (!active()) return;
    const ack = await send({ x, y }, expected);
    if (!active()) return;
    if (!ack.success || !ack.gameState)
      return ack.error || "Envoi incertain. Vérifie le plateau.";
    const next = ack.gameState as ExtendedGameState;
    expected++;
    if (revision(next) !== expected)
      return "Le match a changé. Vérifie le plateau.";
    accept(next, ack.isMyTurn === true);
    const player = next.players.find((p) => p.id === id);
    if (
      !ack.isMyTurn ||
      next.currentPlayer !== initial.currentPlayer ||
      next.turn !== initial.turn ||
      next.half !== initial.half ||
      next.isTurnover ||
      next.gamePhase !== "playing" ||
      next.preMatch ||
      Object.entries(next).some(
        ([k, v]) => (k === "asyncDecision" || k.startsWith("pending")) && v,
      ) ||
      !player ||
      player.stunned ||
      player.pos.x !== x ||
      player.pos.y !== y ||
      next.playerActions?.[id] !== "MOVE"
    )
      return;
  }
}
