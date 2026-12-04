import { describe, expect, it, vi } from 'vitest';
import { applyMove } from '../actions/actions';
import { setup } from '../core/game-state';
import { getLegalMoves } from '../actions/legal-moves';
import type { GameRuleset } from '../core/ruleset';
import { calculateBlockDiceCount, getBlockDiceChooser } from '../mechanics/blocking';

import { resumeResolution, startResolution } from './command-runner';
import type { ResolutionRunner, ResolutionStart } from './contracts';

const seasons: GameRuleset[] = ['season_2', 'season_3'];

function dodgeFixture(ruleset: GameRuleset) {
  const state = setup();
  const attacker = { ...state.players[0], skills: [], pos: { x: 10, y: 7 }, ag: 3 };
  const defender = { ...state.players[4], team: 'B' as const, skills: [], pos: { x: 9, y: 7 } };
  return {
    origin: { ...state, ruleset, players: [attacker, defender] },
    command: { type: 'MOVE', playerId: attacker.id, to: { x: 11, y: 7 } } as const,
  };
}

describe.each(seasons)('résolution historique sur le terrain standard (%s)', ruleset => {
  it.each([true, false])('conserve le jet initial lors du choix de relance (%s)', useReroll => {
    const { origin: original, command } = dodgeFixture(ruleset);
    const from = original.players[0].pos;
    const to = command.to;
    const waiting = applyMove(original, command, () => 0.2);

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

describe.each(seasons)('comparaison du prototype avec l’esquive (%s)', ruleset => {
  it('retrouve l’état du moteur pour un 2 suivi d’une relance à 5', () => {
    const { origin, command } = dodgeFixture(ruleset);
    const start: ResolutionStart = {
      commandId: 'dodge',
      origin,
      command,
      originRevision: 4,
      format: 'bb11',
    };
    const rng = vi.fn().mockReturnValueOnce(0.2).mockReturnValueOnce(0.75);
    const runner: ResolutionRunner = {
      engineVersion: 'dodge-fixture-v1',
      rng,
      validate: (state, move) =>
        move.type === 'MOVE' &&
        getLegalMoves(state).some(
          legal =>
            legal.type === 'MOVE' &&
            legal.playerId === move.playerId &&
            legal.to.x === move.to.x &&
            legal.to.y === move.to.y
        ),
      execute(ctx, move) {
        // This fixture supplies D6 samples only on the two known paths. A
        // production adapter must identify each die at its actual rule site.
        ctx.state = applyMove(
          ctx.state,
          move,
          () =>
            (ctx.roll({ key: 'dodge/0', faces: 6, purpose: 'dodge', actor: move.playerId }) - 0.5) /
            6
        );
        const pending = ctx.state.pendingReroll;
        if (!pending) return;
        const option = ctx.decide({
          key: 'dodge/reroll',
          rule: 'team-reroll',
          coach: pending.team,
          required: false,
          options: [
            { id: 'take', kind: 'accept' },
            { id: 'skip', kind: 'decline' },
          ],
        });
        if (option.kind !== 'accept') throw new Error('This fixture covers the accepted path only');
        ctx.state = applyMove(
          ctx.state,
          { type: 'REROLL_CHOOSE', useReroll: true },
          () =>
            (ctx.roll({ key: 'dodge/retry', faces: 6, purpose: 'reroll', actor: move.playerId }) -
              0.5) /
            6
        );
      },
    };
    const paused = startResolution(start, 'A', runner);
    if (paused.status !== 'waiting') throw new Error(JSON.stringify(paused));
    const resumed = resumeResolution(
      JSON.parse(JSON.stringify(paused.replay)),
      'A',
      {
        expectedRevision: paused.revision,
        decisionId: paused.decision.id,
        optionId: 'take',
      },
      runner
    );
    const reference = applyMove(
      applyMove(origin, command, () => 0.2),
      { type: 'REROLL_CHOOSE', useReroll: true },
      () => 0.75
    );
    expect(resumed).toMatchObject({
      status: 'completed',
      state: JSON.parse(JSON.stringify(reference)),
    });
    expect(rng).toHaveBeenCalledTimes(2);
  });
});
