import { expect, it } from "vitest";
import { makePlayer, baseState } from "../__tests__/helpers";
import { movementRoutes } from "./movement-planner";

it("respects occupied cells, first-step legality, rush budget and loose ball", () => {
  const player = makePlayer({ pm: 1, gfiUsed: 1, pos: { x: 5, y: 5 } });
  const blocker = makePlayer({ id: "A2", pos: { x: 7, y: 5 } });
  const ball = { x: 7, y: 6 };
  const state = baseState([player, blocker], { ball });
  const first = [{ x: 6, y: 5 }];
  const routes = movementRoutes(state, player, first, "safe");
  expect(routes.has("7,5")).toBe(false);
  expect(routes.has("8,5")).toBe(false);
  expect(routes.get("7,6")?.steps[1].rolls.map((r) => r.kind)).toEqual([
    "Sprint",
    "Ramassage",
  ]);
  expect(movementRoutes(state, player, [], "safe").size).toBe(0);
  expect(movementRoutes(state, player, first, "manual").size).toBe(1);
});

it("reserves the final regular point before a blitz block", () => {
  const player = makePlayer({ pm: 3 });
  const state = baseState([player], { ball: { x: 15, y: 7 } });
  const first = [{ x: 6, y: 5 }];
  const routes = movementRoutes(state, player, first, "safe", undefined, true);
  expect(routes.has("7,5")).toBe(true);
  expect(routes.has("8,5")).toBe(false);
  expect(movementRoutes(state, player, first, "safe").has("8,5")).toBe(true);
});
