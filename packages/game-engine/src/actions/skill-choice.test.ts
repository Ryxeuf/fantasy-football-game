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
it('Tacle au départ et Pro seul ne donnent pas de relance automatique', () => {
  const opponent = makePlayer({ id: 'opp', team: 'B', skills: ['tackle'], pos: { x: 4, y: 5 } });
  expect(availableSkill(baseState([p, opponent]), p, 'dodge', p.pos)).toBeUndefined();
  const pro = makePlayer({ skills: ['pro'] });
  const result = handleDodgeRoll({ ...state, players: [pro] }, pro, pro.pos, to, () => 0, 0);
  expect(result.pendingReroll?.skill).toBe('pro');
  expect(result.isTurnover).toBe(false);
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


it('Pro est consommé après un échec du 3+ et aucune relance équipe ne suit', () => {
  const pro = makePlayer({ skills: ['pro', 'loner-4'] });
  const origin = { ...state, players: [pro], teamRerolls: { teamA: 2, teamB: 0 } };
  const wait = handleDodgeRoll(origin, pro, pro.pos, to, () => 0, 0);
  expect(wait.pendingReroll?.skill).toBe('pro');
  const done = handleRerollChoose(wait, yes, () => 0);
  expect(done.isTurnover).toBe(true);
  expect(done.players[0].usedRerollSkills).toContain('pro');
  expect(done.teamRerolls.teamA).toBe(2);
  expect(done.pendingReroll).toBeUndefined();
});

it('Pro peut relancer un sprint, mais pas un second jet après utilisation', () => {
  const runner = makePlayer({ pm: 0, skills: ['pro', 'loner-4'] });
  const origin = { ...state, players: [runner] };
  const wait = handleNormalMove(origin, runner, runner.pos, to, () => 0, 0);
  expect(wait.pendingReroll?.skill).toBe('pro');
  const dice = [0.34, 0.9];
  const done = handleRerollChoose(wait, yes, () => {
    if (!dice.length) throw Error('Dé supplémentaire inattendu');
    return dice.shift()!;
  });
  expect(dice).toHaveLength(0);
  expect(done.isTurnover).toBe(false);
  expect(done.players[0].usedRerollSkills).toEqual(['pro']);
  const next = handleNormalMove(done, done.players[0], to, { x: 7, y: 5 }, () => 0, 0);
  expect(next.pendingReroll).toBeUndefined();
  expect(next.isTurnover).toBe(true);
});

it('un refus permet de passer d’une compétence à Pro, puis à l’équipe sans jeter de dé', () => {
  const runner = makePlayer({ skills: ['pro', 'dodge'] });
  const origin = { ...state, players: [runner], teamRerolls: { teamA: 2, teamB: 0 } };
  const wait = handleDodgeRoll(origin, runner, runner.pos, to, () => 0, 0);
  expect(wait.pendingReroll).toMatchObject({ skill: 'dodge', proFallback: true });
  const no = { ...yes, useReroll: false };
  const noDice = () => { throw Error('Dé inattendu'); };
  const pro = handleRerollChoose(wait, no, noDice);
  expect(pro.pendingReroll?.skill).toBe('pro');
  const team = handleRerollChoose(pro, no, noDice);
  expect(team.pendingReroll?.skill).toBeUndefined();
  expect(team.pendingReroll).toBeTruthy();
  const done = handleRerollChoose(team, yes, () => 0.9);
  expect(done.teamRerolls.teamA).toBe(1);
  expect(done.players[0].usedRerollSkills).toBeUndefined();
});

it('Pro ne remplace pas Prise sûre quand le jet n’a pas lieu pendant son propre tour', () => {
  const player = makePlayer({ skills: ['pro'] });
  const wait = handleBallPickup({ ...state, currentPlayer: 'B', players: [player], ball: player.pos }, player, () => 0, 0);
  expect(wait.pendingReroll).toBeUndefined();
});

it('Pro est proposé pour un ramassage ordinaire et le ballon reste sur la case avant le choix', () => {
  const player = makePlayer({ skills: ['pro'] });
  const wait = handleBallPickup({ ...state, players: [player], ball: player.pos }, player, () => 0, 0);
  expect(wait.pendingReroll?.skill).toBe('pro');
  expect(wait.ball).toEqual(player.pos);
  const done = handleRerollChoose(wait, yes, () => 0.9);
  expect(done.players[0].hasBall).toBe(true);
  expect(done.players[0].usedRerollSkills).toEqual(['pro']);
});
