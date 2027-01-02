import { describe, it, expect } from "vitest";
import { setup } from "@bb/game-engine";
import { engineSides, projectEngineResult } from "./engine-sheet";
import { summarizeMatchSheet } from "./league-match-summary";
const ctx = {
  homeTeamId: "h",
  homeOwnerId: "home",
  awayTeamId: "a",
  awayOwnerId: "away",
};
const teams = [
  { teamId: "a", userId: "away", createdAt: new Date(1) },
  { teamId: "h", userId: "home", createdAt: new Date(2) },
];
const sides = engineSides(ctx, teams);
const rosters = {
  home: [{ id: "h1", number: 1, name: "B" }],
  away: [{ id: "a1", number: 1, name: "A" }],
};
describe("GAME-07", () => {
  it("refuse un coach différent ou un ordre ambigu", () => {
    expect(() =>
      engineSides(ctx, [teams[0], { ...teams[1], userId: "other" }]),
    ).toThrow();
    expect(() =>
      engineSides(ctx, [teams[0], { ...teams[1], createdAt: new Date(1) }]),
    ).toThrow();
  });
  it("conserve le perdant du forfait sans inventer de marqueurs", () => {
    expect(projectEngineResult(undefined, sides, rosters, "A")).toEqual({
      forfeitSide: "home",
      events: [],
      motmPlayerIds: [],
    });
    expect(
      projectEngineResult(undefined, sides, rosters, "B").forfeitSide,
    ).toBe("away");
  });
  it("importe les statistiques et les séquelles sans créditer deux sorties", () => {
    const state = setup();
    state.players = state.players
      .filter((p) => p.id === "A1" || p.id === "B1")
      .map((p) => ({ ...p, number: 1, name: p.team }));
    state.score = { teamA: 2, teamB: 0 };
    state.matchStats = {
      A1: {
        touchdowns: 2,
        interceptions: 1,
        completions: 1,
        casualties: 1,
        mvp: true,
      },
    };
    state.casualtyResults = { B1: "lasting_injury" };
    state.lastingInjuryDetails = {
      B1: {
        outcome: "lasting_injury",
        injuryType: "-1ma",
        missNextMatch: true,
      },
    };
    const result = projectEngineResult(state, sides, rosters);
    expect(result.motmPlayerIds).toEqual(["a1"]);
    expect(result.events).toContainEqual(
      expect.objectContaining({ kind: "pass_complete", actorPlayerId: "a1" }),
    );
    expect(result.events).toContainEqual(
      expect.objectContaining({ kind: "interception", actorPlayerId: "a1" }),
    );
    expect(result.events).toContainEqual(
      expect.objectContaining({ meta: { stat: "ma" }, actorPlayerId: "h1" }),
    );
    expect(summarizeMatchSheet(result.events)).toMatchObject({
      scoreAway: 2,
      scoreHome: 0,
      casualtiesAway: 1,
      casualtiesHome: 0,
      injuries: [{ playerId: "h1", severity: "stat_loss", side: "home" }],
    });
    state.score.teamA = 3;
    expect(() => projectEngineResult(state, sides, rosters)).toThrow(/score/);
  });
});
