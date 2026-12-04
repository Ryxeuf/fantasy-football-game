import { describe, expect, it, vi } from 'vitest';
import { applyMove } from '../actions/actions';
import { setup } from '../core/game-state';
import type { GameRuleset } from '../core/ruleset';
import { calculateBlockDiceCount, getBlockDiceChooser } from '../mechanics/blocking';

const seasons: GameRuleset[] = ['season_2', 'season_3'];

describe.each(seasons)('résolution historique sur le terrain standard (%s)', ruleset => {
  it.each([true, false])('conserve le jet initial lors du choix de relance (%s)', useReroll => {
    const state = setup();
    const attacker = { ...state.players[0], skills: [], pos: { x: 10, y: 7 }, ag: 3 };
    const defender = { ...state.players[4], team: 'B' as const, skills: [], pos: { x: 9, y: 7 } };
    const from = attacker.pos;
    const to = { x: 11, y: 7 };
    const original = { ...state, ruleset, players: [attacker, defender] };
    const waiting = applyMove(original, { type: 'MOVE', playerId: attacker.id, to }, () => 0.2);

    expect(waiting.lastDiceResult).toMatchObject({ type: 'dodge', diceRoll: 2, targetNumber: 3 });
    expect(waiting.pendingReroll).toMatchObject({ rollType: 'dodge', team: 'A', from });
    expect(waiting.teamRerolls.teamA).toBe(3);

    const restored = JSON.parse(JSON.stringify(waiting)) as typeof waiting;
    const rng = vi.fn(() => (useReroll ? 0.75 : 0));
    const result = applyMove(restored, { type: 'REROLL_CHOOSE', useReroll }, rng);

    expect(result.pendingReroll).toBeUndefined();
    expect(result.teamRerolls.teamA).toBe(useReroll ? 2 : 3);
    expect(result.isTurnover).toBe(!useReroll);
    expect(result.players[0].pos).toEqual(to);
    expect(original.players[0].pos).toEqual(from);
    expect(original.teamRerolls.teamA).toBe(3);
    if (useReroll) {
      expect(result.lastDiceResult).toMatchObject({ type: 'dodge', diceRoll: 5, success: true });
      expect(rng).toHaveBeenCalledTimes(1);
    }
  });
});

describe('seuils de dés du moteur actuel, indépendants du ruleset', () => {
  // Le moteur utilise >= 2×, tandis que le bundle Phone Bowl observé utilise > 2×.
  it.each([
    [3, 3, 1, 'attacker'],
    [4, 3, 2, 'attacker'],
    [6, 3, 3, 'attacker'],
    [7, 3, 3, 'attacker'],
    [3, 4, 2, 'defender'],
    [3, 6, 3, 'defender'],
    [3, 7, 3, 'defender'],
  ])('FOR %i contre %i : %i dé(s), choix %s', (attacker, defender, count, chooser) => {
    expect(calculateBlockDiceCount(attacker, defender)).toBe(count);
    expect(getBlockDiceChooser(attacker, defender)).toBe(chooser);
  });
});
