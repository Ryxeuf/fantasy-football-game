import { expect, it } from "vitest";
import { searchRoutes } from "./route-search";

const start = { x: 0, y: 0 };
const paths = (short: boolean) =>
  searchRoutes(
    start,
    3,
    short,
    (_, p) =>
      p.x < 0 || p.y < 0 || p.y > 1 || p.x > 2
        ? null
        : p.x === 1 && p.y === 0
          ? [{ kind: "Esquive", target: 4 }]
          : [],
    (p) => p.y === 1 && p.x === 1,
  );
it("respects terminal squares even when they offer a safer shortcut", () => {
  expect(paths(false).get("2,0")?.chance).toBe(0.5);
  expect(paths(false).has("0,0")).toBe(false);
  expect(paths(true).get("2,0")?.steps).toHaveLength(2);
  expect(paths(false).has("1,1")).toBe(true);
});
it("balances probability against distance without discarding short prefixes", () => {
  const solve = (short: boolean) =>
    searchRoutes(
      start,
      4,
      short,
      (_, p) =>
        p.x < 0 || p.y < 0 || p.y > 2 || p.x > 4
          ? null
          : p.x === 1 && p.y < 2
            ? [{ kind: "Sprint", target: 2 }]
            : [],
      () => false,
    );
  expect(solve(false).get("2,0")?.chance).toBe(1);
  expect(solve(true).get("2,0")?.chance).toBeCloseTo(5 / 6);
  expect(solve(false).get("4,0")?.steps).toHaveLength(4);
});
