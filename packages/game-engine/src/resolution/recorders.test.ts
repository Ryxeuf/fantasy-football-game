import { describe, expect, it, vi } from 'vitest';
import type { DecisionSpec, DieSpec } from './contracts';
import { checkAnswer, checkDecision } from './decision-manager';
import { checkRecordedDie, drawDie } from './dice-recorder';

const die: DieSpec = { key: 'dodge/0', faces: 6, purpose: 'dodge', actor: 'A1' };
const decision: DecisionSpec = {
  key: 'dodge/reroll',
  rule: 'team-reroll',
  coach: 'A',
  required: false,
  options: [
    { id: 'yes', kind: 'accept' },
    { id: 'no', kind: 'decline' },
  ],
};

describe('dice recorder', () => {
  it('draws once from the injected source only for a new roll', () => {
    const rng = vi.fn(() => 0.2);
    expect(drawDie(die, rng)).toBe(2);
    expect(checkRecordedDie(die, { ...die }, 2)).toBe(2);
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it.each([{ key: 'armour/0' }, { purpose: 'armour' }, { faces: 8 }, { actor: 'B1' }])(
    'rejects a changed roll identity (%o)',
    change => {
      expect(() => checkRecordedDie(die, { ...die, ...change }, 2)).toThrow('dodge/0');
    }
  );

  it.each([0, 7, 2.5, NaN])('rejects recorded die value %s', value => {
    expect(() => checkRecordedDie(die, die, value)).toThrow('dodge/0');
  });

  it('refuses invalid dice and random values', () => {
    const rng = vi.fn(() => 1);
    expect(() => drawDie({ ...die, faces: 0 }, rng)).toThrow('dodge/0');
    expect(rng).not.toHaveBeenCalled();
    expect(() => drawDie(die, rng)).toThrow('dodge/0');
  });
});

describe('decision manager', () => {
  it('checks the coach and resolves only an offered option', () => {
    expect(checkAnswer(decision, 'A', 'no')).toEqual(decision.options[1]);
    expect(checkAnswer(decision, 'B', 'yes')).toBe('wrong-coach');
    expect(checkAnswer(decision, 'A', 'invented')).toBe('invalid-option');
  });

  it('rejects decline on a required decision and duplicate option identities', () => {
    expect(() => checkDecision({ ...decision, required: true })).toThrow('dodge/reroll');
    expect(() =>
      checkDecision({ ...decision, options: [decision.options[0], decision.options[0]] })
    ).toThrow('dodge/reroll');
  });

  it('checks targeted options at runtime', () => {
    expect(() =>
      checkDecision({ ...decision, options: [{ id: 'p', kind: 'player', playerId: '' }] })
    ).toThrow('dodge/reroll');
    expect(() =>
      checkDecision({
        ...decision,
        options: [{ id: 's', kind: 'square', position: { x: 1.5, y: 2 } }],
      })
    ).toThrow('dodge/reroll');
  });
});
