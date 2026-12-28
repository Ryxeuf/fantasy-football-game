import { expect, it } from "vitest";
import type { MovementRoute } from "@bb/game-engine";
import { blitzApproach } from "./blitz-approach";
const target = { x: 4, y: 1 };
const safe: MovementRoute = {
  steps: [1, 2, 3].map((x) => ({ x, y: 1, rolls: [] })),
  chance: 1,
};
const quick: MovementRoute = {
  steps: [2, 3].map((x) => ({
    x,
    y: 2,
    rolls: [{ kind: "Esquive", target: 4 }],
  })),
  chance: 0.25,
};
it("offers the safest or fastest adjacent approach", () => {
  expect(blitzApproach([quick, safe], target, false)).toBe(safe);
  expect(blitzApproach([safe, quick], target, true)).toBe(quick);
});
it("never promises contact beyond a pickup or outside reach", () => {
  expect(blitzApproach([safe], { x: 5, y: 1 }, true)).toBeUndefined();
  expect(
    blitzApproach(
      [
        {
          steps: [{ x: 3, y: 1, rolls: [{ kind: "Ramassage", target: 3 }] }],
          chance: 2 / 3,
        },
      ],
      target,
      false,
    ),
  ).toBeUndefined();
});

it("breaks equal odds by saving movement and ignores the target square", () => {
  const shorter = { ...quick, chance: 1 };
  const occupied = { steps: [{ ...target, rolls: [] }], chance: 1 };
  expect(blitzApproach([safe, shorter, occupied], target, false)).toBe(shorter);
});
