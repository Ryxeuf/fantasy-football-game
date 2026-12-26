/**
 * S27.8.21 — Smoke tests pour les 3 handlers de la sequence de kickoff
 * extraits depuis `routes/match.ts` vers `routes/match-kickoff-handlers.ts`.
 *
 * Garantit :
 *  - les 3 handlers sont exportes depuis le nouveau module
 *  - les 3 handlers sont re-exportes depuis `match.ts` (compat tests
 *    d'integration)
 *  - les gates de defense (`match introuvable`, `phase incorrecte`)
 *    repondent avec les bons codes HTTP (404 / 400)
 *
 * Pas de test de comportement metier ici : on s'appuie sur les tests
 * end-to-end existants pour cela. C'est une extraction structurelle
 * pure.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';

vi.mock('../prisma', () => {
  const db = {
    match: {
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    turn: {
      create: vi.fn(),
    },
    teamSelection: {
      findMany: vi.fn(),
    },
  };
  return { prisma: { ...db, $transaction: (fn: any) => fn(db) } };
});

vi.mock('../utils/server-log', () => ({
  serverLog: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock('../services/ai-loop', () => ({
  scheduleAILoop: vi.fn(),
}));

vi.mock('../services/game-broadcast', () => ({
  broadcastGameState: vi.fn(),
}));

import { prisma } from '../prisma';
import { setup, makeRNG, type ExtendedGameState } from '@bb/game-engine';
import { rollSequence } from '../services/roll-sequence';
import {
  handlePlaceKickoffBall,
  handleCalculateKickDeviation,
  handleResolveKickoffEvent,
} from './match-kickoff-handlers';
import type { AuthenticatedRequest } from '../middleware/authUser';

const mockPrisma = prisma as unknown as {
  match: {
    findUnique: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  turn: { create: ReturnType<typeof vi.fn> };
  teamSelection: { findMany: ReturnType<typeof vi.fn> };
};

function createRes() {
  const res: Partial<Response> & {
    statusCode?: number;
    payload?: unknown;
  } = {};
  res.status = vi.fn().mockImplementation((code: number) => {
    res.statusCode = code;
    return res as Response;
  });
  res.json = vi.fn().mockImplementation((payload: unknown) => {
    res.payload = payload;
    return res as Response;
  });
  return res as Response & { statusCode?: number; payload?: unknown };
}

function createReq(
  overrides: Partial<AuthenticatedRequest> = {},
): AuthenticatedRequest {
  return {
    body: {},
    params: { id: 'm1' },
    query: {},
    user: { id: 'user-1', roles: ['user'] },
    ...overrides,
  } as AuthenticatedRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('S27.8.21 — match-kickoff-handlers exports', () => {
  it('exposes the 3 named handlers', () => {
    expect(typeof handlePlaceKickoffBall).toBe('function');
    expect(typeof handleCalculateKickDeviation).toBe('function');
    expect(typeof handleResolveKickoffEvent).toBe('function');
  });

  it('re-exports the 3 handlers from match.ts (test-import compat)', async () => {
    const mod = await import('./match');
    expect(typeof mod.handlePlaceKickoffBall).toBe('function');
    expect(typeof mod.handleCalculateKickDeviation).toBe('function');
    expect(typeof mod.handleResolveKickoffEvent).toBe('function');
  }, 30000);
});

describe('handlePlaceKickoffBall — defensive gates', () => {
  it('returns 404 when the match does not exist', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce(null);
    const req = createReq({
      params: { id: 'unknown' },
      body: { position: { x: 13, y: 7 } },
    });
    const res = createRes();
    await handlePlaceKickoffBall(req, res);
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 when the match is not in kickoff-sequence phase', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      status: 'active',
      turns: [
        {
          id: 't1',
          number: 1,
          payload: {
            type: 'validate-setup',
            gameState: {
              preMatch: { phase: 'setup' },
            },
          },
        },
      ],
    });
    const req = createReq({ body: { position: { x: 13, y: 7 } } });
    const res = createRes();
    await handlePlaceKickoffBall(req, res);
    expect(res.statusCode).toBe(400);
  });
});

describe('handleCalculateKickDeviation — defensive gates', () => {
  it('returns 404 when the match does not exist', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce(null);
    const req = createReq({ params: { id: 'unknown' } });
    const res = createRes();
    await handleCalculateKickDeviation(req, res);
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 when not in kick-deviation step', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      seed: 'seed-1',
      status: 'active',
      turns: [
        {
          id: 't1',
          number: 1,
          payload: {
            gameState: {
              preMatch: {
                phase: 'kickoff-sequence',
                kickoffStep: 'place-ball',
              },
            },
          },
        },
      ],
    });
    const req = createReq();
    const res = createRes();
    await handleCalculateKickDeviation(req, res);
    expect(res.statusCode).toBe(400);
  });
});

describe('handleResolveKickoffEvent — defensive gates', () => {
  it('returns 404 when the match does not exist', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce(null);
    const req = createReq({ params: { id: 'unknown' } });
    const res = createRes();
    await handleResolveKickoffEvent(req, res);
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 when not in kickoff-event step', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      seed: 'seed-1',
      status: 'active',
      turns: [
        {
          id: 't1',
          number: 1,
          payload: {
            gameState: {
              preMatch: {
                phase: 'kickoff-sequence',
                kickoffStep: 'kick-deviation',
              },
            },
          },
        },
      ],
    });
    const req = createReq();
    const res = createRes();
    await handleResolveKickoffEvent(req, res);
    expect(res.statusCode).toBe(400);
  });
});

describe("coup d’envoi à deux coachs", () => {
  function fixture() {
    const seed = Array.from({ length: 1000 }, (_, i) => String(i)).find(seed => {
      const rng = makeRNG(seed + "-kickoff-event");
      return rng() >= 5/6 && rng() >= 5/6;
    })!;
    const state = {
      ...setup(), half: 0, turn: 0,
      preMatch: { phase: "kickoff-sequence", kickoffStep: "kickoff-event",
        kickingTeam: "A", receivingTeam: "B", currentCoach: "A",
        finalBallPosition: { x: 19, y: 7 },
        fanFactor: { teamA: { total: 4, dedicatedFans: 2, d3: 2 }, teamB: { total: 4, dedicatedFans: 2, d3: 2 } } },
    } as ExtendedGameState;
    const match = { id: "m1", status: "prematch-setup", seed, mode: "async", turnDeadlineHours: 24,
      turns: [{ id: "before", number: 1, payload: { gameState: state } }] };
    mockPrisma.match.findUnique.mockResolvedValue(match);
    mockPrisma.teamSelection.findMany.mockResolvedValue([{ userId: "user-1" }, { userId: "user-2" }]);
    return match;
  }
  it("persiste le 12, les D6, le D3 et les victimes puis rejoue à l’identique", async () => {
    const match = fixture();
    const res = createRes();
    await handleResolveKickoffEvent(createReq(), res);
    expect(res.statusCode).toBeUndefined();
    const saved = mockPrisma.turn.create.mock.calls[0][0].data.payload;
    expect(saved.kickoffFaces).toEqual([6, 6]);
    expect(saved.kickoffEvent.dice).toBe(12);
    const steps = rollSequence([{ id: "after", payload: saved }]);
    const picks = steps.filter(s => s.title === "Sélection aléatoire");
    expect(picks.length).toBeGreaterThan(0);
    expect(steps.filter(s => s.title === "Invasion du terrain")).toHaveLength(2);
    expect(steps.filter(s => s.title === "Nombre de joueurs sonnés").every(s => s.dice[0].sides === 3)).toBe(true);
    for (const id of picks.flatMap(s => s.playerIds ?? [])) {
      expect(saved.gameState.players.find((p: any) => p.id === id)).toMatchObject({ stunned: true, state: "stunned" });
    }
    expect(saved.gameState.preMatch).toBeUndefined();
    expect(saved.gameState.commandRevision).toBe(1);
    expect(rollSequence(JSON.parse(JSON.stringify([{ id: "after", payload: saved }])))).toEqual(steps);
    // Second request arrives after the committed snapshot: cannot apply the event twice.
    match.turns.push({ id: "after", number: 2, payload: saved });
    const retry = createRes();
    await handleResolveKickoffEvent(createReq(), retry);
    expect(mockPrisma.turn.create).toHaveBeenCalledTimes(1);
    expect(retry.payload).toMatchObject({ success: true, gameState: saved.gameState });
  });
  it("refuse un coach adverse ou non participant sans tirer de dés", async () => {
    fixture();
    for (const id of ["user-2", "outsider"]) {
      const res = createRes();
      await handleResolveKickoffEvent(createReq({ user: { id, roles: ["user"] } } as any), res);
      expect(res.statusCode).toBe(403);
    }
    expect(mockPrisma.turn.create).not.toHaveBeenCalled();
  });
});
