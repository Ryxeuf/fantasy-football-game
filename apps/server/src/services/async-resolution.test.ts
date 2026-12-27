import { describe, it, expect, vi } from "vitest";
import { setup, type ExtendedGameState, type Move } from "@bb/game-engine";
import { actingCoach, resolveAsync } from "./async-resolution";

describe("Reprise asynchrone Frénésie / Stabilité", () => {
  it.each(["season_2", "season_3"] as const)(
    "restitue chaque décision au défenseur sans relancer (%s)",
    (ruleset) => {
      const origin = setup() as ExtendedGameState;
      origin.ruleset = ruleset;
      origin.ball = { x: 4, y: 3 };
      origin.players = [
        {
          ...origin.players[0],
          skills: ["frenzy"],
          pos: { x: 10, y: 7 },
          st: 3,
        },
        {
          ...origin.players[2],
          skills: ["stand-firm"],
          pos: { x: 11, y: 7 },
          st: 3,
        },
      ];
      const rng = vi.fn(() => 0.35);
      const first = resolveAsync(
        origin,
        { type: "BLOCK", playerId: "A1", targetId: "B1" },
        "A",
        rng,
        10,
        10,
        null,
      );
      const reload = (result: typeof first) =>
        JSON.parse(JSON.stringify(result));
      const answer = (
        saved: ReturnType<typeof reload>,
        rev: number,
        coach: "A" | "B",
        id: string,
        expected = rev,
      ) =>
        resolveAsync(
          saved.state,
          {
            type: "ANSWER_DECISION",
            decisionId: id,
            optionId: "stand-firm",
          } as unknown as Move,
          coach,
          rng,
          rev,
          expected,
          saved.metadata.resolutionReplay,
        );
      const one = reload(first);
      expect(actingCoach(one.state)).toBe("B");
      const id = one.state.asyncDecision.id;
      expect(() => answer(one, 11, "A", id)).toThrow();
      expect(() => answer(one, 11, "B", id, 10)).toThrow();
      expect(rng).toHaveBeenCalledTimes(1);
      const two = reload(answer(one, 11, "B", id));
      expect(actingCoach(two.state)).toBe("B");
      expect(two.state.asyncDecision.id).not.toBe(id);
      expect(() => answer(two, 12, "B", id)).toThrow();
      const end = answer(two, 12, "B", two.state.asyncDecision.id);
      expect(end.state).not.toHaveProperty("asyncDecision");
      expect(end.state.players.map((p) => p.pos)).toEqual(
        origin.players.map((p) => p.pos),
      );
      expect(rng).toHaveBeenCalledTimes(2);
    },
  );
});
