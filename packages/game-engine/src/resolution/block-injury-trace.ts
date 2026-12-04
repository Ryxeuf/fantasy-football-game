import type { BlockInjuryChoices, FinalizedBlockInjury } from '../mechanics/block-injury';
import {
  ResolutionIntegrityError,
  type DecisionOption,
  type DecisionSpec,
  type ResolutionContext,
} from './contracts';

export function createBlockInjuryTrace(
  context: ResolutionContext,
  decide: (spec: Omit<DecisionSpec, 'key'>) => DecisionOption
) {
  const finalized = new Map<string, FinalizedBlockInjury>();
  let originalDieId: string | undefined;
  let replacementDieId: string | undefined;
  const choices: BlockInjuryChoices = {
    useApothecary(state, injury) {
      context.state = { ...state, pendingApothecary: injury };
      return (
        decide({
          rule: 'apothecary',
          coach: injury.team,
          required: false,
          options: [
            { id: 'use-apothecary', kind: 'accept' },
            { id: 'decline-apothecary', kind: 'decline' },
          ],
        }).kind === 'accept'
      );
    },
    keepOriginalCasualty(state, injury) {
      if (!originalDieId || !replacementDieId) {
        throw new ResolutionIntegrityError(
          'trace-divergence',
          'Missing casualty dice for apothecary decision'
        );
      }
      context.state = { ...state, pendingApothecary: injury };
      return (
        decide({
          rule: 'apothecary-casualty-result',
          coach: injury.team,
          required: true,
          options: [
            { id: 'original', kind: 'die', dieId: originalDieId },
            { id: 'replacement', kind: 'die', dieId: replacementDieId },
          ],
        }).id === 'original'
      );
    },
    recordLastingInjury(injury) {
      finalized.set(injury.playerId, injury);
    },
  };
  return {
    choices,
    recordDie({ id, purpose }: { id: string; purpose: string }) {
      if (purpose === 'casualty') {
        originalDieId = id;
        replacementDieId = undefined;
      } else if (purpose === 'apothecary-casualty') {
        replacementDieId = id;
      }
    },
    emitFinalized() {
      for (const injury of finalized.values()) {
        context.emit({
          key: `lasting-injury/${injury.playerId}`,
          type: 'lasting-injury-finalized',
          payload: { ...injury },
        });
      }
    },
  };
}
