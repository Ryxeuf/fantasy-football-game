import { describe, it, expect } from "vitest";
import { makeRNG } from "@bb/game-engine";
import { logTimes, rollSequence, restoredRoute } from "./roll-sequence";
const state = {
  players: [{ id: "p", team: "B", name: "Gus", number: 3 }],
  teamNames: { teamA: "A", teamB: "B" },
};
const turn = (id: string, data: object) => ({
  id,
  payload: { gameState: state, ...data },
});
describe("séquences publiques", () => {
  it("rejoue une seule fois les dés communs sans divulguer l’origine", () => {
    const entry = {
      id: "r1",
      kind: "die",
      spec: { faces: 6, actor: "p", purpose: "block" },
      value: 5,
    };
    const turns = [
      turn("1", { diceSkins: { B: "or" } }),
      turn("2", {
        resolutionReplay: { origin: { secret: 1 }, journal: [entry] },
      }),
      turn("3", { resolutionJournal: [entry, { ...entry, id: "r2" }] }),
    ];
    const steps = rollSequence(turns);
    expect(steps).toHaveLength(2);
    expect(steps[0]).toMatchObject({
      actor: "B · #3 Gus",
      skin: "or",
      dice: [{ value: 5, sides: 6 }],
    });
    expect(JSON.stringify(steps)).not.toContain("secret");
    expect(rollSequence(JSON.parse(JSON.stringify(turns)))).toEqual(steps);
  });
  it("ne décompose pas les anciens totaux", () => {
    const weather = { total: 7, condition: "Clair" };
    const steps = rollSequence([
      turn("1", { gameState: { preMatch: { weather } } }),
    ]);
    expect(steps[0]?.dice).toEqual([]);
  });
  it("récupère les vrais dés météo d’un ancien pré-match automatisé seulement si la trace correspond", () => {
    const seed = "old-match";
    const rng = makeRNG(seed + "-prematch");
    const fan = () => ({ d3: 1 + Math.floor(rng() * 3), dedicatedFans: 1, total: 3 });
    const fanFactor = { teamA: fan(), teamB: fan() };
    const faces = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
    const weather = { total: faces[0] + faces[1], condition: "Clair" };
    const turns = [turn("old", { type: "pre-match-sequence", gameState: { preMatch: { weather, fanFactor } } })];
    expect(rollSequence(turns, seed).find(s => s.id === "weather")?.dice.map(d => d.value)).toEqual(faces);
    expect(rollSequence(turns).find(s => s.id === "weather")?.dice).toEqual([]);
  });
  it("complète un ancien total si une vraie paire apparaît ensuite", () => {
    const weather = { total: 3, condition: "Très ensoleillé" };
    const steps = rollSequence([turn("old", {gameState:{preMatch:{weather}}}), turn("new", {gameState:{preMatch:{weather:{...weather,faces:[1,2]}}}})]);
    expect(steps[0].dice).toEqual([{value:1,sides:6},{value:2,sides:6}]);
  });
  it("conserve les faces météo dans l’ordre", () => {
    const weather = { total: 7, condition: "Clair", faces: [5, 2] };
    const payload = { gameState: { preMatch: { weather } } };
    const steps = rollSequence([turn("1", payload), turn("2", payload)]);
    expect(steps).toHaveLength(1);
    expect(steps[0]?.dice.map((d) => d.value)).toEqual([5, 2]);
  });
});

it("dates repeated entries by first appearance across persisted snapshots", () => {
  const entry = { id: "same", timestamp: 0 };
  const times = logTimes([
    { createdAt: new Date(1000), payload: { gameState: JSON.stringify({ gameLog: [entry] }) } },
    { createdAt: new Date(2000), payload: { gameState: { gameLog: [entry] } } },
    { createdAt: new Date(3000), payload: { gameState: { gameLog: [entry, entry] } } },
  ]);
  expect(times.map(t => t.timestamp)).toEqual([1000, 3000]);
  expect(entry.timestamp).toBe(0);
});

it("groups the block pool before armour and keeps every face", () => {
  const recordedDice = [3, 5, 4, 2, 6].map((value, i) => ({
    value, faces: 6, actor: "p", purpose: i < 3 ? "block" : "armour",
  }));
  const steps = rollSequence([turn("block", { recordedDice })]);
  expect(steps[0].dice.map(d => d.value)).toEqual([3, 5, 4]);
  expect(steps[0].block).toBe(true);
  expect(steps.flatMap(step => step.dice.map(d => d.value))).toEqual([3, 5, 4, 2, 6]);
  expect(steps[1].title).toBe("Armure");
});

it("groups a replayed pool without duplicating its dice on answer", () => {
  const journal = [2, 5].map(value => ({
    value, kind: "die", id: String(value), spec: { actor: "p", purpose: "block", faces: 6 },
  }));
  const steps = rollSequence([
    turn("1", { resolutionReplay: { journal } }),
    turn("2", { resolutionJournal: journal }),
  ]);
  expect(steps).toHaveLength(1);
  expect(steps[0].dice).toHaveLength(2);
});

it.each(["armour", "armor", "injury", "crowd-injury", "shadowing", "throw-in-distance", "2D6"])(
  "pairs consecutive %s rolls without joining a reroll", purpose => {
    const recordedDice = [2, 4, 6, 5].map(value => ({ value, faces: 6, purpose, actor: "p" }));
    const steps = rollSequence([turn("roll", { recordedDice })]);
    expect(steps.map(step => step.result)).toEqual(["2 + 4 = 6", "6 + 5 = 11"]);
    expect(steps[0].rollIds).toEqual(["roll-roll-0", "roll-roll-1"]);
  },
);

it("keeps armour, injury and individual rushes distinct across resumed decisions", () => {
  const journal = ["armour", "armour", "injury", "injury", "rush", "rush"].map((purpose, i) => ({
    kind: "die", id: String(i), value: 6, spec: { actor: "p", purpose, faces: 6 },
  }));
  const steps = rollSequence([
    turn("1", { resolutionReplay: { journal: journal.slice(0, 4) } }),
    turn("2", { resolutionJournal: journal }),
  ]);
  expect(steps.map(step => step.dice.length)).toEqual([2, 2, 1, 1]);
  expect(steps.map(step => step.title)).toEqual(["Armure", "Blessure", "Sprint", "Sprint"]);
});

it("separates the Frenzy pool even when both blocks roll the same face", () => {
  const recordedDice = ["block", "frenzy-block", "frenzy-block"].map(purpose =>
    ({ purpose, actor: "p", value: 3, faces: 6 }));
  const steps = rollSequence([turn("push", { recordedDice })]);
  expect(steps.map(s => s.dice.length)).toEqual([1, 2]);
  expect(steps[1]).toMatchObject({ title: "Frénésie · second blocage", block: true,
    rollIds: ["push-roll-1", "push-roll-2"] });
});

it("keeps the second pool selectable after an async answer", () => {
  const die = (id: string) => ({ kind: "die", id, value: 3,
    spec: { actor: "p", purpose: "block", faces: 6 } });
  const journal = [die("one"), { kind: "decision" }];
  const steps = rollSequence([turn("1", { resolutionReplay: { journal } }),
    turn("2", { resolutionJournal: [...journal, { kind: "answer" }, die("two"), die("three")] })]);
  expect(steps).toHaveLength(2);
  expect(steps[1]).toMatchObject({ title: "Frénésie · second blocage", rollIds: ["die-two", "die-three"] });
});

it("rattache chaque jet au pas qui l'a déclenché dans un trajet groupé", () => {
  const turns = [8, 10].map(commandRevision => turn(String(commandRevision), {
    gameState: {...state,commandRevision}, move: {type:"MOVE",playerId:"p"},
    recordedDice: [{purpose:"dodge",faces:6,value:4},{purpose:"pickup",faces:6,value:2}],
  }));
  expect(rollSequence(turns).map(step=>step.movementRevision)).toEqual([8,8,10,10]);
  expect(rollSequence(turns).map(step=>step.commandRevision)).toEqual([8,8,10,10]);
});

it("recovers only the owner's unplayed cells through consecutive decisions", () => {
  const pos = { x: 4, y: 3 };
  const path = [{ x: 3, y: 3 }, pos, { x: 5, y: 2 }, { x: 6, y: 3 }];
  const common = { type: "gameplay-move", userId: "coach" };
  const base = { gamePhase: "playing", currentPlayer: "A", turn: 1, half: 1,
    players: [{ id: "p", team: "A", pos }], playerActions: { p: "MOVE" } };
  const waiting = { ...base, pendingReroll: { playerId: "p" } };
  const receipt = turn("a", { ...common, expectedRevision: 4, route: path,
    move: { type: "MOVE", playerId: "p" }, gameState: { ...waiting, commandRevision: 6 } });
  const pro = turn("b", { ...common, move: { type: "REROLL_CHOOSE", useReroll: false },
    gameState: { ...waiting, commandRevision: 7 } });
  const answer = (changes = {}) => turn("c", { ...common,
    move: { type: "ANSWER_DECISION", optionId: "accept-reroll" },
    gameState: { ...base, commandRevision: 8, lastDiceResult: { playerId: "p", success: true }, ...changes } });
  const rows = [receipt, pro, answer()];
  expect(restoredRoute(rows, "coach")).toEqual({ revision: 8, playerId: "p", steps: path.slice(2) });
  expect(restoredRoute(rows, "other")).toBeUndefined();
  expect(restoredRoute([receipt, answer()], "coach")).toBeUndefined();
  expect(restoredRoute([receipt, pro], "coach")).toBeUndefined();
  for (const change of [{ turn: 2 }, { isTurnover: true }, { lastDiceResult: { success: false } },
    { pendingReroll: {} }, { currentPlayer: "B" }, { players: [] }]) {
    expect(restoredRoute([receipt, pro, answer(change)], "coach")).toBeUndefined();
  }
});
