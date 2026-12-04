import type { TeamId } from '../core/types';
import {
  isId,
  isPosition,
  isRecord,
  ResolutionIntegrityError,
  type DecisionOption,
  type DecisionSpec,
} from './contracts';

function isOption(value: unknown): value is DecisionOption {
  if (!isRecord(value) || !isId(value.id)) return false;
  switch (value.kind) {
    case 'accept':
    case 'decline':
      return true;
    case 'player':
      return isId(value.playerId);
    case 'square':
      return isPosition(value.position);
    case 'die':
      return isId(value.dieId);
    default:
      return false;
  }
}

export function checkDecision(spec: unknown): asserts spec is DecisionSpec {
  if (
    isRecord(spec) &&
    isId(spec.key) &&
    isId(spec.rule) &&
    (spec.coach === 'A' || spec.coach === 'B') &&
    typeof spec.required === 'boolean' &&
    Array.isArray(spec.options) &&
    spec.options.length > 0 &&
    spec.options.every(isOption) &&
    new Set(spec.options.map(option => option.id)).size === spec.options.length &&
    (!spec.required || spec.options.every(option => option.kind !== 'decline'))
  ) {
    return;
  }
  const key = isRecord(spec) && isId(spec.key) ? spec.key : '<unknown>';
  throw new ResolutionIntegrityError('trace-divergence', `Invalid decision specification: ${key}`);
}

export function checkAnswer(
  decision: DecisionSpec,
  team: TeamId,
  optionId: string
): DecisionOption | 'wrong-coach' | 'invalid-option' {
  if (team !== decision.coach) return 'wrong-coach';
  return decision.options.find(option => option.id === optionId) ?? 'invalid-option';
}
