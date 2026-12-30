import { expect, it } from "vitest";
import { setup, type MovementRoute } from "@bb/game-engine";
import { routeRerolls } from "./reroll-forecast";

const path = (
  ...kinds: MovementRoute["steps"][number]["rolls"][number]["kind"][]
): MovementRoute => ({
  chance: 0.5 ** kinds.length,
  steps: kinds.map((kind, i) => ({
    x: 6 + i,
    y: 5,
    rolls: [{ kind, target: 4 }],
  })),
});
function fixture(skills: string[], team = 0) {
  const state = setup();
  const player = { ...state.players[0], skills, pos: { x: 5, y: 5 } };
  state.players = [player];
  state.currentPlayer = player.team;
  state.teamRerolls = { teamA: team, teamB: team };
  return { state, player };
}
it("spends each source once, even with multiple team rerolls, without changing state", () => {
  const { state, player } = fixture(["sure-feet"], 3);
  const before = JSON.stringify(state);
  const odds = routeRerolls(state, player, path("Sprint", "Sprint"))!;
  expect(odds.skills).toBeCloseTo(0.5);
  expect(odds.all).toBeCloseTo(0.5625);
  expect(JSON.stringify(state)).toBe(before);
  state.rerollUsedThisTurn = true;
  player.usedRerollSkills = ["sure-feet"];
  expect(routeRerolls(state, player, path("Sprint"))).toBeUndefined();
});
it("accounts for Solitaire and Pro without stacking retries on one die", () => {
  const { state, player } = fixture(["loner-4"], 1);
  expect(routeRerolls(state, player, path("Sprint"))?.all).toBeCloseTo(0.625);
  player.skills.push("pro");
  expect(routeRerolls(state, player, path("Sprint"))?.all).toBeCloseTo(
    0.5 + (0.25 * 4) / 6,
  );
});
it("checks Tackle at departure and excludes skills on Secure Ball", () => {
  const { state, player } = fixture(["dodge", "sure-hands"]);
  const marker = setup().players[2];
  state.players.push({ ...marker, skills: ["tackle"], pos: { x: 5, y: 4 } });
  expect(routeRerolls(state, player, path("Esquive"))).toBeUndefined();
  expect(routeRerolls(state, player, path("Ramassage"))?.skills).toBeCloseTo(
    0.75,
  );
  state.secureBallPlayerId = player.id;
  expect(routeRerolls(state, player, path("Ramassage"))).toBeUndefined();
});
