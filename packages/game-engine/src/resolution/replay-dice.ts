import type { RNG } from '../core/types';
import { ResolutionIntegrityError, resolutionStepId, type ResolutionContext } from './contracts';

interface RecordedDie {
  id: string;
  purpose: string;
  value: number;
}

/** Stable occurrence per rule and actor, using the same key on every pass. */
export function createReplayDice(
  context: ResolutionContext,
  identity: readonly [playerId: string, ...(string | number)[]],
  onRoll?: (die: RecordedDie) => void
): RNG {
  const rng: RNG = () => {
    throw new ResolutionIntegrityError(
      'trace-divergence',
      'Unclassified random draw during resolution'
    );
  };
  const occurrences = new Map<string, number>();
  rng.rollDie = (faces, purpose, actor = identity[0]) => {
    const group = JSON.stringify([purpose, actor]);
    const occurrence = occurrences.get(group) ?? 0;
    occurrences.set(group, occurrence + 1);
    const key = JSON.stringify([...identity, purpose, actor, occurrence]);
    const value = context.roll({ key, faces, purpose, actor });
    context.emit({ key, type: 'die-rolled', payload: { faces, purpose, actor, value } });
    onRoll?.({ id: resolutionStepId(context.commandId, 'die', key), purpose, value });
    return value;
  };
  return rng;
}
