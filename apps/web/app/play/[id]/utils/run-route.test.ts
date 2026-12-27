import { expect, it, vi } from "vitest";
import type { ExtendedGameState } from "@bb/game-engine";
import { runRoute } from "./run-route";
const initial = {
  currentPlayer: "A",
  turn: 1,
  half: 1,
  gamePhase: "playing",
  playerActions: { a: "MOVE" },
} as unknown as ExtendedGameState;
const steps = [
  { x: 1, y: 0 },
  { x: 2, y: 0 },
];
const ack = (pos: (typeof steps)[number], n: number) => ({
  success: true,
  isMyTurn: true,
  gameState: {
    ...initial,
    players: [{ id: "a", pos }],
    commandRevision: n + 1,
  },
});
it("waits for each committed revision", async () => {
  const send = vi.fn(async (p: (typeof steps)[number], n: number) => ack(p, n));
  const accept = vi.fn();
  await runRoute(initial, "a", steps, send, accept, () => true);
  expect(send.mock.calls).toEqual([
    [steps[0], 0],
    [steps[1], 1],
  ]);
  expect(accept).toHaveBeenCalledTimes(2);
});
it.each([
  { pendingReroll: {} },
  { asyncDecision: { coach: "B" } },
  { isTurnover: true },
  { turn: 2 },
  { commandRevision: 4 },
  { gamePhase: "post-td" },
])("stops after %o", async (change) => {
  const first = ack(steps[0], 0);
  const send = vi.fn(async () => ({
    ...first,
    gameState: { ...first.gameState, ...change },
  }));
  await runRoute(initial, "a", steps, send, vi.fn(), () => true);
  expect(send).toHaveBeenCalledTimes(1);
});
it("never resends after an uncertain response", async () => {
  const send = vi.fn(async () => ({ success: false, error: "timeout" }));
  expect(await runRoute(initial, "a", steps, send, vi.fn(), () => true)).toBe(
    "timeout",
  );
  expect(send).toHaveBeenCalledTimes(1);
});

it("ignores an acknowledgement after leaving the match", async () => {
  let active = true;
  const accept = vi.fn();
  const send = vi.fn(async () => {
    active = false;
    return ack(steps[0], 0);
  });
  await runRoute(initial, "a", steps, send, accept, () => active);
  expect(send).toHaveBeenCalledTimes(1);
  expect(accept).not.toHaveBeenCalled();
});
