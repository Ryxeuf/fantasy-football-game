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

it("reserves the final point, including available sprints, before a blitz block", () => {
  const player = makePlayer({ pm: 3 });
  const state = baseState([player], { ball: { x: 15, y: 7 } });
  const first = [{ x: 6, y: 5 }];
  const routes = movementRoutes(state, player, first, "safe", undefined, true);
  expect(routes.has("7,5")).toBe(true);
  expect(routes.has("8,5")).toBe(true);
  expect(routes.get("9,5")?.steps.at(-1)?.rolls).toContainEqual({ kind: "Sprint", target: 2 });
  expect(routes.has("10,5")).toBe(false);
  expect(movementRoutes(state, player, first, "safe").has("8,5")).toBe(true);
});

it.each(["safe", "short", "manual"] as const)("keeps chosen steps in %s, including blitz contact", (mode) => {
  const player = makePlayer({ pm: 6, pos: { x: 5, y: 5 } });
  const state = baseState([player], { ball: { x: 15, y: 7 } });
  const first = [{ x: 6, y: 6 }, { x: 6, y: 5 }];
  const prefix = { steps: [6, 7, 8, 9].map(x => ({ x, y: 6, rolls: [] })), chance: 1 };
  for (const blitz of [false, true]) {
    const paths = movementRoutes(state, player, first, mode, prefix, blitz);
    expect(paths.get("10,5")?.steps).toEqual([...prefix.steps, { x: 10, y: 5, rolls: [] }]);
    expect(paths.has("8,6")).toBe(false);
    if (blitz && mode === "manual") expect(paths.has("11,5")).toBe(false);
  }
  expect(prefix.steps).toHaveLength(4);
});

it("extends an explicit pickup waypoint except when securing the ball", () => {
  const player = makePlayer({ pm: 5, pos: { x: 5, y: 5 } });
  const ball = { x: 6, y: 5 };
  const state = baseState([player], { ball });
  const first = movementRoutes(state, player, [ball], "short");
  expect(first.has("7,5")).toBe(false);
  const pickup = first.get("6,5")!;
  const route = movementRoutes(state, player, [ball], "manual", pickup).get("7,5");
  expect(route?.steps.flatMap(s => s.rolls.map(r => r.kind))).toEqual(["Ramassage"]);
  expect(movementRoutes({ ...state, secureBallPlayerId: player.id }, player, [ball], "manual", pickup).size).toBe(0);
});

it("forecasts a 2+ pickup only for the player securing the ball", () => {
  const player = makePlayer({ ag: 4, pm: 2, pos: { x: 5, y: 5 } });
  const ball = { x: 6, y: 5 };
  const state = baseState([player], { ball, secureBallPlayerId: player.id });
  const path = movementRoutes(state, player, [ball], "manual").get("6,5");
  expect(path?.steps[0].rolls).toEqual([{ kind: "Ramassage", target: 2 }]);
  expect(path?.chance).toBeCloseTo(5 / 6);
});
