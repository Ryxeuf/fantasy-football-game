import type { GameRuleset } from '../core/ruleset';
import type { GameState, Move, Position, RNG, TeamId } from '../core/types';
import type { GameFormat } from '../rosters/formats';

export const REPLAY_SCHEMA = 1;

// Responses use the separate DecisionAnswer contract.
export type ResolutionMove = Extract<Move, { type: 'MOVE' | 'BLOCK' | 'DECLARE_MOVE' | 'STAND_UP' | 'LEAP' | 'PASS' | 'HANDOFF' | 'HYPNOTIC_GAZE' | 'PROJECTILE_VOMIT' | 'CHOMP' | 'THROW_TEAM_MATE' }>;

export type DecisionOption = { id: string } & (
  | { kind: 'accept' }
  | { kind: 'decline' }
  | { kind: 'player'; playerId: string }
  | { kind: 'square'; position: Position }
  | { kind: 'die'; dieId: string }
);

export interface DecisionSpec {
  key: string;
  rule: string;
  coach: TeamId;
  required: boolean;
  options: readonly DecisionOption[];
}

export interface PendingDecision extends DecisionSpec {
  id: string;
}

export interface DecisionAnswer {
  expectedRevision: number;
  decisionId: string;
  optionId: string;
}

export interface DieSpec {
  key: string;
  faces: number;
  purpose: string;
  actor: string;
}

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface EventSpec {
  key: string;
  type: string;
  payload: JsonValue;
}

export interface ResolutionEvent extends EventSpec {
  id: string;
}

export type JournalEntry =
  | { kind: 'die'; id: string; spec: DieSpec; value: number }
  | { kind: 'decision'; id: string; spec: DecisionSpec; optionId?: string }
  | { kind: 'event'; id: string; spec: EventSpec };

export interface ResolutionStart {
  commandId: string;
  command: ResolutionMove;
  origin: GameState;
  originRevision: number;
  format: GameFormat;
}

export interface ReplayContext extends ResolutionStart {
  schema: typeof REPLAY_SCHEMA;
  engineVersion: string;
  ruleset: GameRuleset;
  revision: number;
  journal: readonly JournalEntry[];
}

export interface ResolutionContext {
  readonly commandId: string;
  state: GameState;
  readonly ruleset: GameRuleset;
  readonly format: GameFormat;
  roll(spec: DieSpec): number;
  decide(spec: DecisionSpec): DecisionOption;
  emit(event: EventSpec): void;
}

export interface ResolutionRunner {
  /** Bump when a change to the procedure can alter replay of a saved prefix. */
  engineVersion: string;
  rng: RNG;
  validate(state: GameState, command: ResolutionMove): boolean;
  execute(context: ResolutionContext, command: ResolutionMove): void;
  maxSteps?: number;
}

interface AcceptedResolution {
  state: GameState;
  revision: number;
  events: readonly ResolutionEvent[];
}

export type ResolutionResult =
  | (AcceptedResolution & { status: 'completed'; journal: readonly JournalEntry[] })
  | (AcceptedResolution & { status: 'waiting'; decision: PendingDecision; replay: ReplayContext })
  | {
      status: 'rejected';
      code:
        | 'illegal-command'
        | 'stale-revision'
        | 'wrong-decision'
        | 'wrong-coach'
        | 'invalid-option';
    }
  | {
      status: 'integrity-error';
      code: 'invalid-context' | 'version-mismatch' | 'trace-divergence' | 'resolution-limit';
      message: string;
    };

type IntegrityCode = Extract<ResolutionResult, { status: 'integrity-error' }>['code'];

export class ResolutionIntegrityError extends Error {
  constructor(
    readonly code: IntegrityCode,
    message: string
  ) {
    super(message);
    this.name = 'ResolutionIntegrityError';
  }
}

export function resolutionStepId(
  commandId: string,
  kind: JournalEntry['kind'],
  key: string
): string {
  return JSON.stringify([commandId, kind, key]);
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isPosition(value: unknown): value is Position {
  return isRecord(value) && Number.isSafeInteger(value.x) && Number.isSafeInteger(value.y);
}


