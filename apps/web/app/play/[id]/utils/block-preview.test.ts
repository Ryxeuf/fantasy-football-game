import { expect, it } from "vitest";
import type { ExtendedGameState, Move } from "@bb/game-engine";
import { blockPreview } from "./block-preview";

const player = (id: string, team: "A" | "B", x: number) => ({
  id, team, pos: { x, y: 5 }, skills: [], st: 3, pm: 0, state: "active",
});
const a = player("a", "A", 5);
const b = player("b", "B", 6);
const board = (...players: (typeof a)[]) =>
  ({ players, currentPlayer: "A" }) as unknown as ExtendedGameState;
const move = { type: "BLOCK", playerId: "a", targetId: "b" } as Move;

it("shows one die without implying a choice", () => {
  expect(blockPreview(board(a, b), move)).toBe("Force 3 (+0) contre 3 (+0) · 1 dé");
});
it("counts a stationary assist on either side", () => {
  expect(blockPreview(board(a, b, player("c", "A", 7)), move)).toContain(
    "3 (+1) contre 3 (+0) · 2 dés · Tu choisis",
  );
  expect(blockPreview(board(a, b, player("d", "B", 4)), move)).toContain(
    "3 (+0) contre 3 (+1) · 2 dés · L’adversaire choisit",
  );
});
it("ignores absent choices, missing targets and distant approaches", () => {
  expect(blockPreview(board(a, b))).toBeUndefined();
  expect(blockPreview(board(a), move)).toBeUndefined();
  expect(blockPreview(board(a, player("b", "B", 8)), move)).toBeUndefined();
});
