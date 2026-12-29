import { applyMove, getLegalMoves } from '../actions/actions';
import { canTeamBlitz, hasPlayerActed } from '../core/game-state';
import type { GameState, Move, RNG, TeamId } from '../core/types';
import { needsActivationRoll } from '../mechanics/negative-traits';
import { getOnTheBallReactivePlayers, getOnTheBallReachableSquares } from '../mechanics/on-the-ball';
import { hasSkill } from '../skills/skill-effects';
import { validateMove } from '../utils/referee';
import { bindActionRerolls } from './action-reroll-choices';
import { resumeResolution, startResolution } from './command-runner';
import { isRecord, ResolutionIntegrityError, type DecisionOption, type ResolutionContext, type ResolutionResult, type ResolutionRunner, type ResolutionStart } from './contracts';
import { createReplayDice } from './replay-dice';

const LEGACY_PRO_ACTION_VERSION = 'pro-action-v1';
const PREVIOUS_PRO_ACTION_VERSION = 'pro-action-v2';
export const PRO_ACTION_VERSION = 'pro-action-v3';
type ProActionVersion = typeof LEGACY_PRO_ACTION_VERSION | typeof PREVIOUS_PRO_ACTION_VERSION | typeof PRO_ACTION_VERSION;
export type ProActionMove = Extract<Move, { type: 'DECLARE_MOVE' | 'STAND_UP' | 'MOVE' | 'LEAP' | 'PASS' | 'HANDOFF' | 'HYPNOTIC_GAZE' | 'PROJECTILE_VOMIT' | 'CHOMP' | 'THROW_TEAM_MATE' }>;
export type ProActionStart = Omit<ResolutionStart, 'command'> & { command: ProActionMove };

export function isProActionMove(move: Move): move is ProActionMove {
  return move.type === 'DECLARE_MOVE' || move.type === 'STAND_UP' || move.type === 'MOVE' ||
    move.type === 'LEAP' || move.type === 'PASS' || move.type === 'HANDOFF' ||
    move.type === 'HYPNOTIC_GAZE' || move.type === 'PROJECTILE_VOMIT' ||
    move.type === 'CHOMP' || move.type === 'THROW_TEAM_MATE';
}

function eligible(state: GameState, command: ProActionMove, version: ProActionVersion): boolean {
  const player = state.players.find(p => p.id === command.playerId);
  if (!player || state.ruleset === 'season_2' || !hasSkill(player, 'pro') ||
      player.team !== state.currentPlayer || state.pendingFrenzyBlock || state.pendingMultipleBlock) return false;
  if (command.type === 'PASS') return version !== LEGACY_PRO_ACTION_VERSION ||
    getOnTheBallReactivePlayers(state, player.team).length === 0;
  if (command.type === 'HANDOFF' || command.type === 'HYPNOTIC_GAZE' ||
      command.type === 'PROJECTILE_VOMIT' || command.type === 'CHOMP' ||
      command.type === 'THROW_TEAM_MATE') return version !== LEGACY_PRO_ACTION_VERSION;
  return command.type === 'LEAP' || needsActivationRoll(state, player);
}

function validAction(state: GameState, command: ProActionMove, version: ProActionVersion): boolean {
  if (state.gamePhase !== 'playing' || state.isTurnover || state.pendingReroll ||
      !eligible(state, command, version)) return false;
  if (command.type !== 'DECLARE_MOVE') {
    if (!validateMove(state, command).valid) return false;
    if (version === LEGACY_PRO_ACTION_VERSION || command.type === 'MOVE' ||
        command.type === 'STAND_UP' || command.type === 'LEAP') return true;
    return getLegalMoves(state).some(m => {
      if (m.type !== command.type || !('playerId' in m) || m.playerId !== command.playerId) return false;
      if (command.type === 'THROW_TEAM_MATE') return m.type === 'THROW_TEAM_MATE' &&
        m.thrownPlayerId === command.thrownPlayerId &&
        m.targetPos.x === command.targetPos.x && m.targetPos.y === command.targetPos.y;
      return 'targetId' in m && m.targetId === command.targetId;
    });
  }
  const player = state.players.find(p => p.id === command.playerId);
  return Boolean(player && !hasPlayerActed(state, player.id) &&
    (command.blitz ? canTeamBlitz(state, player.team) && !state.declaredBlitzId : hasSkill(player, 'bone-head')) &&
    getLegalMoves(state).some(m => m.type === 'MOVE' && m.playerId === player.id));
}

// The defender chooses before any pass dice; journal both decisions.
function resolvePassReaction(context: ResolutionContext, dice: RNG) {
  const pending = context.state.pendingOnTheBall;
  if (!pending) return;
  const coach = pending.passerTeam === 'A' ? 'B' : 'A';
  const candidates = context.state.players.filter(p =>
    pending.reactivePlayers.includes(p.id) && p.team === coach &&
    getOnTheBallReachableSquares(context.state, p).length > 0);
  const options: DecisionOption[] = candidates.map(p => ({
    id: 'on-the-ball:' + p.id, kind: 'player', playerId: p.id,
  }));
  options.push({ id: 'decline-on-the-ball', kind: 'decline' });
  const selected = context.decide({ key: 'on-the-ball/player', rule: 'on-the-ball-player',
    coach, required: false, options });
  if (selected.kind !== 'player') {
    context.state = applyMove(context.state, { type: 'ON_THE_BALL_DECLINE' }, dice);
    return;
  }
  const player = candidates.find(p => p.id === selected.playerId);
  if (!player) throw new ResolutionIntegrityError('trace-divergence', 'Missing reaction player');
  const squares: DecisionOption[] = getOnTheBallReachableSquares(context.state, player).map(position => ({
    id: 'on-the-ball:' + position.x + ',' + position.y, kind: 'square', position,
  }));
  squares.push({ id: 'decline-on-the-ball', kind: 'decline' });
  const destination = context.decide({ key: 'on-the-ball/square', rule: 'on-the-ball-square',
    coach, required: false, options: squares });
  context.state = applyMove(context.state, destination.kind === 'square'
    ? { type: 'ON_THE_BALL_MOVE', playerId: player.id, to: destination.position }
    : { type: 'ON_THE_BALL_DECLINE' }, dice);
  if (context.state.pendingOnTheBall)
    throw new ResolutionIntegrityError('trace-divergence', 'On the Ball did not advance');
}

function runner(rng: RNG, version: ProActionVersion): ResolutionRunner {
  return {
    engineVersion: version,
    maxSteps: 1024,
    rng,
    validate(state, command) {
      return isProActionMove(command) && validAction(state, command, version);
    },
    execute(context, command) {
      if (!isProActionMove(command)) throw new ResolutionIntegrityError('invalid-context', 'Expected a Pro action');
      const dice = createReplayDice(context, [command.playerId, command.type]);
      bindActionRerolls(context, dice, command.playerId);
      dice.optionalSpecialPro = version === PRO_ACTION_VERSION;
      context.state = applyMove(context.state, command, dice);
      if (version !== LEGACY_PRO_ACTION_VERSION && command.type === 'PASS') resolvePassReaction(context, dice);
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
  if (!eligible(start.origin, start.command, PRO_ACTION_VERSION)) return { status: 'unsupported' };
  return startResolution(start, actor, runner(rng, PRO_ACTION_VERSION));
}

export function resumeProActionResolution(saved: unknown, actor: TeamId, answer: unknown, rng: RNG): ResolutionResult {
  const version = isRecord(saved) && saved.engineVersion === LEGACY_PRO_ACTION_VERSION
    ? LEGACY_PRO_ACTION_VERSION
    : isRecord(saved) && saved.engineVersion === PREVIOUS_PRO_ACTION_VERSION
      ? PREVIOUS_PRO_ACTION_VERSION : PRO_ACTION_VERSION;
  return resumeResolution(saved, actor, answer, runner(rng, version));
}

