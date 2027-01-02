import { beforeEach, describe, expect, it, vi } from "vitest";
import { processMove } from "./move-processor";
import { markTurnDeadline } from "./async-match";

const mocks = vi.hoisted(() => ({
  settled: vi.fn(),
  finishSheet: vi.fn(),
  logError: vi.fn(),
  queued: vi.fn(),
  elo: vi.fn(),
  ended: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
  broadcast: vi.fn(),
  apply: vi.fn(),
  legal: vi.fn(),
  batch: vi.fn(),
  dodge: vi.fn(),
  reroll: vi.fn(),
  start: vi.fn(),
  resume: vi.fn(),
  proStart: vi.fn(),
  proResume: vi.fn(),
}));

vi.mock("../prisma", () => ({
  prisma: {
    async $transaction(this: any, execute: any) {
      const previous = queue;
      let unlock!: () => void;
      queue = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      await previous;
      const snapshot = structuredClone(saved);
      try {
        return await execute(this);
      } catch (error) {
        saved = snapshot;
        throw error;
      } finally {
        unlock();
      }
    },
    matchQueue: { findFirst: mocks.queued },
    match: {
      updateMany: async () => ({ count: 1 }),
      findUnique: mocks.read,
      update: mocks.update,
    },
    turn: { create: mocks.insert, createMany: mocks.batch },
    teamSelection: {
      findMany: async ({ select }: any) => {
        if (select?.teamId) mocks.settled();
        return [{ userId: "alice" }, { userId: "bob" }];
      },
    },
  },
}));
vi.mock("@bb/game-engine", () => ({
  makeRNG: () => () => 0.35,
  applyMove: mocks.apply,
  getLegalMoves: mocks.legal,
  PRO_ACTION_VERSION: "pro-action-v3",
  isProActionMove: (move: { type: string }) => ["DECLARE_MOVE", "STAND_UP", "MOVE", "LEAP", "PASS", "HANDOFF", "HYPNOTIC_GAZE", "PROJECTILE_VOMIT", "CHOMP", "THROW_TEAM_MATE"].includes(move.type),
  startProActionResolution: mocks.proStart,
  resumeProActionResolution: mocks.proResume,
  startDodgeResolution: mocks.dodge,
  resumeDodgeResolution: mocks.reroll,
  startBlockInjuryResolution: mocks.start,
  resumeBlockResolution: mocks.resume,
  isMatchEnded: (game: any) => game.gamePhase === "ended",
  FULL_RULES: { turnTimerSeconds: 0 },
}));
vi.mock("./game-broadcast", () => ({ broadcastGameState: mocks.broadcast, broadcastMatchEnd: mocks.ended }));
vi.mock("./turn-timer-orchestrator", () => ({
  handleTurnTimerAfterMove: vi.fn(),
}));
vi.mock("./spp-tracking", () => ({}));
vi.mock("./player-death", () => ({}));
vi.mock("./permanent-injuries", () => ({}));
vi.mock("./elo-update", () => ({ updateEloAfterMatch: mocks.elo }));
vi.mock("./push-notifications", () => ({}));
vi.mock("./connected-users", () => ({ isUserConnectedToMatch: () => true }));
vi.mock("./ai-loop", () => ({}));
vi.mock("./ai-setup", () => ({}));
vi.mock("./ai-kickoff", () => ({}));
vi.mock("./league-match-sheet", () => ({ finishEngineSheet: mocks.finishSheet }));
vi.mock("../utils/server-log", () => ({ serverLog: { warn: vi.fn(), error: mocks.logError } }));

const move = { type: "MOVE", playerId: "p", to: { x: 2, y: 1 } } as const;
const state = { currentPlayer: "A", gamePhase: "playing" };
const match = {
  id: "m",
  status: "active",
  mode: "async",
  turnDeadlineHours: 24,
  seed: "fixture",
  turns: [{ number: 1, payload: { gameState: state } }],
};

let queue = Promise.resolve();
let saved = structuredClone(match);
const command = { requestId: "r1", expectedRevision: 0 };

describe("GAME-01 — commandes asynchrones", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.dodge.mockReturnValue({ status: "unsupported" });
    mocks.proStart.mockReturnValue({ status: "unsupported" });
    saved = structuredClone(match);
    mocks.read.mockImplementation(async () => structuredClone(saved));
    mocks.insert.mockImplementation(async ({ data }) => saved.turns.push(data));
    mocks.apply.mockReturnValue(state);
  });

  it("conserve chaque tirage interne dans la révision validée", async () => {
    Object.assign(saved, { mode: "realtime" });
    mocks.apply.mockImplementationOnce((_state, _move, rng) => {
      rng();
      rng();
      return state;
    });
    expect((await processMove("m", "alice", move, command)).success).toBe(true);
    expect(saved.turns.at(-1).payload.frame).toEqual({
      actor: "A", mode: "direct", revision: 0, engineVersion: "na-turn-v1",
      ruleset: "season_3", draws: [0.35, 0.35],
    });
  });

  it.each([
    { mode: "async", aiOpponent: false },
    { mode: "realtime", aiOpponent: false },
    { mode: "realtime", aiOpponent: true },
    { mode: "async", aiOpponent: true },
    { mode: "async", aiOpponent: false, leagueSeasonId: "season", leaguePairingId: "pair" },
  ])("clôture sans post-match permanent %o", async (options) => {
    Object.assign(saved, options);
    mocks.apply.mockReturnValue({
      ...state, gamePhase: "ended", players: [], matchStats: {},
      score: { teamA: 1, teamB: 0 },
      matchResult: { winnings: { teamA: 50000, teamB: 10000 } },
    });
    const result = await processMove("m", "alice", move, command);
    expect(result.success).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "ended", currentTurnUserId: null }),
    }));
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.ended).toHaveBeenCalledTimes(1);
    expect(mocks.finishSheet).toHaveBeenCalledTimes(options.aiOpponent ? 0 : 1);
    if (!options.aiOpponent) expect(mocks.finishSheet).toHaveBeenCalledWith("m");
    expect(mocks.settled).not.toHaveBeenCalled();
    expect(mocks.elo).not.toHaveBeenCalled();
  });

  it("FDM-07 — conserve la fin de partie si l’import de la feuille échoue", async () => {
    const error = new Error("Feuille en conflit");
    mocks.finishSheet.mockRejectedValueOnce(error);
    mocks.apply.mockReturnValue({ ...state, gamePhase: "ended", players: [] });

    expect((await processMove("m", "alice", move, command)).success).toBe(true);
    expect(mocks.logError).toHaveBeenCalledWith(expect.stringContaining("FDM-07"), error);
    expect(mocks.ended).toHaveBeenCalledTimes(1);
    expect(mocks.settled).not.toHaveBeenCalled();
  });

  it("préserve seulement l’Elo du matchmaking identifié en base", async () => {
    Object.assign(saved, { mode: "realtime", aiOpponent: false });
    mocks.queued.mockResolvedValue({ id: "entry" });
    mocks.apply.mockReturnValue({
      ...state, gamePhase: "ended", players: [], score: { teamA: 2, teamB: 1 },
    });
    expect((await processMove("m", "alice", move, command)).success).toBe(true);
    expect(mocks.elo).toHaveBeenCalledWith(expect.anything(), "alice", "bob", 2, 1, "m");
    expect(mocks.settled).not.toHaveBeenCalled();
  });

  it("conserve le règlement de ligue sur une fin de match humain", async () => {
    Object.assign(saved, { leagueSeasonId: "season", aiOpponent: false });
    mocks.apply.mockReturnValue({ ...state, gamePhase: "ended", players: [] });
    expect((await processMove("m", "alice", move, command)).success).toBe(true);
    expect(mocks.settled).toHaveBeenCalledTimes(1);
    expect(mocks.ended).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("valide un trajet en une transaction et rejoue son reçu (interruption %s)", async (stop) => {
    const path = [2, 3, 4, 5, 6].map(x => ({ x, y: 1 }));
    mocks.batch.mockImplementation(async ({ data }) => saved.turns.push(...data));
    mocks.legal.mockReturnValue(path.map(to => ({ ...move, to })));
    mocks.apply.mockImplementation((_state, step) => ({
      ...state, turn: 1, half: 1, players: [{ id: "p", pos: step.to }],
      playerActions: { p: "MOVE" },
      ...(stop && step.to.x === 3 ? { pendingReroll: { playerId: "p" } } : {}),
    }));
    Object.assign(saved.turns[0].payload.gameState, { turn: 1, half: 1 });
    const result = await processMove("m", "alice", move, command, path);
    const count = stop ? 2 : 5;
    expect(result).toMatchObject({ success: true, moveCount: count, gameState: { commandRevision: count } });
    expect(mocks.read).toHaveBeenCalledTimes(1);
    expect(mocks.batch).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.broadcast).toHaveBeenCalledTimes(1);
    expect(saved.turns.slice(1).map((t: any) => t.payload.move.to)).toEqual(path.slice(0, count));
    saved = JSON.parse(JSON.stringify(saved));
    expect(await processMove("m", "alice", move, command, path)).toEqual(result);
    expect(await processMove("m", "alice", move, command, path.slice(0, 3)))
      .toMatchObject({ code: "REQUEST_CONFLICT" });
    expect(mocks.apply).toHaveBeenCalledTimes(count);
    expect(mocks.batch).toHaveBeenCalledTimes(1);
  });

  it("réserve la réponse au défenseur et recharge le journal sans retirer les dés", async () => {
    const decision = { id: "d", coach: "B", options: [{ id: "push" }] };
    const journal = [{ kind: "die", value: 4 }];
    const replay = { revision: 1, command: { type: "BLOCK" }, journal };
    mocks.start.mockReturnValue({ status: "waiting", state, decision, replay });
    mocks.resume.mockReturnValue({ status: "completed", state, journal });
    const result = await processMove(
      "m",
      "alice",
      { type: "BLOCK", playerId: "p", targetId: "q" },
      command,
    );
    expect(result).toMatchObject({
      success: true,
      isMyTurn: false,
      gameState: { asyncDecision: decision },
    });
    expect(mocks.update.mock.calls[0]?.[0].data).toMatchObject({
      currentTurnUserId: "bob",
      currentTurnDeadline: null,
    });
    saved = JSON.parse(JSON.stringify(saved));
    const reply = {
      type: "ANSWER_DECISION",
      decisionId: "d",
      optionId: "push",
    } as unknown as typeof move;
    const meta = { requestId: "answer", expectedRevision: 1 };
    expect(await processMove("m", "alice", reply, meta)).toMatchObject({
      code: "NOT_YOUR_TURN",
    });
    expect(await processMove("m", "bob", reply, command)).toMatchObject({
      code: "STALE_REVISION",
    });
    expect(await processMove("m", "bob", move, meta)).toMatchObject({
      success: false,
    });
    expect(await processMove("m", "bob", reply, meta)).toMatchObject({
      success: true,
      isMyTurn: false,
    });
    expect(mocks.resume.mock.calls[0]?.[0]).toEqual(replay);
    expect(mocks.resume).toHaveBeenCalledTimes(1);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("conserve le budget du coach après réaction, redémarrage et perte de reçu", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2027-01-01T10:00:00Z"));
      Object.assign(saved, {currentTurnUserId:"alice", currentTurnDeadline:new Date(Date.now()+90000)});
      mocks.update.mockImplementation(async ({data}) => Object.assign(saved,data));
      const decision = { id:"d", coach:"B", options:[{id:"push"}] };
      const replay = {revision:1, command:{type:"BLOCK"}, journal:[]};
      mocks.start.mockReturnValue({status:"waiting",state,decision,replay});
      await processMove("m","alice",{type:"BLOCK",playerId:"p",targetId:"q"},command);
      saved = JSON.parse(JSON.stringify(saved));
      expect((saved as any).currentTurnDeadline).toBeNull();
      vi.setSystemTime(new Date("2027-01-01T11:00:00Z"));
      const answer = {type:"ANSWER_DECISION",decisionId:"d",optionId:"push"} as unknown as typeof move;
      const metadata = {requestId:"reaction",expectedRevision:1};
      const mismatch = Object.assign(new Error("version"),{name:"ResolutionIntegrityError",code:"version-mismatch"});
      mocks.resume.mockImplementationOnce(()=>{throw mismatch});
      expect(await processMove("m","bob",answer,metadata)).toMatchObject({code:"VERSION_MISMATCH"});
      expect(saved.turns).toHaveLength(2);
      mocks.resume.mockReturnValue({status:"completed",state,journal:[]});
      const result = await processMove("m","bob",answer,metadata);
      expect(result.success).toBe(true);
      expect(saved).toMatchObject({currentTurnUserId:"alice",currentTurnDeadline:new Date(Date.now()+90000)});
      expect(await processMove("m","bob",answer,metadata)).toEqual(result);
      expect(mocks.update).toHaveBeenCalledTimes(2);
      expect(mocks.insert).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("reprend une esquive sans relancer le mouvement initial", async () => {
    const decision = {
      id: "dodge",
      coach: "A",
      options: [{ id: "decline-reroll" }],
    };
    const replay = {
      revision: 1,
      command: move,
      journal: [{ kind: "die", value: 1 }],
    };
    mocks.dodge.mockReturnValue({ status: "waiting", state, decision, replay });
    mocks.reroll.mockReturnValue({
      status: "completed",
      state,
      journal: replay.journal,
    });
    await processMove("m", "alice", move, command);
    const meta = { requestId: "choose", expectedRevision: 1 };
    const answer = {
      type: "ANSWER_DECISION",
      decisionId: "dodge",
      optionId: "decline-reroll",
    };
    for (const invalid of [
      { ...answer, optionId: "other" },
      { ...answer, decisionId: "old" },
    ]) {
      expect(
        await processMove(
          "m",
          "alice",
          invalid as unknown as typeof move,
          meta,
        ),
      ).toMatchObject({ success: false });
    }
    await processMove("m", "alice", answer as unknown as typeof move, meta);
    expect(mocks.reroll.mock.calls[0]?.[3]).toEqual({
      type: "REROLL_CHOOSE",
      useReroll: false,
    });
    expect(mocks.dodge).toHaveBeenCalledTimes(1);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it.each(["pro-action-v1", "pro-action-v2", "pro-action-v3"])("reprend une activation Pro sans basculer dans le moteur historique (%s)", async (engineVersion) => {
    const activation = { type: "DECLARE_MOVE", playerId: "p" } as const;
    const decision = { id: "pro", coach: "A", rule: "pro-reroll", options: [{ id: "accept-reroll" }] };
    const replay = { engineVersion, revision: 1, command: activation, journal: [{ kind: "die", value: 1 }] };
    mocks.proStart.mockReturnValue({ status: "waiting", state, decision, replay });
    mocks.proResume.mockReturnValue({ status: "completed", state, journal: replay.journal });
    expect(await processMove("m", "alice", activation, command)).toMatchObject({
      success: true, isMyTurn: true, gameState: { asyncDecision: decision },
    });
    saved = JSON.parse(JSON.stringify(saved));
    const reply = { type: "ANSWER_DECISION", decisionId: "pro", optionId: "accept-reroll" } as unknown as typeof move;
    expect(await processMove("m", "alice", reply, { requestId: "pro-answer", expectedRevision: 1 }))
      .toMatchObject({ success: true });
    expect(mocks.proStart).toHaveBeenCalledTimes(1);
    expect(mocks.proResume).toHaveBeenCalledWith(replay, "A", {
      decisionId: "pro", expectedRevision: 1, optionId: "accept-reroll",
    }, expect.any(Function));
    expect(mocks.dodge).not.toHaveBeenCalled();
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it.each(["setup", "kickoff-sequence"])("refuse les coups pendant %s", async (phase) => {
    Object.assign(saved.turns[0].payload.gameState, { preMatch: { phase } });
    expect(await processMove("m", "alice", move, command)).toMatchObject({
      success: false, code: "INVALID_STATUS",
    });
    expect(mocks.apply).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("ne renouvelle pas le délai à chaque déplacement du coach actif", async () => {
    const currentTurnDeadline = new Date("2030-01-02T00:00:00Z");
    Object.assign(saved, {currentTurnUserId: "alice", currentTurnDeadline});
    await processMove("m", "alice", move, command);
    expect(mocks.update.mock.calls[0]?.[0].data.currentTurnDeadline).toEqual(currentTurnDeadline);
  });

  it("arbitre deux intentions concurrentes sur la même révision", async () => {
    const results = await Promise.all(
      ["a", "b"].map((requestId) =>
        processMove("m", "alice", move, { ...command, requestId }),
      ),
    );
    expect(results).toMatchObject([
      { success: true, gameState: { commandRevision: 1 } },
      { code: "STALE_REVISION" },
    ]);
    expect(mocks.insert).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentTurnDeadline: expect.any(Date),
          currentTurnUserId: "alice",
        }),
      }),
    );
  });

  it("restitue le reçu durable après perte ACK, même après clôture", async () => {
    const first = await processMove("m", "alice", move, command);
    saved = JSON.parse(JSON.stringify(saved));
    saved.status = "ended";
    vi.resetModules();
    const restarted = await import("./move-processor");
    expect(await restarted.processMove("m", "alice", move, command)).toEqual(
      first,
    );
    expect(
      await processMove("m", "alice", { type: "END_TURN" }, command),
    ).toMatchObject({ code: "REQUEST_CONFLICT" });
    expect(mocks.apply).toHaveBeenCalledTimes(1);
    expect(mocks.broadcast).toHaveBeenCalledTimes(1);
  });

  it("refuse les métadonnées partielles", async () => {
    expect(
      await processMove("m", "alice", move, { requestId: "r" }),
    ).toMatchObject({ code: "INVALID_COMMAND" });
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("annule le tour et le reçu si le match échoue", async () => {
    mocks.update.mockRejectedValueOnce(new Error("match write failed"));
    await expect(processMove("m", "alice", move, command)).rejects.toThrow(
      "match write failed",
    );
    expect(saved.turns).toHaveLength(1);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(await processMove("m", "alice", move, command)).toMatchObject({
      success: true,
    });
  });

  it("refuse le défenseur avant validation de son choix par le moteur", async () => {
    mocks.read.mockResolvedValueOnce({
      ...match,
      turns: [
        {
          number: 1,
          payload: {
            gameState: {
              ...state,
              pendingBlock: { chooser: "defender", targetId: "b" },
            },
          },
        },
      ],
    });
    const result = await processMove("m", "bob", {
      type: "BLOCK_CHOOSE",
      playerId: "p",
      targetId: "b",
      result: "PUSH_BACK",
    });
    expect(result).toMatchObject({ success: false, code: "NOT_YOUR_TURN" });
    expect(mocks.apply).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("recalcule le délai à chaque appel même sans changement de coach", async () => {
    for (const hour of [0, 3]) {
      await markTurnDeadline("m", {
        now: new Date(Date.UTC(2026, 11, 24, hour)),
      });
    }
    expect(
      mocks.update.mock.calls.map(([arg]) => arg.data.currentTurnDeadline),
    ).toEqual([
      new Date("2026-12-25T00:00:00Z"),
      new Date("2026-12-25T03:00:00Z"),
    ]);
  });
});

