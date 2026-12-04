import { applyMove } from '../actions/actions';
import type { BlockResult, Move, RNG, TeamId } from '../core/types';
import { BLOCK_DIE_FACE_INFO } from '../mechanics/block-dice-faces';
import { canDumpOff, getDumpOffReceivers } from '../mechanics/dump-off';
import { hasFrenzy } from '../mechanics/frenzy';
import { needsActivationRoll } from '../mechanics/negative-traits';
import { blockResultFromRoll } from '../utils/dice';
import { validateMove } from '../utils/referee';
import { resumeResolution, startResolution } from './command-runner';
import {
  isRecord,
  ResolutionIntegrityError,
  type DecisionAnswer,
  type DecisionOption,
  type ResolutionResult,
  type ResolutionRunner,
  type ResolutionStart,
} from './contracts';
import { createReplayDice } from './replay-dice';

// Bump this version when the reconstructed state, dice or decisions can change.
const BLOCK_RESOLUTION_VERSION = 'block-v1';

export type BlockResolutionStart = Omit<ResolutionStart, 'command'> & {
  command: Extract<Move, { type: 'BLOCK' }>;
};
export type BlockResolutionResult = ResolutionResult | { status: 'unsupported' };
export type BlockResolutionToken = Pick<DecisionAnswer, 'decisionId' | 'expectedRevision'>;

function blockRunner(rng: RNG): ResolutionRunner {
  return {
    engineVersion: BLOCK_RESOLUTION_VERSION,
    // As with the dodge pilot, preserve bounded legacy chains of ball bounces.
    maxSteps: 1024,
    rng,
    validate(state, command) {
      return (
        command.type === 'BLOCK' &&
        state.gamePhase === 'playing' &&
        validateMove(state, command).valid
      );
    },
    execute(context, command) {
      if (command.type !== 'BLOCK') {
        throw new ResolutionIntegrityError('invalid-context', 'Expected a block command');
      }
      const rolled: { id: string; result: BlockResult }[] = [];
      const dice = createReplayDice(context, [command.playerId, command.targetId], die => {
        if (die.purpose === 'block')
          rolled.push({ id: die.id, result: blockResultFromRoll(die.value) });
      });
      context.state = applyMove(context.state, command, dice);
      const pending = context.state.pendingBlock;
      if (!pending) return;
      if (
        pending.options.length !== rolled.length ||
        pending.options.some((result, index) => result !== rolled[index].result)
      ) {
        throw new ResolutionIntegrityError(
          'trace-divergence',
          'Offered block results differ from the dice'
        );
      }
      const chooserId = pending.chooser === 'attacker' ? pending.attackerId : pending.targetId;
      const coach = context.state.players.find(player => player.id === chooserId)?.team;
      if (!coach)
        throw new ResolutionIntegrityError('trace-divergence', 'Missing block decision maker');

      const seen = new Set<BlockResult>();
      const options: DecisionOption[] = rolled.map(({ id, result }, index) => {
        // The first occurrence is also the option for legacy clients that send a face.
        const optionId = seen.has(result) ? `${result}/${index}` : result;
        seen.add(result);
        return { id: optionId, kind: 'die', dieId: id };
      });
      const selected = context.decide({
        key: 'block/die-choice',
        rule: 'block-die-choice',
        coach,
        required: true,
        options,
      });
      const die = selected.kind === 'die' && rolled.find(({ id }) => id === selected.dieId);
      if (!die)
        throw new ResolutionIntegrityError(
          'trace-divergence',
          'Missing block die for selected option'
        );
      context.state = applyMove(
        context.state,
        { ...command, type: 'BLOCK_CHOOSE', result: die.result },
        dice
      );
    },
  };
}

/** Start an opt-in simple block; keep the returned replay in trusted storage. */
export function startBlockResolution(
  start: BlockResolutionStart,
  actor: TeamId,
  rng: RNG
): BlockResolutionResult {
  const runner = blockRunner(rng);
  let unsupported = false;
  const result = startResolution(start, actor, {
    ...runner,
    validate(state, command) {
      if (command.type !== 'BLOCK' || !runner.validate(state, command)) return false;
      const attacker = state.players.find(player => player.id === command.playerId);
      const target = state.players.find(player => player.id === command.targetId);
      if (!attacker || !target) return false;
      unsupported =
        Boolean(
          state.playerActions?.[attacker.id] ||
            state.pendingFrenzyBlock ||
            state.pendingMultipleBlock
        ) ||
        hasFrenzy(attacker) ||
        needsActivationRoll(state, attacker) ||
        (canDumpOff(state, target) && getDumpOffReceivers(state, target).length > 0);
      return !unsupported;
    },
  });
  return unsupported ? { status: 'unsupported' } : result;
}

export function resumeBlockResolution(
  saved: unknown,
  actor: TeamId,
  answer: unknown,
  rng: RNG
): ResolutionResult {
  return resumeResolution(saved, actor, answer, blockRunner(rng));
}

/** Adapt a legacy BLOCK_CHOOSE, which identifies the face rather than the die. */
export function resumeLegacyBlockChoice(
  saved: unknown,
  actor: TeamId,
  token: BlockResolutionToken,
  move: unknown,
  rng: RNG
): ResolutionResult {
  if (
    !isRecord(move) ||
    move.type !== 'BLOCK_CHOOSE' ||
    typeof move.result !== 'string' ||
    !Object.hasOwn(BLOCK_DIE_FACE_INFO, move.result)
  ) {
    return { status: 'rejected', code: 'invalid-option' };
  }
  if (!isRecord(saved) || !isRecord(saved.command) || saved.command.type !== 'BLOCK') {
    return {
      status: 'integrity-error',
      code: 'invalid-context',
      message: 'Expected a saved block command',
    };
  }
  if (move.playerId !== saved.command.playerId || move.targetId !== saved.command.targetId) {
    return { status: 'rejected', code: 'invalid-option' };
  }
  return resumeBlockResolution(saved, actor, { ...token, optionId: move.result }, rng);
}
