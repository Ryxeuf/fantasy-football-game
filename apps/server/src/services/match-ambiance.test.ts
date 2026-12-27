import { expect, it } from "vitest";
import { matchAmbiance, matchHistory, ambianceSchema } from "./match-ambiance";

it("applique les options communes sans exposer de secrets", () => {
  const options = {
    terrainSkin: "goat",
    soundPack: "stadium",
    musicEnabled: false,
  };
  expect(
    matchAmbiance([
      { payload: { type: "match-options", ...options, seed: "hidden" } },
    ]),
  ).toEqual(options);
  expect(
    ambianceSchema.safeParse({ ...options, soundPack: "other" }).success,
  ).toBe(false);
  expect(ambianceSchema.safeParse({ ...options, seed: "forged" }).success).toBe(
    false,
  );
});

it("restitue les dés et les entrées au-delà de la fenêtre glissante sans rejouer les anciennes", () => {
  const rows = [
    ["a", "b"],
    ["a", "b", "b"],
    ["b", "b", "c"],
  ].map((ids, number) => ({
    number,
    createdAt: new Date(),
    payload: {
      recordedDice: [number],
      gameState: { gameLog: ids.map((id) => ({ id, message: id })) },
    },
  }));
  expect(matchHistory(rows).flatMap((r) => r.entries.map((e) => e.id))).toEqual(
    ["a", "b", "b", "c"],
  );
  expect(matchHistory(rows)[2].dice).toEqual([2]);
});
