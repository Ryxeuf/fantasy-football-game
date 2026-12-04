import { describe, expect, it, vi } from 'vitest';
import { setup } from '../core/game-state';
import type { TeamId } from '../core/types';
import type {
  DecisionSpec,
  DieSpec,
  ReplayContext,
  ResolutionResult,
  ResolutionRunner,
  ResolutionStart,
} from './contracts';
import { resumeResolution, startResolution } from './command-runner';

const die: DieSpec = { key: 'first/0', faces: 6, purpose: 'dodge', actor: 'A1' };
const reaction: DecisionSpec = {
  key: 'reaction/0',
  rule: 'reaction',
  coach: 'B',
  required: false,
  options: [
    { id: 'accept', kind: 'accept' },
    { id: 'skip', kind: 'decline' },
  ],
};
const followUp: DecisionSpec = {
  key: 'follow-up/0',
  rule: 'follow-up',
  coach: 'A',
  required: true,
  options: [{ id: 'here', kind: 'square', position: { x: 10, y: 7 } }],
};

function fixture() {
  const start: ResolutionStart = {
    commandId: 'cmd-7',
    origin: setup(),
    originRevision: 17,
    format: 'bb11',
    command: { type: 'MOVE', playerId: 'A1', to: { x: 10, y: 7 } },
  };
  const rng = vi.fn().mockReturnValueOnce(0.2).mockReturnValueOnce(0.75);
  const runner: ResolutionRunner = {
    engineVersion: 'p0-fixture-v1',
    rng,
    validate: (state, command) => state.players.some(player => player.id === command.playerId),
    execute(ctx) {
      const first = ctx.roll(die);
      ctx.state.turn += first;
      ctx.emit({ key: 'first-roll', type: 'roll', payload: { die: first, actor: die.actor } });
      if (ctx.decide(reaction).kind === 'accept') {
        const second = ctx.roll({ ...die, key: 'retry/0', purpose: 'reroll' });
        ctx.state.turn += second;
        ctx.emit({ key: 'retry', type: 'roll', payload: { die: second } });
      }
      const option = ctx.decide(followUp);
      if (option.kind === 'square') ctx.state.players[0].pos = option.position;
      ctx.emit({ key: 'end', type: 'resolved', payload: null });
    },
  };
  return { start, runner, rng };
}

function waiting(result: ResolutionResult) {
  if (result.status !== 'waiting') throw new Error(JSON.stringify(result));
  return result;
}

function restored(context: ReplayContext): ReplayContext {
  return JSON.parse(JSON.stringify(context)) as ReplayContext;
}

function answer(
  result: ReturnType<typeof waiting>,
  optionId: string,
  runner: ResolutionRunner,
  actor: TeamId = result.decision.coach
) {
  return resumeResolution(
    restored(result.replay),
    actor,
    {
      expectedRevision: result.revision,
      decisionId: result.decision.id,
      optionId,
    },
    runner
  );
}

describe('interruptible command runner', () => {
  it('resumes across two serializations, preserves dice and emits only the next events', () => {
    const { start, runner, rng } = fixture();
    const first = waiting(startResolution(start, 'A', runner));
    expect(first).toMatchObject({ revision: 18, decision: { coach: 'B' }, state: { turn: 3 } });
    expect(first.replay.origin.turn).toBe(1);
    expect(first.replay).toMatchObject({
      schema: 1,
      ruleset: 'season_3',
      format: 'bb11',
      engineVersion: runner.engineVersion,
    });
    const second = waiting(answer(first, 'accept', runner));
    expect(second).toMatchObject({ revision: 19, decision: { coach: 'A' }, state: { turn: 8 } });
    const result = answer(second, 'here', runner);
    expect(result).toMatchObject({ status: 'completed', revision: 20, state: { turn: 8 } });
    if (result.status !== 'completed') throw new Error('Expected completion');
    expect(result.state.players[0].pos).toEqual({ x: 10, y: 7 });
    expect(result.journal.filter(entry => entry.kind === 'die').map(entry => entry.value)).toEqual([
      2, 5,
    ]);
    expect(first.events.map(event => event.key)).toEqual(['first-roll']);
    expect(second.events.map(event => event.key)).toEqual(['retry']);
    expect(result.events.map(event => event.key)).toEqual(['end']);
    expect(
      new Set([...first.events, ...second.events, ...result.events].map(event => event.id)).size
    ).toBe(3);
    expect(rng).toHaveBeenCalledTimes(2);
    expect(start.origin.turn).toBe(1);
  });

  it('deals with an optional decline without consuming a reroll', () => {
    const { start, runner, rng } = fixture();
    const first = waiting(startResolution(start, 'A', runner));
    const second = waiting(answer(first, 'skip', runner));
    expect(second.events).toEqual([]);
    expect(answer(second, 'here', runner)).toMatchObject({
      status: 'completed',
      state: { turn: 3 },
    });
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid commands, coaches, options, decisions and revisions before any new draw', () => {
    const { start, runner, rng } = fixture();
    expect(startResolution(start, 'B', runner)).toMatchObject({ code: 'illegal-command' });
    expect(
      startResolution({ ...start, command: { ...start.command, playerId: 'missing' } }, 'A', runner)
    ).toMatchObject({ code: 'illegal-command' });
    expect(rng).not.toHaveBeenCalled();
    const first = waiting(startResolution(start, 'A', runner));
    const input = {
      expectedRevision: first.revision,
      decisionId: first.decision.id,
      optionId: 'accept',
    };
    expect(answer(first, 'accept', runner, 'A')).toMatchObject({ code: 'wrong-coach' });
    expect(answer(first, 'unlisted', runner)).toMatchObject({ code: 'invalid-option' });
    expect(
      resumeResolution(first.replay, 'B', { ...input, decisionId: 'other' }, runner)
    ).toMatchObject({ code: 'wrong-decision' });
    expect(
      resumeResolution(first.replay, 'B', { ...input, expectedRevision: 17 }, runner)
    ).toMatchObject({ code: 'stale-revision' });
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it('checks protocol versions and malformed saved contexts', () => {
    const { start, runner, rng } = fixture();
    const first = waiting(startResolution(start, 'A', runner));
    expect(answer(first, 'accept', { ...runner, engineVersion: 'v2' })).toMatchObject({
      status: 'integrity-error',
      code: 'version-mismatch',
    });
    const input = {
      expectedRevision: first.revision,
      decisionId: first.decision.id,
      optionId: 'accept',
    };
    expect(resumeResolution({ ...first.replay, schema: 2 }, 'B', input, runner)).toMatchObject({
      code: 'version-mismatch',
    });
    expect(
      resumeResolution(
        { ...first.replay, journal: [null, ...first.replay.journal] },
        'B',
        input,
        runner
      )
    ).toMatchObject({ code: 'invalid-context' });
    expect(resumeResolution({ ...first.replay, journal: [] }, 'B', input, runner)).toMatchObject({
      code: 'invalid-context',
    });
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it('rejects a shortened, reordered or changed prefix before drawing again', () => {
    const { start, runner, rng } = fixture();
    const first = waiting(startResolution(start, 'A', runner));
    const variations: ResolutionRunner['execute'][] = [
      () => undefined,
      ctx => {
        ctx.emit({ key: 'first-roll', type: 'roll', payload: null });
      },
      ctx => {
        ctx.roll({ ...die, purpose: 'armour' });
      },
      ctx => {
        ctx.roll(die);
        ctx.emit({ key: 'first-roll', type: 'roll', payload: null });
      },
      ctx => {
        ctx.roll(die);
        ctx.emit({ key: 'first-roll', type: 'roll', payload: { die: 2, actor: die.actor } });
        ctx.decide({ ...reaction, options: [reaction.options[0]] });
      },
    ];
    for (const execute of variations) {
      expect(answer(first, 'accept', { ...runner, execute })).toMatchObject({
        status: 'integrity-error',
        code: 'trace-divergence',
      });
    }
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it('allows stored event keys to be reordered by the persistence layer', () => {
    const { start, runner } = fixture();
    const first = waiting(startResolution(start, 'A', runner));
    const replay = {
      ...first.replay,
      journal: first.replay.journal.map(entry =>
        entry.kind === 'event'
          ? { ...entry, spec: { ...entry.spec, payload: { actor: die.actor, die: 2 } } }
          : entry
      ),
    };
    const input = {
      expectedRevision: first.revision,
      decisionId: first.decision.id,
      optionId: 'skip',
    };
    expect(resumeResolution(replay, 'B', input, runner)).toMatchObject({ status: 'waiting' });
  });

  it('bounds resolution and refuses duplicate logical keys or swallowed suspensions', () => {
    const { start, runner, rng } = fixture();
    expect(startResolution(start, 'A', { ...runner, maxSteps: 1 })).toMatchObject({
      code: 'resolution-limit',
    });
    const repeated = {
      ...runner,
      execute(ctx: Parameters<ResolutionRunner['execute']>[0]) {
        ctx.roll(die);
        ctx.roll(die);
      },
    };
    expect(startResolution(start, 'A', repeated)).toMatchObject({ code: 'trace-divergence' });
    const swallowed: ResolutionRunner = {
      ...runner,
      execute(ctx) {
        try {
          ctx.decide(reaction);
        } catch {
          /* Simulate an overly broad rule catch. */
        }
      },
    };
    expect(startResolution(start, 'A', swallowed)).toMatchObject({ code: 'trace-divergence' });
    expect(rng).toHaveBeenCalledTimes(2);
  });

  it('does not commit a result after a procedure catches a replay error', () => {
    const { start, runner, rng } = fixture();
    const first = waiting(startResolution(start, 'A', runner));
    const execute: ResolutionRunner['execute'] = ctx => {
      try {
        ctx.roll({ ...die, purpose: 'different' });
      } catch {
        // A broad catch in a rule must not hide an engine integrity error.
      }
      ctx.emit({ key: 'first-roll', type: 'roll', payload: { die: 2, actor: die.actor } });
      ctx.decide(reaction);
    };
    expect(answer(first, 'accept', { ...runner, execute })).toMatchObject({
      status: 'integrity-error',
      code: 'trace-divergence',
    });
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it('closes the context at completion and detaches the published state', () => {
    const { start, runner, rng } = fixture();
    const execute = vi.fn<ResolutionRunner['execute']>();
    const result = startResolution(start, 'A', { ...runner, execute });
    const context = execute.mock.calls[0][0];
    expect(() => context.roll(die)).toThrow('closed');
    context.state.turn += 9;
    expect(result).toMatchObject({ status: 'completed', journal: [], state: { turn: 1 } });
    expect(rng).not.toHaveBeenCalled();
  });

  it('rejects steps that cannot survive JSON persistence', () => {
    const { start, runner } = fixture();
    const incompatible = { ...reaction, extra: 1n };
    const payload: Record<string, import('./contracts').JsonValue> = {};
    payload.circular = payload;
    const badDecision: ResolutionRunner['execute'] = ctx => {
      ctx.decide(incompatible);
    };
    const badEvent: ResolutionRunner['execute'] = ctx => {
      ctx.emit({ key: 'event', type: 'event', payload });
    };
    for (const execute of [badDecision, badEvent]) {
      expect(startResolution(start, 'A', { ...runner, execute })).toMatchObject({
        status: 'integrity-error',
        code: 'trace-divergence',
      });
    }
  });

  it('rejects a hole in the saved journal and a non-boolean validator before drawing', () => {
    const { start, runner, rng } = fixture();
    const invalidValidator = () => Promise.resolve(false) as unknown as boolean;
    expect(startResolution(start, 'A', { ...runner, validate: invalidValidator })).toMatchObject({
      code: 'illegal-command',
    });
    expect(rng).not.toHaveBeenCalled();
    const first = waiting(startResolution(start, 'A', runner));
    const journal = [...first.replay.journal];
    delete journal[0];
    expect(
      resumeResolution(
        { ...first.replay, journal },
        'B',
        {
          expectedRevision: first.revision,
          decisionId: first.decision.id,
          optionId: 'accept',
        },
        runner
      )
    ).toMatchObject({ code: 'invalid-context' });
    expect(rng).toHaveBeenCalledTimes(1);
  });

  it('refuses to publish a decision that cannot advance to another revision', () => {
    const { start, runner } = fixture();
    expect(
      startResolution({ ...start, originRevision: Number.MAX_SAFE_INTEGER - 1 }, 'A', runner)
    ).toMatchObject({
      status: 'integrity-error',
      code: 'resolution-limit',
    });
  });

  it('does not turn a programming error into a decision', () => {
    const { start, runner } = fixture();
    const error = new Error('unexpected engine failure');
    expect(() =>
      startResolution(start, 'A', {
        ...runner,
        execute: () => {
          throw error;
        },
      })
    ).toThrow(error);
  });
});
