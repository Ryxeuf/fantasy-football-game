import { it, expect } from "vitest";
import { makeRNG } from "./rng";
import { rollDie, roll2D6 } from "./dice";
it("ne modifie pas le générateur du moteur", () => {
  const a = makeRNG("test"),
    b = makeRNG("test");
  const dice: number[] = [];
  a.observeDie = (value) => dice.push(value);
  expect(rollDie(a, 6, "dodge", "p")).toBe(rollDie(b, 6, "dodge", "p"));
  expect(roll2D6(a)).toBe(roll2D6(b));
  expect(a()).toBe(b());
  expect(dice).toHaveLength(3);
});
