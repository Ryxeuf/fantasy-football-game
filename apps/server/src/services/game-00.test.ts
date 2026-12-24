import { beforeEach, describe, expect, it, vi } from "vitest";
import { processMove } from "./move-processor";
import { markTurnDeadline } from "./async-match";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
  broadcast: vi.fn(),
  apply: vi.fn(),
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
    match: {
      updateMany: async () => ({ count: 1 }),
      findUnique: mocks.read,
      update: mocks.update,
    },
    turn: { create: mocks.insert },
    teamSelection: {
      findMany: async () => [{ userId: "alice" }, { userId: "bob" }],
    },
  },
}));
vi.mock("@bb/game-engine", () => ({
  makeRNG: vi.fn(),
  applyMove: mocks.apply,
  isMatchEnded: () => false,
  FULL_RULES: { turnTimerSeconds: 0 },
}));
vi.mock("./game-broadcast", () => ({ broadcastGameState: mocks.broadcast }));
vi.mock("./turn-timer-orchestrator", () => ({
  handleTurnTimerAfterMove: vi.fn(),
}));
vi.mock("./spp-tracking", () => ({}));
vi.mock("./player-death", () => ({}));
vi.mock("./permanent-injuries", () => ({}));
vi.mock("./elo-update", () => ({}));
vi.mock("./push-notifications", () => ({}));
vi.mock("./connected-users", () => ({}));
vi.mock("./ai-loop", () => ({}));
vi.mock("./ai-setup", () => ({}));
vi.mock("./ai-kickoff", () => ({}));
vi.mock("../utils/server-log", () => ({ serverLog: { warn: vi.fn() } }));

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
    saved = structuredClone(match);
    mocks.read.mockImplementation(async () => structuredClone(saved));
    mocks.insert.mockImplementation(async ({ data }) => saved.turns.push(data));
    mocks.apply.mockReturnValue(state);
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
