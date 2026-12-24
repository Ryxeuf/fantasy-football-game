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
    match: { findUnique: mocks.read, update: mocks.update },
    turn: { create: mocks.insert },
    teamSelection: { findMany: async () => [{ userId: "alice" }, { userId: "bob" }] },
  },
}));
vi.mock("@bb/game-engine", () => ({
  makeRNG: vi.fn(),
  applyMove: mocks.apply,
  isMatchEnded: () => false,
  FULL_RULES: { turnTimerSeconds: 0 },
}));
vi.mock("./game-broadcast", () => ({ broadcastGameState: mocks.broadcast }));
vi.mock("./turn-timer-orchestrator", () => ({ handleTurnTimerAfterMove: vi.fn() }));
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
const match = { id: "m", status: "active", mode: "async", turnDeadlineHours: 24,
  seed: "fixture", turns: [{ number: 1, payload: { gameState: state } }] };

// Observations du chemin historique. Inverser les attentes avec GAME-01/02.
describe("GAME-00 — traitement historique des coups asynchrones", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.read.mockImplementation(async () => structuredClone(match));
    mocks.apply.mockReturnValue(state);
  });

  it("deux lectures du même snapshot produisent deux insertions au même numéro", async () => {
    const results = await Promise.all([
      processMove("m", "alice", move),
      processMove("m", "alice", move),
    ]);
    expect(results.map(result => result.success)).toEqual([true, true]);
    expect(mocks.insert.mock.calls.map(([arg]) => arg.data.number)).toEqual([2, 2]);
    expect(mocks.broadcast).toHaveBeenCalledTimes(2);
  });

  it("un nouvel envoi après ACK perdu repasse par le moteur", async () => {
    const saved = structuredClone(match);
    mocks.read.mockImplementation(async () => structuredClone(saved));
    mocks.insert.mockImplementation(async ({ data }) => saved.turns.push(data));
    await processMove("m", "alice", move);
    await processMove("m", "alice", move);
    expect(mocks.apply).toHaveBeenCalledTimes(2);
    expect(saved.turns.map(turn => turn.number)).toEqual([1, 2, 3]);
  });

  it("une panne de mise à jour laisse le tour inséré sans diffusion", async () => {
    const saved: number[] = [];
    mocks.insert.mockImplementation(async ({ data }) => saved.push(data.number));
    mocks.update.mockRejectedValueOnce(new Error("match write failed"));
    await expect(processMove("m", "alice", move)).rejects.toThrow("match write failed");
    expect(saved).toEqual([2]);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("refuse le défenseur avant validation de son choix par le moteur", async () => {
    mocks.read.mockResolvedValueOnce({ ...match, turns: [{ number: 1, payload: {
      gameState: { ...state, pendingBlock: { chooser: "defender", targetId: "b" } },
    } }] });
    const result = await processMove("m", "bob", { type: "BLOCK_CHOOSE", playerId: "p", targetId: "b", result: "PUSH_BACK" });
    expect(result).toMatchObject({ success: false, code: "NOT_YOUR_TURN" });
    expect(mocks.apply).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("recalcule le délai à chaque appel même sans changement de coach", async () => {
    for (const hour of [0, 3]) {
      await markTurnDeadline("m", { now: new Date(Date.UTC(2026, 11, 24, hour)) });
    }
    expect(mocks.update.mock.calls.map(([arg]) => arg.data.currentTurnDeadline)).toEqual([
      new Date("2026-12-25T00:00:00Z"), new Date("2026-12-25T03:00:00Z"),
    ]);
  });
});
