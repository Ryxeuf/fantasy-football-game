import { expect, it } from "vitest";
import { routeSummary } from "./route-summary";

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
