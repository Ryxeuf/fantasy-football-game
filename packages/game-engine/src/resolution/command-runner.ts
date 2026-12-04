import { parseGameRuleset } from '../core/ruleset';
import type { GameState, TeamId } from '../core/types';
import { isGameFormat } from '../rosters/formats';
import {
  isId,
  isPosition,
  isRecord,
  REPLAY_SCHEMA,
  ResolutionIntegrityError,
  type JournalEntry,
  type PendingDecision,
  type ReplayContext,
  type ResolutionContext,
  type ResolutionEvent,
  type ResolutionResult,
  type ResolutionRunner,
  type ResolutionStart,
} from './contracts';
import { checkAnswer, checkDecision } from './decision-manager';
import { checkRecordedDie, drawDie } from './dice-recorder';

const DEFAULT_MAX_STEPS = 128;

class DecisionRequired extends Error {
  constructor(readonly decision: PendingDecision) {
    super(`Decision required: ${decision.id}`);
  }
}

function divergence(message: string): never {
  throw new ResolutionIntegrityError('trace-divergence', message);
}

function invalidContext(message: string): never {
  throw new ResolutionIntegrityError('invalid-context', message);
}

function checked(action: () => ResolutionResult): ResolutionResult {
  try {
    return action();
  } catch (error) {
    if (!(error instanceof ResolutionIntegrityError)) throw error;
    return { status: 'integrity-error', code: error.code, message: error.message };
  }
}

function isRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isCommand(value: unknown): value is ResolutionStart['command'] {
  if (!isRecord(value) || !isId(value.playerId)) return false;
  return (
    (value.type === 'MOVE' && isPosition(value.to)) ||
    (value.type === 'BLOCK' && isId(value.targetId))
  );
}

// A saved origin comes from the existing engine. This checks the envelope and
// salient state fields. It is not a decoder for untrusted match snapshots.
function isOrigin(value: unknown): value is GameState {
  return (
    isRecord(value) &&
    Array.isArray(value.players) &&
    isRecord(value.score) &&
    isRevision(value.turn) &&
    isRevision(value.half) &&
    (value.currentPlayer === 'A' || value.currentPlayer === 'B') &&
    (value.ruleset === undefined || parseGameRuleset(value.ruleset) !== undefined)
  );
}

function stepLimit(runner: ResolutionRunner): number {
  const limit = runner.maxSteps ?? DEFAULT_MAX_STEPS;
  if (!Number.isSafeInteger(limit) || limit < 1) invalidContext('Invalid resolution step limit');
  return limit;
}

function isJournalEntry(value: unknown): value is JournalEntry {
  if (!isRecord(value) || !isId(value.id) || !isRecord(value.spec)) return false;
  switch (value.kind) {
    case 'die':
      return typeof value.value === 'number';
    case 'decision':
      return value.optionId === undefined || isId(value.optionId);
    case 'event':
      return isId(value.spec.type) && Object.hasOwn(value.spec, 'payload');
    default:
      return false;
  }
}

function readReplay(saved: unknown, runner: ResolutionRunner) {
  if (
    !isRecord(saved) ||
    !isId(saved.commandId) ||
    !isCommand(saved.command) ||
    !isOrigin(saved.origin) ||
    !isRevision(saved.originRevision) ||
    !isRevision(saved.revision) ||
    saved.revision >= Number.MAX_SAFE_INTEGER ||
    !isGameFormat(saved.format) ||
    !Array.isArray(saved.journal)
  ) {
    invalidContext('Malformed replay context');
  }
  if (
    saved.schema !== REPLAY_SCHEMA ||
    saved.engineVersion !== runner.engineVersion ||
    saved.ruleset !== (saved.origin.ruleset ?? 'season_3')
  ) {
    throw new ResolutionIntegrityError(
      'version-mismatch',
      'Replay schema, engine or ruleset differs'
    );
  }
  if (saved.journal.length > stepLimit(runner)) {
    throw new ResolutionIntegrityError('resolution-limit', 'Saved journal exceeds the step limit');
  }
  if (!saved.journal.every(isJournalEntry)) invalidContext('Malformed recorded step');
  const decisions = saved.journal.filter(entry => entry.kind === 'decision');
  const pending = saved.journal.at(-1);
  if (
    pending?.kind !== 'decision' ||
    pending.optionId !== undefined ||
    decisions.length !== saved.revision - saved.originRevision ||
    decisions.slice(0, -1).some(entry => entry.optionId === undefined)
  ) {
    invalidContext('Replay must end with exactly one unanswered decision');
  }
  checkDecision(pending.spec);
  return { replay: saved as unknown as ReplayContext, pending };
}

// Persistence layers may reorder object keys. Arrays, including the option list,
// remain ordered. Reject non-JSON values before recording any new step.
function canonicalJson(input: unknown): string {
  return JSON.stringify(input, (_key, value: unknown) => {
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      Array.isArray(value)
    )
      return value;
    if (
      isRecord(value) &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
    ) {
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map(key => [key, value[key]])
      );
    }
    return divergence('Resolution step data must contain only JSON values');
  });
}

function run(replay: ReplayContext, runner: ResolutionRunner): ResolutionResult {
  const limit = stepLimit(runner);
  const journal = [...replay.journal];
  const events: ResolutionEvent[] = [];
  const seen = new Set<string>();
  let cursor = 0;
  let suspended = false;
  const revision = replay.revision + 1;

  function step(kind: JournalEntry['kind'], key: string) {
    if (suspended) divergence('Resolution continued after requesting a decision');
    if (cursor >= limit)
      throw new ResolutionIntegrityError('resolution-limit', `Exceeded ${limit} steps`);
    const id = JSON.stringify([replay.commandId, kind, key]);
    if (!isId(key) || seen.has(id)) divergence(`Missing or duplicate logical key: ${key}`);
    seen.add(id);
    const recorded = replay.journal[cursor++];
    if (recorded && (recorded.kind !== kind || recorded.id !== id))
      divergence(`Unexpected step: ${id}`);
    return { id, recorded };
  }

  const context: ResolutionContext = {
    state: structuredClone(replay.origin),
    ruleset: replay.ruleset,
    format: replay.format,
    roll(spec) {
      const { id, recorded } = step('die', spec.key);
      if (recorded?.kind === 'die') return checkRecordedDie(spec, recorded.spec, recorded.value);
      const value = drawDie(spec, runner.rng);
      journal.push({ kind: 'die', id, spec: { ...spec }, value });
      return value;
    },
    decide(spec) {
      checkDecision(spec);
      const { id, recorded } = step('decision', spec.key);
      if (recorded?.kind === 'decision') {
        if (canonicalJson(recorded.spec) !== canonicalJson(spec))
          divergence(`Changed decision: ${id}`);
        const option = spec.options.find(item => item.id === recorded.optionId);
        if (!option) return divergence(`Unrecognized recorded option: ${id}`);
        return structuredClone(option);
      }
      const snapshot = structuredClone(spec);
      journal.push({ kind: 'decision', id, spec: snapshot });
      suspended = true;
      throw new DecisionRequired({ ...structuredClone(snapshot), id });
    },
    emit(spec) {
      const { id, recorded } = step('event', spec.key);
      if (!isId(spec.type)) divergence(`Missing event type: ${id}`);
      const serialized = canonicalJson(spec);
      if (recorded?.kind === 'event') {
        if (canonicalJson(recorded.spec) !== serialized) divergence(`Changed event: ${id}`);
        return;
      }
      journal.push({ kind: 'event', id, spec: structuredClone(spec) });
      events.push({ ...structuredClone(spec), id });
    },
  };

  try {
    if (runner.execute(context, structuredClone(replay.command)) !== undefined) {
      divergence('Resolution procedures must return synchronously without a value');
    }
    if (suspended || cursor < replay.journal.length)
      divergence('Resolution ended before consuming the replay prefix');
    return { status: 'completed', state: context.state, revision, events, journal };
  } catch (error) {
    if (!(error instanceof DecisionRequired)) throw error;
    return {
      status: 'waiting',
      state: context.state,
      revision,
      events,
      decision: error.decision,
      replay: { ...replay, revision, journal },
    };
  }
}

/** Actor identity and RNG are supplied by the caller, outside the command payload. */
export function startResolution(
  start: ResolutionStart,
  actor: TeamId,
  runner: ResolutionRunner
): ResolutionResult {
  return checked(() => {
    if (
      !isId(start.commandId) ||
      !isId(runner.engineVersion) ||
      !isGameFormat(start.format) ||
      !isRevision(start.originRevision) ||
      start.originRevision >= Number.MAX_SAFE_INTEGER ||
      !isOrigin(start.origin)
    ) {
      invalidContext('Invalid resolution start');
    }
    if (!isCommand(start.command) || actor !== start.origin.currentPlayer) {
      return { status: 'rejected', code: 'illegal-command' };
    }
    // Normalize to the same JSON representation as a resumed command from the start.
    const snapshot = JSON.parse(JSON.stringify(start)) as ResolutionStart;
    if (!runner.validate(structuredClone(snapshot.origin), structuredClone(snapshot.command))) {
      return { status: 'rejected', code: 'illegal-command' };
    }
    return run(
      {
        ...snapshot,
        schema: REPLAY_SCHEMA,
        engineVersion: runner.engineVersion,
        ruleset: snapshot.origin.ruleset ?? 'season_3',
        revision: snapshot.originRevision,
        journal: [],
      },
      runner
    );
  });
}

/** The latest replay belongs to trusted storage. The answer can come from the client. */
export function resumeResolution(
  saved: unknown,
  actor: TeamId,
  answer: unknown,
  runner: ResolutionRunner
): ResolutionResult {
  return checked(() => {
    const { replay, pending } = readReplay(saved, runner);
    if (!isRecord(answer) || answer.expectedRevision !== replay.revision) {
      return { status: 'rejected', code: 'stale-revision' };
    }
    if (answer.decisionId !== pending.id) return { status: 'rejected', code: 'wrong-decision' };
    if (!isId(answer.optionId)) return { status: 'rejected', code: 'invalid-option' };
    const option = checkAnswer(pending.spec, actor, answer.optionId);
    if (typeof option === 'string') return { status: 'rejected', code: option };
    const journal = [...replay.journal.slice(0, -1), { ...pending, optionId: option.id }];
    return run({ ...replay, journal }, runner);
  });
}
