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


it.each([0, 0.8])('pays the block with a sprint when movement is exhausted (%s)', roll => {
  const attacker = makePlayer({ pm: 0, gfiUsed: 1, st: 4 });
  const target = makePlayer({ team: 'B', id: 'B1', pos: { x: 6, y: 5 } });
  const state = baseState([attacker, target], {
    currentPlayer: 'A', ball: { x: 15, y: 7 }, playerActions: { [attacker.id]: 'MOVE' },
    declaredBlitzId: attacker.id, teamBlitzCount: { A: 1, B: 0 },
    teamRerolls: { teamA: 0, teamB: 0 },
  });
  const block = { type: 'BLOCK' as const, playerId: attacker.id, targetId: target.id };
  expect(getLegalMoves(state)).toContainEqual(block);
  const result = applyMove(state, block, () => roll);
  expect(result.players[0].gfiUsed).toBe(2);
  expect(result.players[0].pm).toBe(0);
  expect(result.players[0].pos).toEqual(attacker.pos);
  expect(result.teamBlitzCount.A).toBe(1);
  if (roll === 0) {
    expect(result.isTurnover).toBe(true);
    expect(result.pendingBlock).toBeUndefined();
  } else {
    expect(result.pendingBlock?.targetId).toBe(target.id);
    expect(result.declaredBlitzId).toBeUndefined();
  }
  expect(attacker.gfiUsed).toBe(1);
});

it('resumes the same blitz target after rerolling the sprint without paying twice', () => {
  const attacker = makePlayer({ pm: 0, gfiUsed: 1, st: 4, skills: ['sure-feet'] });
  const target = makePlayer({ team: 'B', id: 'B1', pos: { x: 6, y: 5 } });
  const state = baseState([attacker, target], {
    currentPlayer: 'A', ball: { x: 15, y: 7 },
    playerActions: { [attacker.id]: 'MOVE' }, declaredBlitzId: attacker.id,
    teamBlitzCount: { A: 1, B: 0 },
  });
  const block = { type: 'BLOCK' as const, playerId: attacker.id, targetId: target.id };
  const failed = applyMove(state, block, () => 0);
  expect(failed.pendingReroll?.blitzTargetId).toBe(target.id);
  expect(failed.pendingBlock).toBeUndefined();
  const result = applyMove(failed, { type: 'REROLL_CHOOSE', useReroll: true }, () => 0.8);
  expect(result.pendingReroll).toBeUndefined();
  expect(result.pendingBlock?.targetId).toBe(target.id);
  expect(result.players[0].gfiUsed).toBe(2);
  expect(result.players[0].pm).toBe(0);
  expect(result.teamBlitzCount.A).toBe(1);
});

it('does not offer a blitz block after all sprints are used', () => {
  const attacker = makePlayer({ pm: 0, gfiUsed: 2 });
  const target = makePlayer({ team: 'B', id: 'B1', pos: { x: 6, y: 5 } });
  const state = baseState([attacker, target], {
    currentPlayer: 'A', playerActions: { [attacker.id]: 'MOVE' }, declaredBlitzId: attacker.id,
  });
  const block = { type: 'BLOCK' as const, playerId: attacker.id, targetId: target.id };
  expect(getLegalMoves(state)).not.toContainEqual(block);
  expect(applyMove(state, block, () => 0.8)).toBe(state);
});
