/**
 * Tests for the server-side AI loop safeguards.
 *
 * We mock the game engine (`applyMove`, `computeAIMove`) and the broadcast
 * module so the tests focus on orchestration: iteration cap, wall-clock
 * timeout, stagnation detection, null-move stop, concurrency lock.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@bb/game-engine", async () => {

  return {

    applyMove: vi.fn(),
    autoSetupAITeam: vi.fn(),
    validatePlayerPlacement: vi.fn(),
    isMatchEnded: vi.fn().mockReturnValue(false),
    makeRNG: () => () => 0.5,
  };
});

vi.mock("../prisma", () => ({ prisma: {} }));
vi.mock("../utils/server-log", () => ({ serverLog: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("./ai-turn", () => ({
  computeAIMove: vi.fn(),
  isAITurnToAct: vi.fn().mockReturnValue(true),
}));

vi.mock("./game-broadcast", () => ({
  broadcastGameState: vi.fn(),
  broadcastMatchEnd: vi.fn(),
}));

import { applyMove, isMatchEnded, autoSetupAITeam, validatePlayerPlacement } from "@bb/game-engine";
import { computeAIMove, isAITurnToAct } from "./ai-turn";
import { runAILoop, MAX_MOVES_PER_TURN } from "./ai-loop";

function baseState(overrides: any = {}) {
  return {
    currentPlayer: "B",
    turn: 1,
    half: 1,
    score: { teamA: 0, teamB: 0 },
    players: [],
    ...overrides,
  };
}

function makePrismaMock(opts: {
  match?: any;
  turns?: any[];
  selections?: any[];
}) {
  const match = opts.match ?? {
    id: "m1",
    status: "active",
    aiOpponent: true,
    aiTeamSide: "B",
    aiUserId: "ai-user",
    aiDifficulty: "medium",
  };
  const turns = opts.turns ?? [
    {
      number: 1,
      payload: { gameState: baseState() },
    },
  ];
  const selections = opts.selections ?? [
    { userId: "u1" },
    { userId: "ai-user" },
  ];
  return {
    $transaction(this: any, execute: any) { return execute(this); },
    match: {
      updateMany: vi.fn().mockResolvedValue({count:1}),
      findUnique: vi.fn().mockResolvedValue(match),
      update: vi.fn().mockResolvedValue(undefined),
    },
    turn: {
      findMany: vi.fn().mockResolvedValue(turns),
      create: vi.fn().mockImplementation(async ({ data }: any) => {
        turns.push({ number: data.number, payload: data.payload });
        return data;
      }),
    },
    teamSelection: {
      findMany: vi.fn().mockResolvedValue(selections),
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  (isMatchEnded as any).mockReturnValue(false);
  (isAITurnToAct as any).mockReturnValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("runAILoop — happy path", () => {
  it("discards a stale AI decision under the match lock", async () => {
    const db = makePrismaMock({});
    db.turn.findMany.mockResolvedValueOnce([{payload:{gameState:baseState()}}])
      .mockResolvedValueOnce([{payload:{gameState:baseState({commandRevision:1})}}]);
    (computeAIMove as any).mockReturnValue({move:{type:"END_TURN"},isAITurn:true});
    (applyMove as any).mockReturnValue(baseState({currentPlayer:"A"}));
    expect((await runAILoop({matchId:"m1"}, db as any)).movesApplied).toBe(0);
    expect(db.turn.create).not.toHaveBeenCalled();
  });

  it("applies one move and stops when turn changes to the human", async () => {
    const db = makePrismaMock({});
    (computeAIMove as any).mockReturnValue({
      move: { type: "END_TURN" },
      isAITurn: true,
    });
    (applyMove as any).mockImplementation((s: any) => ({
      ...s,
      currentPlayer: "A",
    }));

    const report = await runAILoop({ matchId: "m1" }, db as any);
    expect(report.abortReason).toBe("turn-over");
    expect(report.movesApplied).toBe(1);
  });

  it("chains multiple moves while still AI turn, then exits", async () => {
    const db = makePrismaMock({});
    let calls = 0;
    (computeAIMove as any).mockImplementation(() => ({
      move: { type: "MOVE", playerId: "p", to: { x: calls, y: 0 } },
      isAITurn: true,
    }));
    (applyMove as any).mockImplementation((s: any) => {
      calls += 1;
      const moved = {
        ...s,
        players: [{ id: "p", pos: { x: calls, y: 0 } }],
      };
      return calls < 3 ? moved : { ...moved, currentPlayer: "A" };
    });

    const report = await runAILoop({ matchId: "m1" }, db as any);
    expect(report.abortReason).toBe("turn-over");
    expect(report.movesApplied).toBe(3);
  });
});

describe("runAILoop — safeguards", () => {
  it("hits max-moves when AI keeps returning moves without releasing the turn", async () => {
    const db = makePrismaMock({});
    (computeAIMove as any).mockReturnValue({
      move: { type: "MOVE", playerId: "p", to: { x: 0, y: 0 } },
      isAITurn: true,
    });
    (applyMove as any).mockImplementation((s: any, _m: any) => ({
      ...s,
      // mutate the player pos so anti-stagnation is happy
      players: [{ id: "p", pos: { x: Math.random(), y: 0 } }],
    }));

    const report = await runAILoop(
      { matchId: "m1", maxMoves: 5 },
      db as any,
    );
    expect(report.abortReason).toBe("max-moves");
    expect(report.movesApplied).toBe(5);
  });

  it("aborts on wall-clock timeout", async () => {
    const db = makePrismaMock({});
    (computeAIMove as any).mockReturnValue({
      move: { type: "MOVE", playerId: "p", to: { x: 0, y: 0 } },
      isAITurn: true,
    });
    (applyMove as any).mockImplementation((s: any) => ({
      ...s,
      players: [{ id: "p", pos: { x: Math.random(), y: 0 } }],
    }));

    let t = 0;
    const now = () => {
      t += 2_000;
      return t;
    };
    const report = await runAILoop(
      { matchId: "m1", maxMs: 3_000, now, maxMoves: 1000 },
      db as any,
    );
    expect(report.abortReason).toBe("timeout");
  });

  it("aborts on stagnation (same progress hash twice)", async () => {
    const db = makePrismaMock({});
    (computeAIMove as any).mockReturnValue({
      move: { type: "MOVE", playerId: "p", to: { x: 0, y: 0 } },
      isAITurn: true,
    });
    // identical state returned each time
    (applyMove as any).mockImplementation((s: any) => s);

    const report = await runAILoop({ matchId: "m1" }, db as any);
    expect(report.abortReason).toBe("stagnation");
  });

  it("does not invent END_TURN when no move is available", async () => {
    const db = makePrismaMock({});
    vi.mocked(computeAIMove).mockReturnValue({ move: null, isAITurn: true });
    const report = await runAILoop({ matchId: "m1" }, db);
    expect(report.abortReason).toBe("no-legal-move");
    expect(report.movesApplied).toBe(0);
    expect(applyMove).not.toHaveBeenCalled();
    expect(db.turn.create).not.toHaveBeenCalled();
    expect(db.match.update).not.toHaveBeenCalled();
  });

  it("counts activations without displacement and seeds choices by revision", async () => {
    const db = makePrismaMock({});
    let count = 0;
    vi.mocked(computeAIMove).mockReturnValue({ move: { type: "END_TURN" }, isAITurn: true });
    (applyMove as any).mockImplementation((state: any) => ({
      ...state, playerActions: { ...state.playerActions, [++count]: "MOVE" },
      currentPlayer: count === 4 ? "A" : "B",
    }));
    const report = await runAILoop({ matchId: "m1", seedPrefix: "fixed" }, db);
    expect(report.movesApplied).toBe(4);
    expect(vi.mocked(computeAIMove).mock.calls.map(([args]) => args.seed))
      .toEqual(["fixed:choice:0", "fixed:choice:1", "fixed:choice:2", "fixed:choice:3"]);
  });

  it("exits when the match is not configured for AI", async () => {
    const db = makePrismaMock({
      match: { id: "m1", status: "active", aiOpponent: false },
    });
    const report = await runAILoop({ matchId: "m1" }, db as any);
    expect(report.abortReason).toBe("not-configured");
  });

  it("exits when the match is not active", async () => {
    const db = makePrismaMock({
      match: {
        id: "m1",
        status: "prematch-setup",
        aiOpponent: true,
        aiTeamSide: "B",
        aiUserId: "ai",
        aiDifficulty: "easy",
      },
    });
    const report = await runAILoop({ matchId: "m1" }, db as any);
    expect(report.abortReason).toBe("not-configured");
  });

  it("ends the match and broadcasts end when isMatchEnded becomes true", async () => {
    const db = makePrismaMock({});
    (computeAIMove as any).mockReturnValue({
      move: { type: "END_TURN" },
      isAITurn: true,
    });
    (applyMove as any).mockImplementation((s: any) => ({
      ...s,
      currentPlayer: "A",
    }));
    (isMatchEnded as any).mockReturnValueOnce(false).mockReturnValue(true);

    const report = await runAILoop({ matchId: "m1" }, db as any);
    expect(report.abortReason).toBe("match-ended");
    expect(db.match.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "ended" }),
      }),
    );
  });
});

describe("runAILoop — concurrency lock", () => {
  it("coalesces concurrent runs for the same matchId", async () => {
    const db = makePrismaMock({});
    (computeAIMove as any).mockReturnValue({
      move: { type: "END_TURN" },
      isAITurn: true,
    });
    (applyMove as any).mockImplementation((s: any) => ({
      ...s,
      currentPlayer: "A",
    }));

    const [a, b] = await Promise.all([
      runAILoop({ matchId: "concurrent" }, db as any),
      runAILoop({ matchId: "concurrent" }, db as any),
    ]);
    // One run does the work, the other is coalesced and reports 0 moves.
    const total = a.movesApplied + b.movesApplied;
    expect(total).toBe(1);
  });
});

describe("runAILoop — guardrails constants", () => {
  it("exports MAX_MOVES_PER_TURN = 64", () => {
    expect(MAX_MOVES_PER_TURN).toBe(64);
  });
});

it("commits the AI receiver setup at halftime before handing off to the human", async () => {
  const db = makePrismaMock({});
  const preMatch = { phase: "setup", currentCoach: "B", receivingTeam: "B" };
  const halftime = baseState({ preMatch, half: 2, gamePhase: "halftime" });
  vi.mocked(computeAIMove).mockReturnValue({ move: { type: "END_TURN" }, isAITurn: true });
  vi.mocked(applyMove).mockReturnValue(halftime);
  vi.mocked(autoSetupAITeam).mockReturnValue(halftime);
  vi.mocked(validatePlayerPlacement).mockReturnValue({
    ...halftime, preMatch: { ...preMatch, currentCoach: "A" },
  });
  const result = await runAILoop({ matchId: "m1" }, db);
  expect(result.abortReason).toBe("turn-over");
  expect(db.turn.create).toHaveBeenCalledTimes(2);
  expect(db.turn.create.mock.calls[1][0].data).toMatchObject({
    number: 3, payload: { type: "validate-setup", gameState: { commandRevision: 2 } },
  });
  expect(db.match.update.mock.calls[0][0].data.currentTurnUserId).toBe("u1");
  expect(computeAIMove).toHaveBeenCalledTimes(1);
});

// Uses the real rules for the final turnover, halftime and receiver formation.
// Only persistence and the transport are simulated.
it("hands a real halftime formation to the human kicker exactly once", async () => {
  const engine = await vi.importActual<typeof import("@bb/game-engine")>("@bb/game-engine");
  const initial = {
    ...engine.setup(), turn: 8, half: 1, currentPlayer: "B" as const,
    kickingTeam: "B" as const, halfKickingTeam: "B" as const, isTurnover: true,
  };
  const db = makePrismaMock({ turns: [{ number: 1, payload: { gameState: initial } }] });
  const selected = engine.pickAIMove(initial, "B", { difficulty: "hard" });
  expect(selected).toEqual({ type: "END_TURN" });
  vi.mocked(computeAIMove).mockReturnValue({ move: selected, isAITurn: true });
  vi.mocked(applyMove).mockImplementation(engine.applyMove);
  vi.mocked(autoSetupAITeam).mockImplementation(engine.autoSetupAITeam);
  vi.mocked(validatePlayerPlacement).mockImplementation(engine.validatePlayerPlacement);
  const report = await runAILoop({ matchId: "m1", seedPrefix: "halftime" }, db);
  expect(report).toMatchObject({ movesApplied: 1, abortReason: "turn-over" });
  const latest = db.turn.create.mock.calls[1][0].data.payload.gameState;
  expect(latest.half).toBe(2);
  expect(latest.preMatch.currentCoach).toBe("A");
  expect(latest.players.filter((p: any) => p.team === "B" && p.pos.x >= 0))
    .toHaveLength(initial.players.filter((p) => p.team === "B").length);
  expect(latest.players.filter((p: any) => p.team === "A" && p.pos.x >= 0)).toHaveLength(0);
  expect(db.match.update.mock.calls[0][0].data.currentTurnUserId).toBe("u1");
});
