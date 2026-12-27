import { describe, expect, it, vi } from 'vitest';
import { applyMove } from './actions';
import { makePlayer, baseState } from '../__tests__/helpers';
import { canSecureBall } from './secure-ball';
import { getLegalMoves } from './legal-moves';

const ball = { x: 7, y: 5 };
const player = makePlayer({ ag: 5 });
const setup = () =>
  baseState([player], {
    ruleset: 'season_3',
    currentPlayer: 'A',
    ball,
    teamRerolls: { teamA: 1, teamB: 1 },
  });
const walk = (x: number, secureBall = false) => ({
  type: 'MOVE' as const,
  playerId: player.id,
  to: { x, y: 5 },
  secureBall,
});

describe('ramassage et sécurisation', () => {
  it.each([false, true])('attend la décision avant tout rebond (sécuriser %s)', secure => {
    const rng = vi.fn(() => 0);
    const step = applyMove(setup(), walk(6, secure), rng);
    const pending = applyMove(step, walk(7), rng);
    expect(pending.pendingReroll?.rollType).toBe('pickup');
    expect(pending.ball).toEqual(ball);
    expect(rng).toHaveBeenCalledTimes(1);
    expect(applyMove(pending, { type: 'END_TURN' }, rng)).toBe(pending);
    const success = applyMove(pending, { type: 'REROLL_CHOOSE', useReroll: true }, () => 0.99);
    expect(success.players[0].hasBall).toBe(true);
    expect(success.players[0].pm === 0).toBe(secure);
    expect(success.ball).toBeUndefined();
    for (const useReroll of [false, true]) {
      const fail = applyMove(pending, { type: 'REROLL_CHOOSE', useReroll }, () => 0);
      expect(fail.isTurnover).toBe(true);
      expect(fail.ball).not.toEqual(ball);
    }
  });
  it('réussit sur 2 et termine uniquement cette activation', () => {
    const step = applyMove(setup(), walk(6, true), () => 0.2);
    expect(step.secureBallPlayerId).toBe(player.id);
    const result = applyMove(step, walk(7), () => 0.2);
    expect(result.players[0].hasBall).toBe(true);
    expect(result.players[0].pm).toBe(0);
    expect(result.isTurnover).toBe(false);
    expect(result.secureBallUsed).toBe(true);
    expect(applyMove(result, { type: 'END_TURN' }, () => 0.5).secureBallUsed).toBeFalsy();
    expect(
      applyMove(step, { type: 'END_PLAYER_TURN', playerId: player.id }, () => 0.5).isTurnover
    ).toBe(true);
    expect(getLegalMoves(step).some(m => m.type === 'MOVE')).toBe(true);
  });
  it('exclut la saison 2, les gros bras, un ballon inaccessible ou marqué à deux cases', () => {
    const state = setup();
    expect(canSecureBall({ ...state, ruleset: 'season_2' }, player)).toBe(false);
    expect(canSecureBall(state, { ...player, position: 'human_ogre' })).toBe(false);
    expect(canSecureBall({ ...state, ball: { x: 20, y: 5 } }, player)).toBe(false);
    const opponent = makePlayer({ id: 'B', team: 'B', pos: { x: 9, y: 5 } });
    const marked = { ...state, players: [player, opponent] };
    expect(applyMove(marked, walk(6, true), () => 0)).toBe(marked);
    expect(canSecureBall({ ...marked, hypnotizedPlayers: ['B'] }, player)).toBe(true);
  });
});
