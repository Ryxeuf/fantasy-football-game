import { it, expect } from 'vitest';
import { makePlayer, baseState } from '../__tests__/helpers';
import { handleDodgeRoll, handleNormalMove } from './move-handlers';
import { handleRerollChoose } from './reroll-choose-handler';
import { handleBallPickup } from './ball-pickup';
import { availableSkill } from './skill-choice';

const p = makePlayer({ skills: ['dodge', 'sure-feet', 'sure-hands', 'loner-4'] });
const to = { x: 6, y: 5 };
const state = baseState([p], { ruleset: 'season_3', teamRerolls: { teamA: 0, teamB: 0 }, ball: undefined });
const yes = { type: 'REROLL_CHOOSE', useReroll: true } as const;

it('dodge · choix persistant sans Solitaire ni dépense équipe', () => {
  const wait = handleDodgeRoll(state, p, p.pos, to, () => 0, 0);
  expect(wait.pendingReroll?.skill).toBe('dodge');
  let rolls = 0;
  const done = handleRerollChoose(JSON.parse(JSON.stringify(wait)), yes, () => { rolls++; return 0.9; });
  expect(rolls).toBe(1);
  expect(done.rerollUsedThisTurn).toBeFalsy();
  expect(availableSkill(done, done.players[0], 'dodge')).toBeUndefined();
  expect(p.usedRerollSkills).toBeUndefined();
  expect(handleRerollChoose(done, yes, () => 0)).toBe(done);
});
it('Tacle au départ et Pro seul ne donnent pas de relance gratuite', () => {
  const opponent = makePlayer({ id: 'opp', team: 'B', skills: ['tackle'], pos: { x: 4, y: 5 } });
  expect(availableSkill(baseState([p, opponent]), p, 'dodge', p.pos)).toBeUndefined();
  const pro = makePlayer({ skills: ['pro'] });
  const result = handleDodgeRoll({ ...state, players: [pro] }, pro, pro.pos, to, () => 0, 0);
  expect(result.pendingReroll).toBeUndefined();
  expect(result.isTurnover).toBe(true);
});
it('sure-feet · refus et échec sans seconde relance équipe', () => {
  const runner = { ...p, pm: 0 };
  const wait = handleNormalMove({ ...state, players: [runner], teamRerolls: { teamA: 2, teamB: 2 } }, runner, p.pos, to, () => 0, 0);
  expect(wait.pendingReroll?.skill).toBe('sure-feet');
  for (const useReroll of [true, false]) {
    const done = handleRerollChoose(wait, { ...yes, useReroll }, () => 0);
    expect(done.pendingReroll).toBeUndefined();
    expect(done.teamRerolls.teamA).toBe(2);
    expect(done.isTurnover).toBe(true);
  }
});
it('sprint distinct après relance d’esquive', () => {
  const runner = { ...p, pm: 0 };
  const wait = handleDodgeRoll({ ...state, players: [runner] }, runner, p.pos, to, () => 0, 0);
  const dice = [0.9, 0];
  const rush = handleRerollChoose(wait, yes, () => dice.shift() ?? 0);
  expect(rush.pendingReroll?.skill).toBe('sure-feet');
});
it('sure-hands · propose puis résout le ramassage', () => {
  const wait = handleBallPickup({ ...state, ball: p.pos }, p, () => 0, 0);
  expect(wait.pendingReroll?.skill).toBe('sure-hands');
  expect(handleRerollChoose(wait, yes, () => 0.9).players[0].hasBall).toBe(true);
});
