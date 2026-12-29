import { describe, it, expect, vi } from "vitest";
import { setup, applyMove, getLegalMoves, type ExtendedGameState, type Move } from "@bb/game-engine";
import { actingCoach, resolveAsync, finishTurnover } from "./async-resolution";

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

it("hands the turn to B after the attacking Halfling falls", () => {
  const state = setup() as ExtendedGameState;
  state.ball = { x: 4, y: 3 };
  state.players = [state.players[0], state.players[2]].map((p, i) => ({
    ...p, skills: [], st: 3, pos: { x: 10 + i, y: 7 },
  }));
  const rng = vi.fn(() => 0.01);
  const result = resolveAsync(state, { type: "BLOCK", playerId: "A1", targetId: "B1" }, "A", rng, 1, 1, null);
  const next = finishTurnover(result.state, rng);
  expect(actingCoach(next)).toBe("B");
  expect(next.isTurnover).toBe(false);
  expect(next.selectedPlayerId).toBeFalsy();
  expect(finishTurnover(next, rng)).toBe(next);
});

it.each([0.01, 0.6])("rolls Bone Head before movement exactly once (%s)", value => {
  const state = setup();
  const ogre = state.players[0];
  ogre.skills = ["bone-head"];
  const rng = vi.fn(() => value);
  const declare = { type: "DECLARE_MOVE", playerId: ogre.id } as const;
  const next = applyMove(state, declare, rng);
  expect(rng).toHaveBeenCalledTimes(1);
  expect(next.players[0].pos).toEqual(ogre.pos);
  expect(next.currentPlayer).toBe("A");
  expect(next.isTurnover).toBeFalsy();
  const saved = JSON.parse(JSON.stringify(next));
  expect(applyMove(saved, declare, rng)).toBe(saved);
  const move = getLegalMoves(saved).find(m => m.type === "MOVE" && m.playerId === ogre.id);
  if (value < 0.1) expect(move).toBeUndefined();
  else {
    expect(move).toBeDefined();
    const moved = applyMove(saved, move!, rng);
    expect(moved.gameLog.filter(l => l.message.includes("Cerveau Lent"))).toHaveLength(1);
    expect(moved.players[0].pos).not.toEqual(ogre.pos);
  }
  expect(rng).toHaveBeenCalledTimes(1);
});

it("préserve le ballon au rechargement jusqu'au choix de relance", () => {
  const origin = setup() as ExtendedGameState;
  origin.ruleset = "season_3";
  origin.currentPlayer = "A";
  origin.ball = { x: 7, y: 5 };
  origin.players = [{ ...origin.players[0], skills: [], pos: { x: 6, y: 5 }, ag: 4, pm: 5 }];
  origin.teamRerolls = { teamA: 1, teamB: 1 };
  const rng = vi.fn(() => 0);
  const step = resolveAsync(origin, { type: "MOVE", playerId: origin.players[0].id,
    to: origin.ball, secureBall: true }, "A", rng, 1, 1, null);
  const saved = JSON.parse(JSON.stringify(finishTurnover(step.state, rng)));
  expect(saved.pendingReroll.rollType).toBe("pickup");
  expect(saved.ball).toEqual(origin.ball);
  expect(rng).toHaveBeenCalledTimes(1);
  const result = resolveAsync(saved, { type: "REROLL_CHOOSE", useReroll: true },
    "A", () => .2, 2, 2, null);
  expect(result.state.players[0]).toMatchObject({ hasBall: true, pm: 0 });
  expect(result.state.currentPlayer).toBe("A");
});

it("Pro V3 : reprise serveur avec contrôle du coach et de la révision", () => {
  const origin = setup() as ExtendedGameState;
  origin.ruleset = "season_3";
  origin.ball = { x: 7, y: 5 };
  origin.players = [{ ...origin.players[0], skills: ["pro", "loner-4"], pos: { x: 6, y: 5 }, ag: 3, pm: 5 }];
  origin.teamRerolls = { teamA: 0, teamB: 1 };
  const rng = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(0.34).mockReturnValueOnce(0.9);
  const step = resolveAsync(origin, { type: "MOVE", playerId: origin.players[0].id,
    to: origin.ball }, "A", rng, 1, 1, null);
  const saved = JSON.parse(JSON.stringify(step));
  expect(saved.state.asyncDecision.rule).toBe("pro-reroll");
  expect(saved.state.pendingReroll.rollType).toBe("pickup");
  expect(saved.state.ball).toEqual(origin.ball);
  expect(rng).toHaveBeenCalledTimes(1);
  const answer = { type: "ANSWER_DECISION", decisionId: saved.state.asyncDecision.id,
    optionId: "accept-reroll" } as unknown as Move;
  const revision = saved.metadata.resolutionReplay.revision;
  const resume = (coach: "A" | "B", expected: number) =>
    resolveAsync(saved.state, answer, coach, rng, revision, expected, saved.metadata.resolutionReplay);
  expect(() => resume("B", revision)).toThrow();
  expect(() => resume("A", revision - 1)).toThrow();
  expect(rng).toHaveBeenCalledTimes(1);
  const done = resume("A", revision);
  expect(done.state.players[0]).toMatchObject({ hasBall: true, usedRerollSkills: ["pro"] });
  expect(done.state.teamRerolls.teamA).toBe(0);
  expect(rng).toHaveBeenCalledTimes(3);
  expect((done.state as any).asyncDecision).toBeUndefined();
});


it("Pro V3 : une activation en attente est reprise par le serveur sans rejouer le premier dé", () => {
  const origin = setup() as ExtendedGameState;
  origin.ruleset = "season_3";
  origin.players[0].skills = ["pro", "bone-head"];
  const rng = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(.4).mockReturnValueOnce(.9);
  const started = resolveAsync(origin, { type: "DECLARE_MOVE", playerId: origin.players[0].id }, "A", rng, 1, 1, null);
  const saved = JSON.parse(JSON.stringify(started));
  expect(saved.state.asyncDecision.rule).toBe("pro-reroll");
  const answer = { type: "ANSWER_DECISION", decisionId: saved.state.asyncDecision.id,
    optionId: "accept-reroll" } as unknown as Move;
  const revision = saved.metadata.resolutionReplay.revision;
  const resume = (coach: "A" | "B", expected: number) =>
    resolveAsync(saved.state, answer, coach, rng, revision, expected, saved.metadata.resolutionReplay);
  expect(() => resume("B", revision)).toThrow();
  expect(() => resume("A", revision - 1)).toThrow();
  expect(rng).toHaveBeenCalledTimes(1);
  const done = resume("A", revision);
  expect(done.state.players[0].usedRerollSkills).toEqual(["pro"]);
  expect(done.state.playerActions?.[origin.players[0].id]).toEqual("MOVE");
  expect(rng).toHaveBeenCalledTimes(3);
  expect((done.state as any).asyncDecision).toBeUndefined();
});


it("Pro V3 : Sur le ballon transmet la décision au défenseur puis la rend au passeur", () => {
  const origin = setup() as ExtendedGameState;
  origin.ruleset = "season_3";
  origin.players = [
    { ...origin.players[0], skills: ["pro"], pos: { x: 6, y: 5 }, pa: 3, hasBall: true },
    { ...origin.players[1], skills: [], pos: { x: 10, y: 5 }, ag: 3 },
    { ...origin.players[2], skills: ["on-the-ball"], pos: { x: 20, y: 10 } },
  ];
  origin.ball = origin.players[0].pos;
  const rng = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(.4).mockReturnValueOnce(.9).mockReturnValueOnce(.9);
  const started = resolveAsync(origin, { type: "PASS", playerId: origin.players[0].id, targetId: origin.players[1].id }, "A", rng, 1, 1, null);
  const saved = JSON.parse(JSON.stringify(started));
  expect(actingCoach(saved.state)).toBe("B");
  expect(rng).not.toHaveBeenCalled();
  const reply = (step: any, coach: "A"|"B", optionId: string) => {
    const replay = step.metadata.resolutionReplay;
    return resolveAsync(step.state, {type:"ANSWER_DECISION",decisionId:step.state.asyncDecision.id,optionId} as unknown as Move,
      coach, rng, replay.revision,replay.revision,replay);
  };
  expect(() => reply(saved, "A", "decline-on-the-ball")).toThrow();
  const pending = JSON.parse(JSON.stringify(reply(saved, "B", "decline-on-the-ball")));
  expect(actingCoach(pending.state)).toBe("A");
  expect(pending.state.asyncDecision.rule).toBe("pro-reroll");
  expect(rng).toHaveBeenCalledTimes(1);
  const done = reply(pending, "A", "accept-reroll");
  expect(done.state.players[1].hasBall).toBe(true);
  expect(done.state.players[0].usedRerollSkills).toEqual(["pro"]);
  expect(rng).toHaveBeenCalledTimes(4);
});


it("Pro V3 : reprise du sprint de Frénésie pendant un Blitz après rechargement", () => {
  const origin = setup() as ExtendedGameState;
  origin.ruleset = "season_3";
  origin.ball = { x: 5, y: 5 };
  origin.players = [
    { ...origin.players[0], skills: ["pro", "frenzy"], st: 3, pos: { x: 10, y: 7 }, pm: 1, gfiUsed: 0 },
    { ...origin.players[2], skills: [], st: 3, pos: { x: 11, y: 7 } },
  ];
  origin.playerActions = { A1: "MOVE" };
  origin.declaredBlitzId = "A1";
  origin.teamBlitzCount = { A: 1, B: 0 };
  origin.teamRerolls = { teamA: 0, teamB: 0 };
  const rng = vi.fn().mockReturnValueOnce(.35).mockReturnValueOnce(0).mockReturnValueOnce(.4)
    .mockReturnValueOnce(.9).mockReturnValueOnce(.35);
  const started = resolveAsync(origin, { type: "BLOCK", playerId: "A1", targetId: "B1" }, "A", rng, 1, 1, null);
  const reply = (step: any, optionId: string, coach: "A"|"B" = "A") => {
    const saved = JSON.parse(JSON.stringify(step));
    const replay = saved.metadata.resolutionReplay;
    return resolveAsync(saved.state, {type:"ANSWER_DECISION",decisionId:saved.state.asyncDecision.id,optionId} as unknown as Move,
      coach, rng, replay.revision,replay.revision,replay);
  };
  const push = reply(started,"keep-block/PUSH_BACK");
  const rush = reply(push,"push:1,0");
  expect((rush.state as any).asyncDecision.rule).toBe("pro-reroll");
  expect(rng).toHaveBeenCalledTimes(2);
  expect(() => reply(rush,"accept-reroll","B")).toThrow();
  const second = reply(rush,"accept-reroll");
  expect((second.state as any).asyncDecision.rule).toBe("push-direction");
  expect(second.state.players[0]).toMatchObject({pm:0,gfiUsed:1,usedRerollSkills:["pro"]});
  expect(rng).toHaveBeenCalledTimes(5);
  const done = reply(second,"push:1,0");
  expect(done.state.players[0].pos).toEqual({x:12,y:7});
  expect((done.state as any).asyncDecision).toBeUndefined();
});
