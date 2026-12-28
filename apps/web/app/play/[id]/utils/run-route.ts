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
  steps: Position[],
  send: (path: Position[], expected: number) => Promise<Ack>,
  accept: (state: ExtendedGameState, mine: boolean) => void,
  active: () => boolean,
) {
  if (!active() || !steps.length) return;
  const expected = revision(initial);
  const ack = await send(steps.map(({ x, y }) => ({ x, y })), expected);
  if (!active()) return;
  if (!ack.success || !ack.gameState)
    return ack.error || "Envoi incertain. Vérifie le plateau.";
  const next = ack.gameState as ExtendedGameState;
  const count = revision(next) - expected;
  if (!Number.isSafeInteger(count) || count < 1 || count > steps.length)
    return "Le match a changé. Vérifie le plateau.";
  accept(next, ack.isMyTurn === true);
  if (count < steps.length && ack.isMyTurn && !next.isTurnover &&
      next.gamePhase === "playing" && !next.preMatch &&
      !Object.entries(next).some(([key, value]) =>
        (key === "asyncDecision" || key.startsWith("pending")) && value))
    return "Trajet interrompu. Vérifie le plateau.";
}
