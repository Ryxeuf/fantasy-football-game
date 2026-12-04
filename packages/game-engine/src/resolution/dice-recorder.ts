import type { RNG } from '../core/types';
import { isId, ResolutionIntegrityError, type DieSpec } from './contracts';

function checkDieSpec(spec: DieSpec): void {
  if (
    !isId(spec.key) ||
    !isId(spec.purpose) ||
    !isId(spec.actor) ||
    !Number.isSafeInteger(spec.faces) ||
    spec.faces < 2
  ) {
    throw new ResolutionIntegrityError(
      'trace-divergence',
      `Invalid die specification: ${spec.key}`
    );
  }
}

export function checkRecordedDie(expected: DieSpec, recorded: DieSpec, value: number): number {
  checkDieSpec(expected);
  if (
    recorded.key !== expected.key ||
    recorded.faces !== expected.faces ||
    recorded.purpose !== expected.purpose ||
    recorded.actor !== expected.actor ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > expected.faces
  ) {
    throw new ResolutionIntegrityError(
      'trace-divergence',
      `Recorded die differs at ${expected.key}`
    );
  }
  return value;
}

export function drawDie(spec: DieSpec, rng: RNG): number {
  checkDieSpec(spec);
  const sample = rng();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new ResolutionIntegrityError('trace-divergence', `Invalid random sample at ${spec.key}`);
  }
  return Math.floor(sample * spec.faces) + 1;
}
