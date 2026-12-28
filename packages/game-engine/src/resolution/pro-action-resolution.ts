import { applyMove, getLegalMoves } from '../actions/actions';
import { canTeamBlitz, hasPlayerActed } from '../core/game-state';
import type { GameState, Move, RNG, TeamId } from '../core/types';
import { needsActivationRoll } from '../mechanics/negative-traits';
import { getOnTheBallReactivePlayers } from '../mechanics/on-the-ball';
import { hasSkill } from '../skills/skill-effects';
import { validateMove } from '../utils/referee';
import { bindActionRerolls } from './action-reroll-choices';
import { resumeResolution, startResolution } from './command-runner';
import { ResolutionIntegrityError, type ResolutionResult, type ResolutionRunner, type ResolutionStart } from './contracts';
import { createReplayDice } from './replay-dice';

export const PRO_ACTION_VERSION = 'pro-action-v1';
export type ProActionMove = Extract<Move, { type: 'DECLARE_MOVE' | 'STAND_UP' | 'MOVE' | 'LEAP' | 'PASS' }>;
export type ProActionStart = Omit<ResolutionStart, 'command'> & { command: ProActionMove };

export function isProActionMove(move: Move): move is ProActionMove {
  return move.type === 'DECLARE_MOVE' || move.type === 'STAND_UP' || move.type === 'MOVE' ||
    move.type === 'LEAP' || move.type === 'PASS';
}

function eligible(state: GameState, command: ProActionMove): boolean {
  const player = state.players.find(p => p.id === command.playerId);
  if (!player || state.ruleset === 'season_2' || !hasSkill(player, 'pro') ||
      player.team !== state.currentPlayer || state.pendingFrenzyBlock || state.pendingMultipleBlock) return false;
  if (command.type === 'PASS') {
    // The existing On the Ball reaction spans separate legacy commands.
    // Preserve that flow until it is migrated to an interruptible pass.
    return getOnTheBallReactivePlayers(state, player.team).length === 0;
  }
  return command.type === 'LEAP' || needsActivationRoll(state, player);
}

function validAction(state: GameState, command: ProActionMove): boolean {
  if (state.gamePhase !== 'playing' || state.isTurnover || state.pendingReroll ||
      !eligible(state, command)) return false;
  if (command.type !== 'DECLARE_MOVE') return validateMove(state, command).valid;
  const player = state.players.find(p => p.id === command.playerId);
  return Boolean(player && !hasPlayerActed(state, player.id) &&
    (command.blitz ? canTeamBlitz(state, player.team) && !state.declaredBlitzId : hasSkill(player, 'bone-head')) &&
    getLegalMoves(state).some(m => m.type === 'MOVE' && m.playerId === player.id));
}

function runner(rng: RNG): ResolutionRunner {
  return {
    engineVersion: PRO_ACTION_VERSION,
    maxSteps: 1024,
    rng,
    validate(state, command) {
      return isProActionMove(command) && validAction(state, command);
    },
    execute(context, command) {
      if (!isProActionMove(command)) throw new ResolutionIntegrityError('invalid-context', 'Expected a Pro action');
      const dice = createReplayDice(context, [command.playerId, command.type]);
      bindActionRerolls(context, dice, command.playerId);
      context.state = applyMove(context.state, command, dice);
      // A successful activation or leap may lead to a distinct movement or
      // pickup roll. Keep subsequent choices in the same journal.
      let index = 0;
      while (context.state.pendingReroll) {
        const pending = context.state.pendingReroll;
        const option = context.decide({
          key: `action-movement/${pending.playerId}/${pending.rollType}/${index++}`,
          rule: pending.skill ? pending.skill + '-reroll' : 'team-reroll',
          coach: pending.team,
          required: false,
          options: [
            { id: 'accept-reroll', kind: 'accept' },
            { id: 'decline-reroll', kind: 'decline' },
          ],
        });
        context.state = applyMove(context.state, { type: 'REROLL_CHOOSE', useReroll: option.kind === 'accept' }, dice);
        if (context.state.pendingReroll === pending)
          throw new ResolutionIntegrityError('trace-divergence', 'Reroll did not advance');
      }
    },
  };
}

export function startProActionResolution(start: ProActionStart, actor: TeamId, rng: RNG): ResolutionResult | { status: 'unsupported' } {
  if (!eligible(start.origin, start.command)) return { status: 'unsupported' };
  return startResolution(start, actor, runner(rng));
}

export function resumeProActionResolution(saved: unknown, actor: TeamId, answer: unknown, rng: RNG): ResolutionResult {
  return resumeResolution(saved, actor, answer, runner(rng));
}
