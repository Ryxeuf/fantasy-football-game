import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyMove, getLegalMoves } from '../actions/actions';
import { setup } from '../core/game-state';
import type { GameRuleset } from '../core/ruleset';
import type { GameState } from '../core/types';
import { resetDiceNotifications, setDiceNotificationCallback } from '../utils/dice-notifications';
import { resumeDodgeResolution, startDodgeResolution } from '../index';
import type { JournalEntry, ResolutionResult } from './contracts';

const command = { type: 'MOVE', playerId: 'A1', to: { x: 11, y: 7 } } as const;
const use = { type: 'REROLL_CHOOSE', useReroll: true } as const;
const decline = { type: 'REROLL_CHOOSE', useReroll: false } as const;

function fixture(ruleset: GameRuleset = 'season_3', skills: string[] = []): GameState {
  const origin = setup();
  const attacker = { ...origin.players[0], skills, pos: { x: 10, y: 7 }, ag: 3 };
  const defender = { ...origin.players[2], skills: [], pos: { x: 9, y: 7 } };
  return { ...origin, ruleset, players: [attacker, defender] };
}

function start(origin: GameState, rng: () => number) {
  return startDodgeResolution(
    { origin, command, commandId: 'move-21', originRevision: 20, format: 'bb11' },
    'A',
    rng
  );
}

function waiting(result: ResolutionResult | { status: 'unsupported' }) {
  if (result.status !== 'waiting') throw new Error(`Expected waiting, got ${result.status}`);
  return result;
}

function token(result: ReturnType<typeof waiting>) {
  return { decisionId: result.decision.id, expectedRevision: result.revision };
}

function samples(...values: number[]) {
  let next = 0;
  return vi.fn(() => {
    if (next === values.length) throw new Error('Unexpected extra draw');
    return values[next++];
  });
}

function dice(journal: readonly JournalEntry[]) {
  return journal.flatMap(entry =>
    entry.kind === 'die' ? [[entry.spec.purpose, entry.spec.faces, entry.value]] : []
  );
}

const snapshot = <T>(value: T): T => JSON.parse(JSON.stringify(value));

afterEach(resetDiceNotifications);

describe.each<GameRuleset>(['season_2', 'season_3'])('esquive rejouable (%s)', ruleset => {
  it.each([
    {
      name: 'refus',
      move: decline,
      tail: [0, 0],
      expected: [
        ['armour', 6, 1],
        ['armour', 6, 1],
      ],
    },
    { name: 'relance réussie', move: use, tail: [0.75], expected: [['dodge-team-reroll', 6, 5]] },
    {
      name: 'relance ratée',
      move: use,
      tail: [0.2, 0, 0],
      expected: [
        ['dodge-team-reroll', 6, 2],
        ['armour', 6, 1],
        ['armour', 6, 1],
      ],
    },
  ])('correspond au moteur après sauvegarde et $name', ({ move, tail, expected }) => {
    const origin = fixture(ruleset);
    const rng = samples(0.2, ...tail);
    const pending = waiting(start(origin, rng));
    const legacy = applyMove(origin, command, () => 0.2);
    expect(snapshot(pending.state)).toEqual(snapshot(legacy));
    expect(getLegalMoves(pending.state)).toEqual([use, decline]);
    expect(pending.events).toHaveLength(1);
    const completed = resumeDodgeResolution(
      snapshot(pending.replay),
      'A',
      token(pending),
      move,
      rng
    );
    if (completed.status !== 'completed')
      throw new Error(`Expected completion, got ${completed.status}`);
    expect(snapshot(completed.state)).toEqual(snapshot(applyMove(legacy, move, samples(...tail))));
    expect(dice(completed.journal)).toEqual([['dodge', 6, 2], ...expected]);
    expect(rng).toHaveBeenCalledTimes(1 + tail.length);
    expect(completed.events).toHaveLength(tail.length);
    expect(completed.events.every(event => event.id !== pending.events[0].id)).toBe(true);
  });
});

it('achève une esquive réussie dès la commande et laisse les callbacks UI hors du rejeu', () => {
  const callback = vi.fn();
  setDiceNotificationCallback(callback);
  const origin = fixture();
  const result = start(origin, samples(0.75));
  expect(result).toMatchObject({ status: 'completed', events: [{ type: 'die-rolled' }] });
  expect(callback).not.toHaveBeenCalled();
  const legacy = applyMove(origin, command, () => 0.75);
  expect(callback).toHaveBeenCalledTimes(1);
  expect(result).toMatchObject({ state: snapshot(legacy) });
});

it('rejoue les dés de Poursuite avant la réponse de relance', () => {
  const origin = fixture();
  origin.players[1].skills = ['shadowing'];
  const rng = samples(0.2, 0.99, 0.99, 0.75);
  const initial = waiting(start(origin, rng));
  expect(dice(initial.replay.journal)).toEqual([
    ['dodge', 6, 2],
    ['shadowing', 6, 6],
    ['shadowing', 6, 6],
  ]);
  expect(initial.state.players[1].pos).toEqual({ x: 10, y: 7 });
  const result = resumeDodgeResolution(snapshot(initial.replay), 'A', token(initial), use, rng);
  expect(result).toMatchObject({
    status: 'completed',
    events: [{ payload: { purpose: 'dodge-team-reroll' } }],
  });
  expect(rng).toHaveBeenCalledTimes(4);
});

it('conserve la relance de compétence dans le format Sevens', () => {
  const origin = { ...fixture('season_3', ['dodge']), width: 20, height: 11 };
  const initial = startDodgeResolution(
    { origin, command, commandId: 'sevens', originRevision: 20, format: 'sevens' },
    'A',
    samples(0.2)
  );
  const pending = waiting(initial);
  expect(pending.decision.rule).toBe("dodge-reroll");
  const result = resumeDodgeResolution(snapshot(pending.replay), "A", token(pending), use, samples(0.75));
  if (result.status !== 'completed') throw new Error(`Expected completion, got ${result.status}`);
  expect(dice(result.journal)).toEqual([
    ['dodge', 6, 2],
    ['dodge-skill-reroll', 6, 5],
  ]);
  expect(result.state.teamRerolls.teamA).toBe(3);
});

it('applique la chute directement en l’absence de relance disponible', () => {
  const origin = { ...fixture(), teamRerolls: { teamA: 0, teamB: 3 } };
  const result = start(origin, samples(0.2, 0, 0));
  if (result.status !== 'completed') throw new Error(`Expected completion, got ${result.status}`);
  expect(dice(result.journal)).toEqual([
    ['dodge', 6, 2],
    ['armour', 6, 1],
    ['armour', 6, 1],
  ]);
  expect(result.state).toMatchObject({ isTurnover: true });
});

it('enregistre un jet de Solitaire avant la relance de l’équipe', () => {
  const state = fixture('season_3', ['loner-4']);
  const initial = waiting(start(state, samples(0.2)));
  const rng = samples(0.75, 0.75);
  const result = resumeDodgeResolution(snapshot(initial.replay), 'A', token(initial), use, rng);
  if (result.status !== 'completed') throw new Error(`Expected completion, got ${result.status}`);
  expect(dice(result.journal)).toEqual([
    ['dodge', 6, 2],
    ['loner', 6, 5],
    ['dodge-team-reroll', 6, 5],
  ]);
  expect(result.state.teamRerolls.teamA).toBe(2);
});

it('enregistre l’armure, la blessure, la gravité et le rebond de balle avec leurs faces', () => {
  const state = fixture();
  state.players[0].hasBall = true;
  state.ball = { ...state.players[0].pos };
  const initial = waiting(start(state, samples(0.2)));
  const result = resumeDodgeResolution(
    snapshot(initial.replay),
    'A',
    token(initial),
    decline,
    samples(0.99, 0.99, 0.99, 0.99, 0, 0, 0.5, 0, 0)
  );
  if (result.status !== 'completed') throw new Error(`Expected completion, got ${result.status}`);
  expect(dice(result.journal).slice(1)).toEqual([
    ['armour', 6, 6],
    ['armour', 6, 6],
    ['injury', 6, 6],
    ['injury', 6, 6],
    ['casualty', 16, 1],
    ['ball-direction', 8, 1],
    ['throw-in-direction', 3, 2],
    ['throw-in-distance', 6, 1],
    ['throw-in-distance', 6, 1],
  ]);
  expect(snapshot(result.state)).toEqual(
    snapshot(applyMove(initial.state, decline, samples(0.99, 0.99, 0.99, 0.99, 0, 0, 0.5, 0, 0)))
  );
});

it('rejette un mauvais coach, un coup différent, une ancienne révision et un préfixe corrompu', () => {
  const initial = waiting(start(fixture(), samples(0.2)));
  const saved = snapshot(initial.replay);
  const current = token(initial);
  const rng = samples();
  expect(resumeDodgeResolution(saved, 'B', current, use, rng)).toMatchObject({
    code: 'wrong-coach',
  });
  expect(resumeDodgeResolution(saved, 'A', current, command, rng)).toMatchObject({
    code: 'invalid-option',
  });
  expect(
    resumeDodgeResolution(saved, 'A', { ...current, expectedRevision: 20 }, use, rng)
  ).toMatchObject({ code: 'stale-revision' });
  const journal = saved.journal.map(entry =>
    entry.kind === 'die' ? { ...entry, spec: { ...entry.spec, purpose: 'armour' } } : entry
  );
  expect(resumeDodgeResolution({ ...saved, journal }, 'A', current, use, rng)).toMatchObject({
    code: 'trace-divergence',
  });
  expect(resumeDodgeResolution(saved, 'A', current, null, rng)).toMatchObject({
    code: 'invalid-option',
  });
  expect(rng).not.toHaveBeenCalled();
});

it('laisse au dispatcher les coups hors du pilote et rejette un déplacement illégal sans lancer de dé', () => {
  const rng = samples();
  const invalid = { ...fixture(), isTurnover: true };
  expect(start(invalid, rng)).toEqual({ status: 'rejected', code: 'illegal-command' });
  expect(start(fixture('season_3', ['bone-head']), rng)).toEqual({ status: 'unsupported' });
  const exhausted = fixture();
  exhausted.players[0].pm = 0;
  exhausted.players.push({ ...exhausted.players[0], id: 'A2', pm: 3, pos: { x: 4, y: 7 } });
  expect(start(exhausted, rng)).toEqual({ status: 'unsupported' });
  expect(rng).not.toHaveBeenCalled();
});

it('termine les rebonds bornés même lorsque le ballon reste entre deux joueurs au sol', () => {
  const origin = fixture();
  origin.players[0].hasBall = true;
  origin.ball = { ...origin.players[0].pos };
  origin.players.push({ ...origin.players[1], id: 'B2', stunned: true, pos: { x: 12, y: 7 } });
  const pending = waiting(start(origin, samples(0.2)));
  const tail = [0, 0, ...Array.from({ length: 64 }, (_, step) => (step % 2 === 0 ? 0.26 : 0.76))];
  const result = resumeDodgeResolution(
    pending.replay,
    'A',
    token(pending),
    decline,
    samples(...tail)
  );
  if (result.status !== 'completed') throw new Error(JSON.stringify(result));
  expect(dice(result.journal).filter(([purpose]) => purpose === 'ball-direction')).toHaveLength(64);
  expect(snapshot(result.state)).toEqual(
    snapshot(applyMove(pending.state, decline, samples(...tail)))
  );
});



it('Pro V3 : journalise le contrôle et la relance sans Solitaire après rechargement', () => {
  const origin = fixture('season_3', ['pro', 'loner-4']);
  const pending = waiting(start(origin, samples(0.2)));
  expect(pending.replay.engineVersion).toBe('dodge-v2');
  expect(pending.decision.rule).toBe('pro-reroll');
  const rng = samples(0.34, 0.75);
  const result = resumeDodgeResolution(snapshot(pending.replay), 'A', token(pending), use, rng);
  if (result.status !== 'completed') throw new Error(result.status);
  expect(dice(result.journal)).toEqual([
    ['dodge', 6, 2], ['pro-check', 6, 3], ['dodge-skill-reroll', 6, 5],
  ]);
  expect(result.state.teamRerolls.teamA).toBe(3);
  expect(result.state.players[0].usedRerollSkills).toEqual(['pro']);
});

it('Pro V3 : refus de la compétence dédiée puis de Pro avant relance équipe', () => {
  const pending = waiting(start(fixture('season_3', ['pro', 'dodge']), samples(0.2)));
  const pro = waiting(resumeDodgeResolution(snapshot(pending.replay), 'A', token(pending), decline, samples()));
  expect(pro.decision.rule).toBe('pro-reroll');
  const team = waiting(resumeDodgeResolution(snapshot(pro.replay), 'A', token(pro), decline, samples()));
  expect(team.decision.rule).toBe('team-reroll');
  expect(team.decision.id).not.toBe(pending.decision.id);
  const result = resumeDodgeResolution(snapshot(team.replay), 'A', token(team), use, samples(0.75));
  if (result.status !== 'completed') throw new Error(result.status);
  expect(dice(result.journal)).toEqual([['dodge', 6, 2], ['dodge-team-reroll', 6, 5]]);
  expect(result.state.teamRerolls.teamA).toBe(2);
});

it('Pro V3 : permet une décision de ramassage sans esquive et reprend avec le même jet', () => {
  const origin = fixture('season_3', ['pro']);
  origin.players[1].pos = { x: 2, y: 2 };
  origin.ball = command.to;
  const pending = waiting(start(origin, samples(0.2)));
  expect(pending.state.pendingReroll?.rollType).toBe('pickup');
  expect(pending.decision.rule).toBe('pro-reroll');
  const result = resumeDodgeResolution(snapshot(pending.replay), 'A', token(pending), use, samples(0.34, 0.75));
  if (result.status !== 'completed') throw new Error(result.status);
  expect(result.state.players[0].hasBall).toBe(true);
});

it('une ancienne décision dodge-v1 reste rejouable même si le joueur possède Pro', () => {
  const pending = waiting(start(fixture(), samples(0.2)));
  const saved = snapshot(pending.replay);
  saved.origin.players[0].skills = ['pro'];
  const result = resumeDodgeResolution(saved, 'A', token(pending), use, samples(0.75));
  if (result.status !== 'completed') throw new Error(result.status);
  expect(dice(result.journal)).toEqual([['dodge', 6, 2], ['dodge-team-reroll', 6, 5]]);
});

it('Pro V3 : un sprint sans esquive est journalisé et suspendu après un échec', () => {
  const origin = fixture('season_3', ['pro']);
  origin.players[1].pos = { x: 2, y: 2 };
  origin.players[0].pm = 0;
  origin.playerActions = { A1: 'MOVE' };
  origin.players.push({ ...setup().players[1], pos: { x: 5, y: 5 } });
  const pending = waiting(start(origin, samples(0)));
  expect(pending.state.pendingReroll?.rollType).toBe('gfi');
  const result = resumeDodgeResolution(snapshot(pending.replay), 'A', token(pending), use, samples(0.34, 0.75));
  if (result.status !== 'completed') throw new Error(result.status);
  expect(result.state.players[0].usedRerollSkills).toContain('pro');
  expect(dice(result.journal).map(([purpose]) => purpose)).toEqual(['rush', 'pro-check', 'rush']);
});

it('une case sans risque conserve le chemin rapide même avec Pro', () => {
  const origin = fixture('season_3', ['pro']);
  origin.players[1].pos = { x: 2, y: 2 };
  expect(start(origin, samples())).toEqual({ status: 'unsupported' });
});
