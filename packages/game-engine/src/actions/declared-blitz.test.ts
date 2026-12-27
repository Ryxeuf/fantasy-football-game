import { expect, it } from 'vitest';
import { applyMove, getLegalMoves } from './actions';
import { makePlayer, baseState } from '../__tests__/helpers';
import { canTeamBlitz } from '../core/game-state';

it.each([false, true])('déclare puis avance de plusieurs cases avant de bloquer (%s)', ogre => {
  const skills = ogre ? ['bone-head'] : [];
  const attacker = makePlayer({ skills, pm: 5 });
  const target = makePlayer({ team: 'B', id: 'B1', pos: { x: 9, y: 5 } });
  const initial = baseState([attacker, target], { currentPlayer: 'A', ball: { x: 15, y: 7 } });
  const rng = () => 0.8;
  const command = { type: 'DECLARE_MOVE' as const, playerId: attacker.id, blitz: true };
  let state = applyMove(initial, command, rng);
  expect(canTeamBlitz(state, 'A')).toBe(false);
  expect(applyMove(state, command, rng)).toBe(state);
  for (const x of [6, 7, 8])
    state = applyMove(state, { type: 'MOVE', playerId: attacker.id, to: { x, y: 5 } }, rng);
  const block = { type: 'BLOCK' as const, playerId: attacker.id, targetId: target.id };
  expect(getLegalMoves(state)).toContainEqual(block);
  const result = applyMove(state, block, rng);
  expect(result.teamBlitzCount.A).toBe(1);
  expect(result.players[0].pm).toBe(1);
  expect(result.declaredBlitzId).toBeUndefined();
  expect(result.gameLog.filter(l => l.details?.skill === 'bone-head').length).toBe(ogre ? 1 : 0);
});
