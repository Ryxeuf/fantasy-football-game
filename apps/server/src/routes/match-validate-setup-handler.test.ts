/**
 * S27.8.29 — Smoke tests pour `handleValidateSetup` extrait depuis
 * la route inline `POST /:id/validate-setup` dans `routes/match.ts`
 * vers `routes/match-validate-setup-handler.ts`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Response } from 'express';

vi.mock('../prisma', () => ({
  prisma: {
    match: { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    turn: { findMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
    teamSelection: { findMany: vi.fn() },
  },
}));

vi.mock('../utils/server-log', () => ({
  serverLog: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock('../services/prematch-setup', () => ({
  ensureSetupPhasePersisted: vi.fn(),
}));

vi.mock('../services/ai-setup', () => ({
  runAISetupIfNeeded: vi.fn(),
}));

vi.mock('../services/ai-kickoff', () => ({
  runAIKickoffIfNeeded: vi.fn(),
}));

vi.mock('../services/ai-loop', () => ({
  scheduleAILoop: vi.fn(),
}));

vi.mock('../services/turn-ownership', () => ({
  getUserTeamSide: vi.fn(),
}));

import { prisma } from '../prisma';
import { enterSetupPhase, setupPreMatchWithTeams } from '@bb/game-engine';
import { getUserTeamSide } from '../services/turn-ownership';
import { handleValidateSetup } from './match-validate-setup-handler';
import type { AuthenticatedRequest } from '../middleware/authUser';

const mockPrisma = prisma as unknown as {
  match: { findUnique: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  turn: { findMany: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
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
    body: { placedPlayers: [], playerPositions: [] },
    params: { id: 'm1' },
    query: {},
    user: { id: 'user-1', roles: ['user'] },
    ...overrides,
  } as AuthenticatedRequest;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('S27.8.29 — match-validate-setup-handler exports', () => {
  it('exposes handleValidateSetup', () => {
    expect(typeof handleValidateSetup).toBe('function');
  });

  it('re-exports handleValidateSetup from match.ts (test-import compat)', async () => {
    const mod = await import('./match');
    expect(typeof mod.handleValidateSetup).toBe('function');
  });
});

describe('handleValidateSetup — defensive gates', () => {
  it('returns 404 when match not found', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce(null);
    const req = createReq();
    const res = createRes();
    await handleValidateSetup(req, res);
    expect(res.statusCode).toBe(404);
  });

  it('returns 400 when match not in setup/active phase', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      status: 'pending',
      turns: [],
    });
    const req = createReq();
    const res = createRes();
    await handleValidateSetup(req, res);
    expect(res.statusCode).toBe(400);
  });

  it('returns 403 when user is not a player of the match', async () => {
    mockPrisma.match.findUnique.mockResolvedValueOnce({
      id: 'm1',
      status: 'prematch-setup',
      turns: [],
    });
    mockPrisma.teamSelection.findMany.mockResolvedValueOnce([
      { userId: 'other-user' },
    ]);
    const req = createReq();
    const res = createRes();
    await handleValidateSetup(req, res);
    expect(res.statusCode).toBe(403);
  });
});

describe('placement de reprise avec moteur réel', () => {
  function prepare() {
    const roster = (side: string) => Array.from({ length: 11 }, (_, i) => ({
      id: side + i, name: side + i, position: 'Lineman', number: i + 1,
      ma: 6, st: 3, ag: 3, pa: 4, av: 8, skills: '',
    }));
    const first = enterSetupPhase(setupPreMatchWithTeams(roster('A'), roster('B'), 'A', 'B'), 'A');
    const halftime = {
      ...first, half: 2, turn: 1, commandRevision: 20,
      score: { teamA: 1, teamB: 0 },
      preMatch: { ...first.preMatch, currentCoach: 'A', receivingTeam: 'A', kickingTeam: 'B' },
    };
    const turns = [
      { number: 2, payload: { type: 'validate-setup', gameState: first } },
      { number: 30, payload: { type: 'gameplay-move', gameState: halftime } },
    ];
    mockPrisma.match.findUnique.mockResolvedValue({ id: 'm1', status: 'active', mode: 'async', turns });
    mockPrisma.teamSelection.findMany.mockResolvedValue([{ userId: 'user-1' }, { userId: 'user-2' }]);
    mockPrisma.$transaction.mockImplementation((fn) => fn(mockPrisma));
    mockPrisma.match.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.turn.findMany.mockResolvedValue(turns);
    vi.mocked(getUserTeamSide).mockResolvedValue('A');
    const positions = [6, 7, 8, 1, 2, 12, 13, 5, 6, 7, 8].map((y, i) => ({
      playerId: 'A' + (i + 1), x: i < 3 ? 12 : 6, y,
    }));
    return { halftime, positions, request: createReq({ body: {
      placedPlayers: positions.map(p => p.playerId), playerPositions: positions,
    } }) };
  }

  it('conserve la mi-temps, le score, la révision et le placement de l’adversaire', async () => {
    const { request, halftime } = prepare();
    request.body.playerPositions.push({ playerId: 'B1', x: 24, y: 7 });
    const res = createRes();
    await handleValidateSetup(request, res);
    expect(res.payload).toMatchObject({
      success: true, gameState: { half: 2, turn: 1, commandRevision: 21,
        score: { teamA: 1, teamB: 0 }, preMatch: { currentCoach: 'B' } },
    });
    expect(mockPrisma.match.update).toHaveBeenCalledWith({
      where: { id: 'm1' },
      data: { currentTurnUserId: 'user-2', currentTurnDeadline: null, lastMoveAt: expect.any(Date) },
    });
    const persisted = mockPrisma.turn.create.mock.calls[0][0].data;
    expect(persisted.number).toBe(31);
    expect(persisted.payload.gameState.players.find((p: any) => p.id === 'B1').pos)
      .toEqual(halftime.players.find(p => p.id === 'B1')!.pos);
  });

  it('refuse le mauvais coach sans journaliser de tour', async () => {
    const { request } = prepare();
    vi.mocked(getUserTeamSide).mockResolvedValue('B');
    const res = createRes();
    await handleValidateSetup(request, res);
    expect(res.statusCode).toBe(403);
    expect(mockPrisma.turn.create).not.toHaveBeenCalled();
  });

  it('refuse une case occupée sans journaliser de tour', async () => {
    const { request } = prepare();
    request.body.playerPositions[1] = { playerId: 'A2', x: 12, y: 6 };
    const res = createRes();
    await handleValidateSetup(request, res);
    expect(res.statusCode).toBe(400);
    expect(mockPrisma.turn.create).not.toHaveBeenCalled();
  });
});
