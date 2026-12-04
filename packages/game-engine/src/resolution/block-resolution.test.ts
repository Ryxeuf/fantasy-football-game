import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyMove,
  getLegalMoves,
  resetDiceNotifications,
  resumeBlockResolution,
  resumeLegacyBlockChoice,
  setBlockDiceNotificationCallback,
  setup,
  startBlockResolution,
} from '../index';
import type { BlockResult, GameState, TeamId } from '../core/types';
import type { JournalEntry, ResolutionResult } from './contracts';

const command = { type: 'BLOCK', playerId: 'A1', targetId: 'B1' } as const;
const pick = (result: BlockResult) => ({ ...command, type: 'BLOCK_CHOOSE', result }) as const;

function blockFixture(attackerStrength = 3, defenderStrength = 4): GameState {
  const state = setup();
  state.players = [
    { ...state.players[0], skills: [], pos: { x: 10, y: 7 }, st: attackerStrength },
    { ...state.players[2], skills: [], pos: { x: 11, y: 7 }, st: defenderStrength },
  ];
  return state;
}

function samples(...values: number[]) {
  let next = 0;
  return vi.fn(() => {
    if (next === values.length) throw new Error('Unexpected extra draw');
    return values[next++];
  });
}

function start(origin: GameState, rng: () => number) {
  return startBlockResolution(
    { origin, command, commandId: 'block-21', originRevision: 20, format: 'bb11' },
    'A',
    rng
  );
}

function waiting(result: ResolutionResult | { status: 'unsupported' }) {
  if (result.status !== 'waiting') throw new Error(`Expected waiting, got ${result.status}`);
  return result;
}

function completed(result: ResolutionResult | { status: 'unsupported' }) {
  if (result.status !== 'completed') throw new Error(`Expected completion, got ${result.status}`);
  return result;
}

const snapshot = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const token = (result: ReturnType<typeof waiting>) => ({
  decisionId: result.decision.id,
  expectedRevision: result.revision,
});
const dice = (journal: readonly JournalEntry[]) => journal.filter(entry => entry.kind === 'die');

afterEach(resetDiceNotifications);

describe('forces effectives et coach décisionnaire', () => {
  it('un seul dé résout immédiatement le blocage', () => {
    const origin = blockFixture(3, 3);
    const result = completed(start(origin, samples(0.35)));
    expect(dice(result.journal).map(die => die.value)).toEqual([3]);
    expect(snapshot(result.state)).toEqual(snapshot(applyMove(origin, command, samples(0.35))));
    expect(result.state.pendingPushChoice).toBeDefined();
  });

  it.each<[number, number, number, TeamId]>([
    [4, 3, 2, 'A'],
    [6, 3, 3, 'A'],
    [7, 3, 3, 'A'],
    [3, 4, 2, 'B'],
    [3, 6, 3, 'B'],
    [3, 7, 3, 'B'],
  ])('FOR %i contre %i ouvre %i choix au coach %s', (attacker, defender, count, coach) => {
    const result = waiting(
      start(blockFixture(attacker, defender), samples(...Array(count).fill(0.35)))
    );
    expect(result.decision).toMatchObject({ coach, required: true });
    expect(result.decision.options).toHaveLength(count);
    expect(result.state.currentPlayer).toBe('A');
  });

  it('applique un soutien offensif avant de déterminer qui choisit', () => {
    const origin = blockFixture(3, 3);
    origin.players.push({ ...origin.players[0], id: 'A2', pos: { x: 11, y: 8 } });
    const result = waiting(start(origin, samples(0, 0.75)));
    expect(result.decision.coach).toBe('A');
    expect(result.state.pendingBlock).toMatchObject({
      offensiveAssists: 1,
      totalStrength: 4,
      targetStrength: 3,
    });
    expect(snapshot(result.state)).toEqual(snapshot(applyMove(origin, command, samples(0, 0.75))));
  });
});

it('seul le défenseur résout un blocage à deux dés contre après rechargement', () => {
  const origin = blockFixture();
  const callback = vi.fn();
  setBlockDiceNotificationCallback(callback);
  const rng = samples(0, 0.75);
  const paused = waiting(start(origin, rng));
  const saved = snapshot(paused.replay);
  const answer = { ...token(paused), optionId: paused.decision.options[0].id };
  const noDraw = samples();
  expect(resumeBlockResolution(saved, 'A', answer, noDraw)).toMatchObject({ code: 'wrong-coach' });
  expect(
    resumeBlockResolution(saved, 'B', { ...answer, expectedRevision: 20 }, noDraw)
  ).toMatchObject({ code: 'stale-revision' });
  expect(
    resumeBlockResolution(saved, 'B', { ...answer, optionId: 'invented' }, noDraw)
  ).toMatchObject({ code: 'invalid-option' });
  expect(
    resumeLegacyBlockChoice(
      saved,
      'B',
      token(paused),
      { ...pick('PLAYER_DOWN'), targetId: 'B2' },
      noDraw
    )
  ).toMatchObject({ code: 'invalid-option' });
  expect(
    resumeLegacyBlockChoice(saved, 'B', token(paused), pick('PUSH_BACK'), noDraw)
  ).toMatchObject({ code: 'invalid-option' });
  expect(noDraw).not.toHaveBeenCalled();
  const next = samples(0, 0);
  const result = completed(resumeBlockResolution(saved, 'B', answer, next));
  expect(result.state.isTurnover).toBe(true);
  expect(dice(result.journal).map(die => [die.spec.purpose, die.value])).toEqual([
    ['block', 1],
    ['block', 5],
    ['armour', 1],
    ['armour', 1],
  ]);
  expect(result.events).toHaveLength(2);
  expect(next).toHaveBeenCalledTimes(2);
  expect(rng).toHaveBeenCalledTimes(2);
  expect(callback).not.toHaveBeenCalled();
  const legacy = applyMove(
    applyMove(origin, command, samples(0, 0.75)),
    pick('PLAYER_DOWN'),
    samples(0, 0)
  );
  expect(callback).toHaveBeenCalledTimes(2);
  expect(snapshot(result.state)).toEqual(snapshot(legacy));
});

it('conserve les identités de deux dés affichant Repoussé et adapte le choix par face', () => {
  const paused = waiting(start(blockFixture(4, 3), samples(0.35, 0.95)));
  const recorded = dice(paused.replay.journal);
  expect(recorded.map(die => die.value)).toEqual([3, 6]);
  expect(paused.decision.options).toHaveLength(2);
  expect(paused.decision.options.map(option => option.kind === 'die' && option.dieId)).toEqual(
    recorded.map(die => die.id)
  );
  expect(new Set(paused.decision.options.map(option => option.id)).size).toBe(2);
  expect(getLegalMoves(paused.state)).toEqual([pick('PUSH_BACK')]);
  const fromFace = completed(
    resumeLegacyBlockChoice(
      snapshot(paused.replay),
      'A',
      token(paused),
      pick('PUSH_BACK'),
      samples()
    )
  );
  const fromSecondDie = completed(
    resumeBlockResolution(
      snapshot(paused.replay),
      'A',
      {
        ...token(paused),
        optionId: paused.decision.options[1].id,
      },
      samples()
    )
  );
  expect(snapshot(fromFace.state)).toEqual(snapshot(fromSecondDie.state));
  expect(fromFace.journal).not.toEqual(fromSecondDie.journal);
  expect(fromFace.state.pendingPushChoice).toBeDefined();
});

it.each([false, true])('Esquive sur Bousculé lorsque Tacle est %s', tackle => {
  const origin = blockFixture(4, 3);
  origin.players[0].skills = tackle ? ['tackle'] : [];
  origin.players[1].skills = ['dodge'];
  const initial = waiting(start(origin, samples(0.55, 0)));
  const rng = tackle ? samples(0, 0) : samples();
  const selected = completed(
    resumeLegacyBlockChoice(snapshot(initial.replay), 'A', token(initial), pick('STUMBLE'), rng)
  );
  expect(Boolean(selected.state.players[1].stunned)).toBe(tackle);
  expect(rng).toHaveBeenCalledTimes(tackle ? 2 : 0);
  const legacy = applyMove(initial.state, pick('STUMBLE'), tackle ? samples(0, 0) : samples());
  expect(snapshot(selected.state)).toEqual(snapshot(legacy));
});

it('la compétence Blocage protège l’attaquant sur Les Deux Plaqués', () => {
  const origin = blockFixture(4, 3);
  origin.players[0].skills = ['block'];
  const paused = waiting(start(origin, samples(0.2, 0.75)));
  const result = completed(
    resumeLegacyBlockChoice(
      snapshot(paused.replay),
      'A',
      token(paused),
      pick('BOTH_DOWN'),
      samples(0, 0)
    )
  );
  expect(result.state.players[0].stunned).toBeFalsy();
  expect(result.state.players[1].stunned).toBe(true);
  expect(result.state.isTurnover).toBe(false);
});

it('journalise Répulsion et Intrépide avant le dé de blocage', () => {
  const origin = blockFixture(3, 4);
  origin.players[0].skills = ['dauntless'];
  origin.players[1].skills = ['foul-appearance'];
  const cancelled = completed(start(origin, samples(0)));
  expect(dice(cancelled.journal).map(die => die.spec.purpose)).toEqual(['foul-appearance']);
  const result = completed(start(origin, samples(0.75, 0.75, 0.35)));
  expect(dice(result.journal).map(die => die.spec.purpose)).toEqual([
    'foul-appearance',
    'dauntless',
    'block',
  ]);
  expect(snapshot(result.state)).toEqual(
    snapshot(applyMove(origin, command, samples(0.75, 0.75, 0.35)))
  );
});

it('le soutien défensif donne le choix au défenseur, y compris si le coach B attaque', () => {
  const origin = blockFixture(3, 3);
  origin.players[0].team = 'B';
  origin.players[1].team = 'A';
  origin.currentPlayer = 'B';
  origin.players.push({ ...origin.players[1], id: 'A2', pos: { x: 10, y: 8 } });
  const paused = waiting(
    startBlockResolution(
      { origin, command, commandId: 'side-b', originRevision: 20, format: 'bb11' },
      'B',
      samples(0.35, 0.95)
    )
  );
  expect(paused.decision.coach).toBe('A');
  expect(paused.state.pendingBlock).toMatchObject({
    defensiveAssists: 1,
    totalStrength: 3,
    targetStrength: 4,
  });
  expect(
    resumeLegacyBlockChoice(paused.replay, 'A', token(paused), pick('PUSH_BACK'), samples())
  ).toMatchObject({ status: 'completed' });
});

it('enregistre les dés de blessure par la foule lorsque la cible est poussée hors du terrain', () => {
  const origin = blockFixture(4, 3);
  origin.players[0].pos.x = 24;
  origin.players[1].pos.x = 25;
  const paused = waiting(start(origin, samples(0.75, 0.35)));
  const result = completed(
    resumeLegacyBlockChoice(paused.replay, 'A', token(paused), pick('POW'), samples(0, 0))
  );
  expect(dice(result.journal).map(die => die.spec.purpose)).toEqual([
    'block',
    'block',
    'crowd-injury',
    'crowd-injury',
  ]);
  expect(snapshot(result.state)).toEqual(
    snapshot(applyMove(paused.state, pick('POW'), samples(0, 0)))
  );
});

it('refuse un préfixe corrompu et écarte les suites hors de la tranche avant tout tirage', () => {
  const rng = samples();
  const invalid = { ...blockFixture(), isTurnover: true };
  expect(start(invalid, rng)).toMatchObject({ code: 'illegal-command' });
  const frenzy = blockFixture();
  frenzy.players[0].skills = ['frenzy'];
  expect(start(frenzy, rng)).toEqual({ status: 'unsupported' });
  const dumpOff = blockFixture();
  dumpOff.players[1].skills = ['dump-off'];
  dumpOff.players[1].hasBall = true;
  dumpOff.ball = { ...dumpOff.players[1].pos };
  dumpOff.players.push({
    ...dumpOff.players[1],
    skills: [],
    hasBall: false,
    id: 'B2',
    pos: { x: 13, y: 7 },
  });
  expect(start(dumpOff, rng)).toEqual({ status: 'unsupported' });
  const moved = { ...blockFixture(), playerActions: { A1: 'MOVE' as const } };
  expect(start(moved, rng)).toEqual({ status: 'unsupported' });
  const initial = waiting(start(blockFixture(4, 3), samples(0.35, 0.75)));
  const saved = snapshot(initial.replay);
  const journal = saved.journal.map(entry =>
    entry.kind === 'die' ? { ...entry, spec: { ...entry.spec, purpose: 'armour' } } : entry
  );
  expect(
    resumeBlockResolution(
      { ...saved, journal },
      'A',
      { ...token(initial), optionId: initial.decision.options[0].id },
      rng
    )
  ).toMatchObject({ code: 'trace-divergence' });
  expect(rng).not.toHaveBeenCalled();
});
