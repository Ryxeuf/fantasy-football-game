import { expect, it } from "vitest";
import type { ExtendedGameState, Move } from "@bb/game-engine";
import { blockPreview, blockForecast } from "./block-preview";

const player = (id: string, team: "A" | "B", x: number) => ({
  id,
  team,
  pos: { x, y: 5 },
  skills: [],
  st: 3,
  pm: 0,
  state: "active",
});
const a = player("a", "A", 5);
const b = player("b", "B", 6);
const board = (...players: (typeof a)[]) =>
  ({
    players: players.map((p) => ({ ...p })),
    currentPlayer: "A",
    width: 26,
    height: 15,
  }) as unknown as ExtendedGameState;
const move = { type: "BLOCK", playerId: "a", targetId: "b" } as Move;

it("shows one die without implying a choice", () => {
  expect(blockPreview(board(a, b), move)).toBe(
    "Force 3 (+0) contre 3 (+0) · 1 dé",
  );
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

it("accounts for the chooser and the two push faces", () => {
  const ordinary = blockForecast(board(a, b), move)!;
  expect(ordinary.success).toBeCloseTo(2 / 6);
  expect(ordinary.risk).toBeCloseTo(2 / 6);
  const own = blockForecast(board({ ...a, st: 4 }, b), move)!;
  expect(own.success).toBeCloseTo(1 - (4 / 6) ** 2);
  expect(own.risk).toBeCloseTo((2 / 6) ** 2);
  const against = blockForecast(board(a, { ...b, st: 6 }), move)!;
  expect(against.success).toBeCloseTo((2 / 6) ** 3);
  expect(against.risk).toBeCloseTo(1 - (4 / 6) ** 3);
});

it("applies Block and Tackle against Dodge, and shows the right assistants", () => {
  const state = board(a, b, player("helper", "A", 7));
  state.players[0].skills = ["block"];
  state.players[1].skills = ["dodge"];
  const before = blockForecast(state, move)!;
  expect(before.offensive.map((p) => p.id)).toEqual(["helper"]);
  expect(before.success).toBeCloseTo(1 - (4 / 6) ** 2);
  expect(before.risk).toBeCloseTo(1 / 36);
  state.players[0].skills.push("tackle");
  const after = blockForecast(state, move)!;
  expect(after.tackle).toBe(true);
  expect(after.success).toBeCloseTo(0.75);
});

it("projects Horns and defensive assists at contact without changing the route or board", () => {
  const state = board(a, player("b", "B", 9), player("support", "B", 7));
  state.players[0].skills = ["horns"];
  const original = JSON.stringify(state);
  const projected = blockForecast(state, move, { x: 8, y: 5 })!;
  expect(projected.defensive.map((p) => p.id)).toEqual(["support"]);
  expect(projected.attack).toBe(4);
  expect(projected.defend).toBe(4);
  expect(projected.summary).toContain("1 dé");
  expect(JSON.stringify(state)).toBe(original);
});

it("weights Dauntless outcomes without rolling", () => {
  const state = board(a, { ...b, st: 6 });
  state.players[0].skills = ["dauntless"];
  const info = blockForecast(state, move)!;
  expect(info.dauntless?.chance).toBeCloseTo(4 / 6);
  expect(info.success).toBeCloseTo(((4 / 6) * 2) / 6 + (2 / 6) * (2 / 6) ** 3);
});

it("distinguishes marked helpers from active Guard", () => {
  const helper = player("c", "A", 7),
    marker = player("d", "B", 8);
  const state = board(a, b, helper, marker);
  expect(blockForecast(state, move)?.marked.map((p) => p.id)).toEqual(["c"]);
  state.players[2].skills = ["guard"];
  const info = blockForecast(state, move)!;
  expect(info.marked).toEqual([]);
  expect(info.offensive.map((p) => p.id)).toEqual(["c"]);
  expect(info.pushes.map((p) => p.y).sort()).toEqual([4, 6]);
});

it("shows chain pushes only without free squares and flags a surf", () => {
  const occupied = [4, 5, 6].map((y) => ({
    ...player(String(y), "B", 7),
    pos: { x: 7, y },
  }));
  const info = blockForecast(board(a, b, ...occupied), move)!;
  expect(info.pushes).toHaveLength(3);
  expect(info.pushes.every((p) => p.chain)).toBe(true);
  expect(
    blockForecast(board(player("a", "A", 24), player("b", "B", 25)), move)
      ?.pushes,
  ).toEqual([{ x: 26, y: 5, crowd: true, chain: false }]);
});

it("rerolls Both Down with Brawler only on a standing block", () => {
  const state = board(a, b);
  state.players[0].skills = ["brawler"];
  const odds = blockForecast(state, move)!;
  expect(odds.retry?.risk).toBeCloseTo(1 / 6 + ((1 / 6) * 2) / 6);
  expect(odds.retry?.success).toBeCloseTo(2 / 6 + ((1 / 6) * 2) / 6);
  state.declaredBlitzId = a.id;
  expect(blockForecast(state, move)?.retry).toBeUndefined();
});
it("uses Pro on one die and never grants a team reroll on block dice", () => {
  const state = board(a, b);
  state.players[0].skills = ["pro"];
  state.teamRerolls = { teamA: 1, teamB: 0 };
  expect(blockForecast(state, move)?.retry?.risk).toBeCloseTo(
    (1 / 3) * (1 - ((4 / 6) * 2) / 3),
  );
  state.players[0].usedRerollSkills = ["pro"];
  expect(blockForecast(state, move)?.retry).toBeUndefined();
});
