import { setup, type Move, type ExtendedGameState } from "@bb/game-engine";
import { describe, it, expect } from "vitest";
import {
  engineVersion,
  verifyJournal,
  persisted,
  replayStep,
  type Snapshot,
  type Entry,
  type Frame,
} from "./engine-journal";
import { exportScenario, segment } from "./engine-scenario";
import { resolveAsync, finishTurnover } from "./async-resolution";
import { recordDice } from "./roll-sequence";

function match() {
  const state = setup() as ExtendedGameState;
  state.ruleset = "season_3";
  state.ball = { x: 4, y: 3 };
  state.teamNames.teamA = "private-team";
  state.players = [
    {
      ...state.players[0],
      name: "private-name",
      id: "private-id",
      skills: ["frenzy"],
      pos: { x: 10, y: 7 },
      st: 3,
    },
    {
      ...state.players[2],
      skills: ["stand-firm"],
      pos: { x: 11, y: 7 },
      st: 3,
    },
  ];
  const initial = persisted({ gameState: state });
  let current: Snapshot = persisted(initial);
  const entries: Entry[] = [];
  function add(move: Move, actor: "A" | "B") {
    const revision = entries.length;
    const frame: Frame = {
      engineVersion,
      ruleset: "season_3",
      revision,
      actor,
      mode: "async",
      draws: [],
    };
    const rng = () => {
      frame.draws.push(0.35);
      return 0.35;
    };
    const recordedDice = recordDice(rng);
    const result = resolveAsync(
      current.gameState,
      move,
      actor,
      rng,
      revision,
      revision,
      current.resolutionReplay,
    );
    const gameState = {
      ...finishTurnover(result.state, rng),
      commandRevision: revision + 1,
    };
    const entry = persisted({
      gameState,
      move,
      frame,
      recordedDice,
      ...result.metadata,
    });
    entries.push(entry);
    current = persisted(entry);
  }
  add({ type: "BLOCK", playerId: "private-id", targetId: "B1" }, "A");
  for (let i = 0; i < 2; i++)
    add(
      {
        type: "ANSWER_DECISION",
        decisionId: (current.gameState as any).asyncDecision.id,
        optionId: "stand-firm",
      } as unknown as Move,
      "B",
    );
  add({ type: "END_TURN" }, "A");
  return { initial, entries };
}
describe("ENGINE-01 / ENGINE-03", () => {
  it("rejoue le tour deux fois et reprend pendant Stabilité", () => {
    const { initial, entries } = match();
    const first = verifyJournal(initial, entries);
    expect(first.gameState.currentPlayer).toBe("B");
    expect(verifyJournal(initial, entries)).toEqual(first);
    const paused = verifyJournal(initial, entries.slice(0, 1));
    expect(verifyJournal(persisted(paused), entries.slice(1))).toEqual(first);
  });
  it("exporte sans identité et rejoue sans base", () => {
    const { initial, entries } = match();
    const rows = [initial, ...entries].map((payload) => ({
      payload: { ...payload, userId: "private-user" },
    }));
    const selected = segment(rows, 0, 4);
    const fixture = exportScenario(selected.initial, selected.entries);
    expect(JSON.stringify(fixture)).not.toContain("private-");
    verifyJournal(fixture.initial, fixture.steps);
    expect(() => segment([rows[0], { payload: initial }], 0, 1)).toThrow(
      /incomplet/,
    );
  });
  it("refuse les divergences au premier écart", () => {
    const { initial, entries } = match();
    const frame = entries[0].frame;
    for (const change of [
      { revision: 3 },
      { actor: "B" },
      { draws: [] },
      { draws: [0.35, 0.35] },
      { engineVersion: "old" },
      { ruleset: "season_2" },
    ])
      expect(() =>
        replayStep(initial, entries[0].move, { ...frame, ...change } as Frame),
      ).toThrow();
    entries[1].gameState.turn++;
    expect(() => verifyJournal(initial, entries)).toThrow(/Révision 1/);
  });
});
