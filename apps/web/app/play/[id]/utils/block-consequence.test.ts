import { setup, type ExtendedGameState } from "@bb/game-engine";
import { it, expect } from "vitest";
import { blockConsequence } from "./block-consequence";

function fixture(skills: string[] = [], defense: string[] = []) {
  const state = setup() as ExtendedGameState;
  const [a, , t] = state.players;
  state.players = [
    { ...a, pos: { x: 5, y: 5 }, skills },
    { ...t, pos: { x: 6, y: 5 }, skills: defense },
  ];
  state.pendingBlock = {
    attackerId: a.id,
    targetId: t.id,
    chooser: "attacker",
    options: ["PUSH_BACK", "BOTH_DOWN", "POW", "PLAYER_DOWN", "STUMBLE"],
    totalStrength: 4,
    targetStrength: 3,
    offensiveAssists: 0,
    defensiveAssists: 0,
  };
  return state;
}

it("reports turnovers and applies Block, Wrestle and Juggernaut", () => {
  expect(blockConsequence(fixture(), "PLAYER_DOWN")).toContain("Turnover");
  expect(blockConsequence(fixture(), "BOTH_DOWN")).toContain("Turnover");
  expect(blockConsequence(fixture(["block"]), "BOTH_DOWN")).toContain(
    "Cible seule",
  );
  expect(
    blockConsequence(fixture(["block"], ["block"]), "BOTH_DOWN"),
  ).toContain("restent debout");
  expect(
    blockConsequence(fixture(["block"], ["wrestle"]), "BOTH_DOWN"),
  ).toContain("sans armure");
  const state = fixture(["juggernaut"]);
  state.playerActions = { [state.players[0].id]: "BLITZ" };
  expect(blockConsequence(state, "BOTH_DOWN")).toContain("repoussée");
});
it("checks Dodge, Tackle, reactions and the second Frenzy die without mutating state", () => {
  const state = fixture(["frenzy"], ["dodge", "fend", "stand-firm"]);
  const before = JSON.stringify(state);
  expect(blockConsequence(state, "STUMBLE")).toMatch(
    /Esquive.*Stabilité.*Parade.*2ᵉ blocage/,
  );
  expect(blockConsequence(state, "PUSH_BACK/1")).toBe(
    blockConsequence(state, "PUSH_BACK"),
  );
  expect(JSON.stringify(state)).toBe(before);
  state.players[0].skills.push("tackle");
  expect(blockConsequence(state, "STUMBLE")).toContain("Plaquage");
  expect(blockConsequence(state, "POW")).not.toContain("2ᵉ blocage");
  state.frenzySecondBlockTriggered = [state.players[0].id];
  expect(blockConsequence(state, "PUSH_BACK")).not.toContain("2ᵉ blocage");
});
it("respects the blitz budget and the sideline", () => {
  const state = fixture(["frenzy"]);
  const [a, t] = state.players;
  state.playerActions = { [a.id]: "BLITZ" };
  a.pm = 0;
  expect(blockConsequence(state, "PUSH_BACK")).toContain("sprint 2+");
  a.gfiUsed = 2;
  expect(blockConsequence(state, "PUSH_BACK")).toContain("plus de sprint");
  a.pos.x = state.width - 2;
  t.pos.x = state.width - 1;
  expect(blockConsequence(state, "PUSH_BACK")).toBe("Sortie dans le public");
  state.pendingBlock = undefined;
  expect(blockConsequence(state, "PUSH_BACK")).toBeUndefined();
});
