import { expect, it } from "vitest";
import { routeSummary, routeRisks } from "./route-summary";

it("keeps all rolls on the same step and uses one-based board coordinates", () => {
  expect(
    routeSummary({
      chance: 0.003,
      steps: [
        { x: 1, y: 1, rolls: [] },
        {
          x: 2,
          y: 1,
          rolls: [
            { kind: "Esquive", target: 3 },
            { kind: "Sprint", target: 2 },
          ],
        },
      ],
    }),
  ).toEqual({
    chance: "< 1",
    tests: [
      { step: 2, square: "3, 2", label: "Esquive 3+" },
      { step: 2, square: "3, 2", label: "Sprint 2+" },
    ],
  });
});
it("distinguishes a clear path from a rounded probability", () => {
  expect(
    routeSummary({ chance: 1, steps: [{ x: 0, y: 0, rolls: [] }] }),
  ).toEqual({ chance: "100", tests: [] });
});

it("combines rolls per square before accumulating success across the route", () => {
  expect(
    routeRisks({
      chance: 5 / 18,
      steps: [
        { x: 2, y: 1, rolls: [{ kind: "Esquive", target: 3 }] },
        { x: 3, y: 1, rolls: [] },
        {
          x: 4,
          y: 1,
          rolls: [
            { kind: "Sprint", target: 2 },
            { kind: "Ramassage", target: 4 },
          ],
        },
      ],
    }),
  ).toMatchObject([
    { step: 1, risk: "33", cumulative: "67" },
    {
      step: 3,
      risk: "58",
      cumulative: "28",
      rolls: "Sprint 2+ · Ramassage 4+",
    },
  ]);
});
