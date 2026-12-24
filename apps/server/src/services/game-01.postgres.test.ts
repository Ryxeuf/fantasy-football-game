import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  broadcast: vi.fn(),
  apply: vi.fn(),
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

import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";

const connection = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("../prisma", () => ({
  prisma: { $transaction: connection.transaction },
}));

const url = process.env.GAME_TEST_POSTGRES_URL;
it.skipIf(!url)(
  "GAME-01 — sérialise deux clients Prisma et relit le reçu après reconnexion",
  async () => {
    const { PrismaClient } = await import("@prisma/client");
    const connect = () => new PrismaClient({ datasources: { db: { url: url! } } });
    const first = connect();
    const second = connect();
    const fresh = connect();
    const matchId = randomUUID();
    const users = [randomUUID(), randomUUID()];
    const useClient =
      (db: PrismaClient) => (execute: (tx: unknown) => Promise<unknown>) =>
        db.$transaction(execute);
    connection.transaction
      .mockImplementationOnce(useClient(first))
      .mockImplementationOnce(useClient(second))
      .mockImplementation(useClient(fresh));
    mocks.apply.mockReturnValue({ currentPlayer: "A" });
    try {
      await first.match.create({
        data: {
          id: matchId,
          status: "active",
          seed: "test",
          mode: "async",
          turns: {
            create: {
              number: 1,
              payload: { gameState: { currentPlayer: "A" } },
            },
          },
        },
      });
      for (const [index, id] of users.entries()) {
        await first.user.create({
          data: {
            id,
            email: id + "@example.invalid",
            passwordHash: "test",
            coachName: id.slice(0, 16),
          },
        });
        await first.teamSelection.create({
          data: {
            matchId,
            userId: id,
            team: index ? "B" : "A",
            createdAt: new Date(index * 1000),
          },
        });
      }
      const send = async (requestId: string) => {
        const { processMove } = await import("./move-processor");
        return processMove(
          matchId,
          users[0]!,
          { type: "END_TURN" },
          { requestId, expectedRevision: 0 },
        );
      };
      const results = await Promise.all([send("a"), send("b")]);
      expect(results.filter((result) => result.success)).toHaveLength(1);
      expect(results.find((result) => !result.success)).toMatchObject({
        code: "STALE_REVISION",
      });
      await Promise.all([first.$disconnect(), second.$disconnect()]);
      vi.resetModules();
      expect(await send(results[0]!.success ? "a" : "b")).toEqual(
        results.find((result) => result.success),
      );
      expect(await fresh.turn.count({ where: { matchId } })).toBe(2);
      expect(mocks.apply).toHaveBeenCalledTimes(1);
      expect(mocks.broadcast).toHaveBeenCalledTimes(1);
    } finally {
      try {
        await fresh.turn.deleteMany({ where: { matchId } });
        await fresh.teamSelection.deleteMany({ where: { matchId } });
        await fresh.match.deleteMany({ where: { id: matchId } });
        await fresh.user.deleteMany({ where: { id: { in: users } } });
      } finally {
        await Promise.all([
          first.$disconnect(),
          second.$disconnect(),
          fresh.$disconnect(),
        ]);
      }
    }
  },
  20000,
);
