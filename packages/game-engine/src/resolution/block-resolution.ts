import { applyMove } from '../actions/actions';
import type { BlockResult, GameState, Move, Position, RNG, TeamId } from '../core/types';
import { applyApothecaryChoice } from '../mechanics/apothecary';
import { checkTouchdowns, isInOpponentEndzone } from '../mechanics/ball';
import { BLOCK_DIE_FACE_INFO } from '../mechanics/block-dice-faces';
import type { BlockReactionChoices } from '../mechanics/block-reactions';
import type { BlockPushChoices } from '../mechanics/blocking';
import { canDumpOff, getDumpOffReceivers } from '../mechanics/dump-off';
import { hasFrenzy } from '../mechanics/frenzy';
import { needsActivationRoll } from '../mechanics/negative-traits';
import { hasSkill } from '../skills/skill-effects';
import { blockResultFromRoll } from '../utils/dice';
import { validateMove } from '../utils/referee';
import { resumeResolution, startResolution } from './command-runner';
import {
  isPosition,
  isRecord,
  ResolutionIntegrityError,
  type DecisionAnswer,
  type DecisionOption,
  type DecisionSpec,
  type ResolutionContext,
  type ResolutionResult,
  type ResolutionRunner,
  type ResolutionStart,
} from './contracts';
import { createReplayDice } from './replay-dice';
import { createBlockInjuryTrace } from './block-injury-trace';

// Bump this version when the reconstructed state, dice or decisions can change.
const BLOCK_RESOLUTION_VERSION = 'block-v1';
const PUSH_RESOLUTION_VERSION = 'block-v2';
const REACTION_RESOLUTION_VERSION = 'block-v3';
const INJURY_RESOLUTION_VERSION = 'block-v4';
type BlockVersion =
  | typeof BLOCK_RESOLUTION_VERSION
  | typeof PUSH_RESOLUTION_VERSION
  | typeof REACTION_RESOLUTION_VERSION
  | typeof INJURY_RESOLUTION_VERSION;

export type BlockResolutionStart = Omit<ResolutionStart, 'command'> & {
  command: Extract<Move, { type: 'BLOCK' }>;
};
export type BlockResolutionResult = ResolutionResult | { status: 'unsupported' };
export type BlockResolutionToken = Pick<DecisionAnswer, 'decisionId' | 'expectedRevision'>;

function pushOptionId(position: Position) {
  return `push:${position.x},${position.y}`;
}

function dumpOffOptionId(receiverId: string | null) {
  return receiverId === null ? 'decline-dump-off' : `dump-off:${receiverId}`;
}

function bindReactionChoices(
  context: ResolutionContext,
  decide: (spec: Omit<DecisionSpec, 'key'>) => DecisionOption
): BlockReactionChoices {
  let deferredScorer: string | undefined;
  return {
    chooseFirst(state, defender) {
      context.state = state;
      const selected = decide({
        rule: 'block-reaction-order',
        coach: defender.team,
        required: false,
        options: [
          { id: 'reaction-trickster', kind: 'accept' },
          { id: 'reaction-dump-off', kind: 'accept' },
          { id: 'decline-reactions', kind: 'decline' },
        ],
      });
      if (selected.id === 'reaction-trickster') return 'trickster';
      if (selected.id === 'reaction-dump-off') return 'dump-off';
    },
    chooseReceiver(state, attacker, defender, receivers) {
      context.state = {
        ...state,
        pendingDumpOff: {
          attackerId: attacker.id,
          targetId: defender.id,
          receiverOptions: receivers.map(player => player.id),
          pendingBlockMove: { type: 'BLOCK', playerId: attacker.id, targetId: defender.id },
        },
      };
      const options: DecisionOption[] = receivers.map(player => ({
        id: dumpOffOptionId(player.id),
        kind: 'player',
        playerId: player.id,
      }));
      options.push({ id: dumpOffOptionId(null), kind: 'decline' });
      const selected = decide({ rule: 'dump-off', coach: defender.team, required: false, options });
      return selected.kind === 'player' ? selected.playerId : null;
    },
    choosePlacement(state, defender, squares) {
      context.state = state;
      const options: DecisionOption[] = squares.map(position => ({
        id: `trickster:${position.x},${position.y}`,
        kind: 'square',
        position,
      }));
      options.push({ id: 'decline-trickster', kind: 'decline' });
      const selected = decide({
        rule: 'trickster',
        coach: defender.team,
        required: false,
        options,
      });
      if (selected.kind === 'square') {
        deferredScorer = isInOpponentEndzone(state, { ...defender, pos: selected.position })
          ? defender.id
          : undefined;
        return selected.position;
      }
    },
    choosePickup(state, defender, reroll = false) {
      context.state = state;
      return (
        decide({
          rule: reroll ? 'sure-hands-reroll' : 'trickster-pickup',
          coach: defender.team,
          required: false,
          options: [
            { id: reroll ? 'accept-reroll' : 'trickster-pick-up', kind: 'accept' },
            { id: reroll ? 'decline-reroll' : 'decline-trickster-pickup', kind: 'decline' },
          ],
        }).kind === 'accept'
      );
    },
    deferredScorer: () => deferredScorer,
  };
}

function coachFor(state: GameState, playerId: string): TeamId {
  const coach = state.players.find(player => player.id === playerId)?.team;
  if (!coach)
    throw new ResolutionIntegrityError('trace-divergence', 'Missing block decision maker');
  return coach;
}

function bindPushChoices(
  context: ResolutionContext,
  decide: (spec: Omit<DecisionSpec, 'key'>) => DecisionOption
): BlockPushChoices {
  return {
    chooseSkill(state, player, standFirm, squares) {
      context.state = state;
      const options: DecisionOption[] = squares.map(position => ({
        id: `sidestep:${position.x},${position.y}`,
        kind: 'square',
        position,
      }));
      if (standFirm) options.unshift({ id: 'stand-firm', kind: 'accept' });
      options.push({ id: 'decline', kind: 'decline' });
      const selected = decide({ rule: 'push-skill', coach: player.team, required: false, options });
      if (selected.kind === 'accept') return { kind: 'stand-firm' };
      if (selected.kind === 'square') return { kind: 'sidestep', square: selected.position };
    },
    chooseDirection(state, pending, chained) {
      const target = state.players.find(player => player.id === pending.targetId);
      if (!target) throw new ResolutionIntegrityError('trace-divergence', 'Missing push target');
      context.state = chained ? state : { ...state, pendingPushChoice: pending };
      const optionId = (direction: Position) =>
        chained ? `chain-${pushOptionId(direction)}` : pushOptionId(direction);
      const selected = decide({
        rule: chained ? 'chain-push-direction' : 'push-direction',
        coach: coachFor(state, pending.attackerId),
        required: true,
        options: pending.availableDirections.map(direction => ({
          id: optionId(direction),
          kind: 'square',
          position: { x: target.pos.x + direction.x, y: target.pos.y + direction.y },
        })),
      });
      const direction = pending.availableDirections.find(
        option => optionId(option) === selected.id
      );
      if (!direction)
        throw new ResolutionIntegrityError('trace-divergence', 'Missing push direction');
      return direction;
    },
    chooseFend(state, player) {
      context.state = state;
      return (
        decide({
          rule: 'push-fend',
          coach: player.team,
          required: false,
          options: [
            { id: 'fend', kind: 'accept' },
            { id: 'decline', kind: 'decline' },
          ],
        }).kind === 'accept'
      );
    },
    chooseCrowdApothecary(state, team) {
      context.state = state;
      return (
        decide({
          rule: 'crowd-apothecary',
          coach: team,
          required: false,
          options: [
            { id: 'use-apothecary', kind: 'accept' },
            { id: 'decline', kind: 'decline' },
          ],
        }).kind === 'accept'
      );
    },
    chooseFollowUp(state, pending) {
      context.state = { ...state, pendingFollowUpChoice: pending };
      return (
        decide({
          rule: 'follow-up',
          coach: coachFor(state, pending.attackerId),
          required: false,
          options: [
            { id: 'follow', kind: 'accept' },
            { id: 'stay', kind: 'decline' },
          ],
        }).kind === 'accept'
      );
    },
  };
}

function blockRunner(rng: RNG, engineVersion: BlockVersion): ResolutionRunner {
  const interactivePush = engineVersion !== BLOCK_RESOLUTION_VERSION;
  return {
    engineVersion,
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
      let decisionIndex = 0;
      const decide = (spec: Omit<DecisionSpec, 'key'>) =>
        context.decide({
          ...spec,
          key: interactivePush ? `block/${spec.rule}/${decisionIndex++}` : 'block/die-choice',
        });
      const injuryTrace =
        engineVersion === INJURY_RESOLUTION_VERSION
          ? createBlockInjuryTrace(context, decide)
          : undefined;
      const dice = createReplayDice(context, [command.playerId, command.targetId], die => {
        if (die.purpose === 'block')
          rolled.push({ id: die.id, result: blockResultFromRoll(die.value) });
        injuryTrace?.recordDie(die);
      });
      const choices = interactivePush ? bindPushChoices(context, decide) : undefined;
      if (choices && (engineVersion === REACTION_RESOLUTION_VERSION || injuryTrace)) {
        choices.reactions = bindReactionChoices(context, decide);
        choices.injuries = injuryTrace?.choices;
      }
      context.state = applyMove(context.state, command, dice, choices);
      while (context.state.pendingBlock) {
        const pending = context.state.pendingBlock;
        // A second Frenzy block can add a new pool during the preceding applyMove.
        const pool = interactivePush
          ? rolled.slice(rolled.length - pending.options.length)
          : rolled;
        if (
          pending.options.length !== pool.length ||
          pending.options.some((result, index) => result !== pool[index].result)
        ) {
          throw new ResolutionIntegrityError(
            'trace-divergence',
            'Offered block results differ from the dice'
          );
        }
        const chooserId = pending.chooser === 'attacker' ? pending.attackerId : pending.targetId;
        const seen = new Set<BlockResult>();
        const options: DecisionOption[] = pool.map(({ id, result }, index) => {
          // The first occurrence is also the option for legacy clients that send a face.
          const optionId = seen.has(result) ? `${result}/${index}` : result;
          seen.add(result);
          return { id: optionId, kind: 'die', dieId: id };
        });
        const selected = decide({
          rule: 'block-die-choice',
          coach: coachFor(context.state, chooserId),
          required: true,
          options,
        });
        const die = selected.kind === 'die' && pool.find(({ id }) => id === selected.dieId);
        if (!die)
          throw new ResolutionIntegrityError(
            'trace-divergence',
            'Missing block die for selected option'
          );
        context.state = applyMove(
          context.state,
          { ...command, type: 'BLOCK_CHOOSE', result: die.result },
          dice,
          choices
        );
        if (!interactivePush) break;
        if (context.state.pendingBlock === pending) {
          throw new ResolutionIntegrityError(
            'trace-divergence',
            'Block die choice did not advance the action'
          );
        }
      }
      const deferredScorer = choices?.reactions?.deferredScorer();
      const deferredTouchdown =
        deferredScorer !== undefined &&
        context.state.players.some(
          player =>
            player.id === deferredScorer &&
            player.hasBall &&
            !player.stunned &&
            isInOpponentEndzone(context.state, player)
        );
      if (deferredTouchdown) {
        const apothecary = context.state.pendingApothecary;
        if (apothecary) {
          // Une blessure du blocage doit être entièrement résolue avant de valider le touchdown.
          const option = decide({
            rule: 'block-apothecary',
            coach: apothecary.team,
            required: false,
            options: [
              { id: 'use-block-apothecary', kind: 'accept' },
              { id: 'decline-block-apothecary', kind: 'decline' },
            ],
          });
          context.state = applyApothecaryChoice(context.state, option.kind === 'accept', dice);
        }
        context.state = checkTouchdowns(context.state);
      }
      injuryTrace?.emitFinalized();
    },
  };
}

/** Start an opt-in simple block; keep the returned replay in trusted storage. */
export function startBlockResolution(
  start: BlockResolutionStart,
  actor: TeamId,
  rng: RNG
): BlockResolutionResult {
  return startBlock(start, actor, rng, BLOCK_RESOLUTION_VERSION);
}

/** Start an opt-in block that journals push and follow-up decisions in the same resolution. */
export function startBlockPushResolution(
  start: BlockResolutionStart,
  actor: TeamId,
  rng: RNG
): BlockResolutionResult {
  return startBlock(start, actor, rng, PUSH_RESOLUTION_VERSION);
}

/** Start an opt-in block with pre-block reactions, pushes and follow-up in the same journal. */
export function startBlockReactionResolution(
  start: BlockResolutionStart,
  actor: TeamId,
  rng: RNG
): BlockResolutionResult {
  return startBlock(start, actor, rng, REACTION_RESOLUTION_VERSION);
}

/** Start an opt-in block with injuries, apothecary and Regeneration in the same journal. */
export function startBlockInjuryResolution(
  start: BlockResolutionStart,
  actor: TeamId,
  rng: RNG
): BlockResolutionResult {
  return startBlock(start, actor, rng, INJURY_RESOLUTION_VERSION);
}

function startBlock(
  start: BlockResolutionStart,
  actor: TeamId,
  rng: RNG,
  engineVersion: BlockVersion
): BlockResolutionResult {
  const runner = blockRunner(rng, engineVersion);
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
        (hasFrenzy(attacker) && engineVersion === BLOCK_RESOLUTION_VERSION) ||
        needsActivationRoll(state, attacker) ||
        ((engineVersion === BLOCK_RESOLUTION_VERSION ||
          engineVersion === PUSH_RESOLUTION_VERSION) &&
          ((hasFrenzy(attacker) && hasSkill(target, 'dump-off')) ||
            (canDumpOff(state, target) && getDumpOffReceivers(state, target).length > 0)));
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
  const savedVersion = isRecord(saved) ? saved.engineVersion : undefined;
  const version =
    savedVersion === PUSH_RESOLUTION_VERSION ||
    savedVersion === REACTION_RESOLUTION_VERSION ||
    savedVersion === INJURY_RESOLUTION_VERSION
      ? savedVersion
      : BLOCK_RESOLUTION_VERSION;
  return resumeResolution(saved, actor, answer, blockRunner(rng, version));
}

/** Adapt legacy block moves to the distinct option IDs of each decision. */
export function resumeLegacyBlockChoice(
  saved: unknown,
  actor: TeamId,
  token: BlockResolutionToken,
  move: unknown,
  rng: RNG
): ResolutionResult {
  if (!isRecord(move)) return { status: 'rejected', code: 'invalid-option' };
  let optionId: string;
  if (
    move.type === 'BLOCK_CHOOSE' &&
    typeof move.result === 'string' &&
    Object.hasOwn(BLOCK_DIE_FACE_INFO, move.result)
  ) {
    optionId = move.result;
  } else if (move.type === 'PUSH_CHOOSE' && isPosition(move.direction)) {
    optionId = pushOptionId(move.direction);
  } else if (move.type === 'FOLLOW_UP_CHOOSE' && typeof move.followUp === 'boolean') {
    optionId = move.followUp ? 'follow' : 'stay';
  } else if (
    move.type === 'DUMP_OFF_CHOOSE' &&
    (move.receiverId === null || typeof move.receiverId === 'string')
  ) {
    optionId = dumpOffOptionId(move.receiverId);
  } else if (move.type === 'APOTHECARY_CHOOSE' && typeof move.useApothecary === 'boolean') {
    optionId = move.useApothecary ? 'use-apothecary' : 'decline-apothecary';
  } else {
    return { status: 'rejected', code: 'invalid-option' };
  }
  if (!isRecord(saved) || !isRecord(saved.command) || saved.command.type !== 'BLOCK') {
    return {
      status: 'integrity-error',
      code: 'invalid-context',
      message: 'Expected a saved block command',
    };
  }
  if (move.type === 'DUMP_OFF_CHOOSE') {
    if (
      (saved.engineVersion !== REACTION_RESOLUTION_VERSION &&
        saved.engineVersion !== INJURY_RESOLUTION_VERSION) ||
      move.passerId !== saved.command.targetId
    ) {
      return { status: 'rejected', code: 'invalid-option' };
    }
  } else if (move.type === 'APOTHECARY_CHOOSE') {
    if (saved.engineVersion !== INJURY_RESOLUTION_VERSION) {
      return { status: 'rejected', code: 'invalid-option' };
    }
  } else if (move.playerId !== saved.command.playerId || move.targetId !== saved.command.targetId) {
    return { status: 'rejected', code: 'invalid-option' };
  }
  if (saved.engineVersion === BLOCK_RESOLUTION_VERSION && move.type !== 'BLOCK_CHOOSE') {
    return { status: 'rejected', code: 'invalid-option' };
  }
  return resumeBlockResolution(saved, actor, { ...token, optionId }, rng);
}

