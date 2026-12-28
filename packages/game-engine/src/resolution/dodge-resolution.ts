import { applyMove } from '../actions/actions';
import type { Move, RNG, TeamId } from '../core/types';
import { requiresDodgeRoll } from '../mechanics/movement';
import { needsActivationRoll } from '../mechanics/negative-traits';
import { validateMove } from '../utils/referee';
import { resumeResolution, startResolution } from './command-runner';
import { createReplayDice } from './replay-dice';
import {
  isRecord,
  ResolutionIntegrityError,
  type DecisionAnswer,
  type ResolutionResult,
  type ResolutionRunner,
  type ResolutionStart,
} from './contracts';

// Bump this version when the reconstructed state, dice or decisions can change.
const DODGE_RESOLUTION_VERSION = 'dodge-v1';
const ACCEPT = 'accept-reroll';
const DECLINE = 'decline-reroll';

export type DodgeResolutionStart = Omit<ResolutionStart, 'command'> & {
  command: Extract<Move, { type: 'MOVE' }>;
};
export type DodgeResolutionResult = ResolutionResult | { status: 'unsupported' };
export type DodgeResolutionToken = Pick<DecisionAnswer, 'decisionId' | 'expectedRevision'>;

function dodgeRunner(rng: RNG): ResolutionRunner {
  return {
    engineVersion: DODGE_RESOLUTION_VERSION,
    // Each legacy bounce sequence permits 32 steps, and the finalizer can
    // start another. A throw-in and catch can use five dice per bounce.
    maxSteps: 1024,
    rng,
    validate(state, command) {
      return (
        command.type === 'MOVE' &&
        state.gamePhase === 'playing' &&
        validateMove(state, command).valid
      );
    },
    execute(context, command) {
      if (command.type !== 'MOVE') {
        throw new ResolutionIntegrityError('invalid-context', 'Expected a dodge movement command');
      }
      const dice = createReplayDice(context, [command.playerId, command.to.x, command.to.y]);
      context.state = applyMove(context.state, command, dice);
      const pending = context.state.pendingReroll;
      if (pending?.rollType !== 'dodge') return;
      const option = context.decide({
        key: `dodge/${pending.playerId}/team-reroll`,
        rule: pending.skill ? 'dodge-reroll' : 'team-reroll',
        coach: pending.team,
        required: false,
        options: [
          { id: ACCEPT, kind: 'accept' },
          { id: DECLINE, kind: 'decline' },
        ],
      });
      context.state = applyMove(
        context.state,
        { type: 'REROLL_CHOOSE', useReroll: option.id === ACCEPT },
        dice
      );
    },
  };
}

/** Explicit pilot entry point. Keep the replay context in trusted caller storage. */
export function startDodgeResolution(
  start: DodgeResolutionStart,
  actor: TeamId,
  rng: RNG
): DodgeResolutionResult {
  const runner = dodgeRunner(rng);
  let unsupported = false;
  const result = startResolution(start, actor, {
    ...runner,
    validate(state, command) {
      if (command.type !== 'MOVE' || !runner.validate(state, command)) return false;
      const player = state.players.find(candidate => candidate.id === command.playerId);
      if (!player) return false;
      unsupported =
        player.pm <= 0 ||
        needsActivationRoll(state, player) ||
        Boolean(state.pendingFrenzyBlock || state.pendingMultipleBlock) ||
        !requiresDodgeRoll(state, player.pos, command.to, player.team);
      return !unsupported;
    },
  });
  return unsupported ? { status: 'unsupported' } : result;
}

/** Adapts the legacy reroll choice to the pending decision and revision. */
export function resumeDodgeResolution(
  saved: unknown,
  actor: TeamId,
  token: DodgeResolutionToken,
  move: unknown,
  rng: RNG
): ResolutionResult {
  if (!isRecord(move) || move.type !== 'REROLL_CHOOSE' || typeof move.useReroll !== 'boolean') {
    return { status: 'rejected', code: 'invalid-option' };
  }
  return resumeResolution(
    saved,
    actor,
    {
      ...token,
      optionId: move.useReroll ? ACCEPT : DECLINE,
    },
    dodgeRunner(rng)
  );
}

