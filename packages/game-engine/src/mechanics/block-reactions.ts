import type { GameState, Player, Position, RNG } from '../core/types';
import { isSeason2Rules } from '../core/ruleset';
import { canSkillReroll, getPickupSkillModifiers } from '../skills/skill-bridge';
import { hasSkill } from '../skills/skill-effects';
import { performPickupRoll } from '../utils/dice';
import { createLogEntry } from '../utils/logging';
import { bounceBall } from './ball';
import { canDumpOff, executeDumpOff, getDumpOffReceivers } from './dump-off';
import { calculatePickupModifiers, inBounds, isPositionOccupied, samePos } from './movement';

export type BlockReaction = 'dump-off' | 'trickster';

export interface BlockReactionChoices {
  chooseFirst(state: GameState, defender: Player): BlockReaction | undefined;
  chooseReceiver(
    state: GameState,
    attacker: Player,
    defender: Player,
    receivers: Player[]
  ): string | null;
  choosePlacement(state: GameState, defender: Player, squares: Position[]): Position | undefined;
  choosePickup(state: GameState, defender: Player, reroll?: boolean): boolean;
  deferredScorer(): string | undefined;
}

function tricksterSquares(state: GameState, attacker: Player, defender: Player): Position[] {
  if (!hasSkill(defender, 'trickster')) return [];
  const squares: Position[] = [];
  for (let x = attacker.pos.x - 1; x <= attacker.pos.x + 1; x++) {
    for (let y = attacker.pos.y - 1; y <= attacker.pos.y + 1; y++) {
      const position = { x, y };
      if (inBounds(state, position) && !isPositionOccupied(state, position)) squares.push(position);
    }
  }
  return squares;
}

function applyTrickster(
  state: GameState,
  defender: Player,
  position: Position,
  rng: RNG,
  choices: BlockReactionChoices
): GameState {
  const placed = { ...defender, pos: position };
  delete placed.chompedBy;
  const log = createLogEntry(
    'action',
    `${defender.name} utilise Farceur et se replace en (${position.x}, ${position.y})`,
    defender.id,
    defender.team,
    { skill: 'trickster' }
  );
  state = {
    ...state,
    players: state.players.map(player => {
      if (player.id === defender.id) return placed;
      if (!player.chompedBy?.includes(defender.id)) return player;
      const markers = player.chompedBy.filter(marker => marker !== defender.id);
      return { ...player, chompedBy: markers.length ? markers : undefined };
    }),
    ball: placed.hasBall ? position : state.ball,
    gameLog: [...state.gameLog, log],
  };
  if (placed.hasBall || !state.ball || !samePos(state.ball, position)) return state;
  if (
    isSeason2Rules(state.ruleset) ||
    hasSkill(placed, 'no-hands') ||
    !choices.choosePickup(state, placed)
  ) {
    return bounceBall(state, rng);
  }

  const modifiers =
    calculatePickupModifiers(state, position, placed.team) + getPickupSkillModifiers(state, placed);
  let result = performPickupRoll(placed, rng, modifiers, 'trickster-pickup');
  if (!result.success && (state.ruleset === 'season_2'
    ? canSkillReroll(placed, 'on-pickup', state)
    : hasSkill(placed, 'sure-hands') && choices.choosePickup({ ...state, lastDiceResult: result }, placed, true))) {
    result = performPickupRoll(placed, rng, modifiers, 'trickster-pickup');
  }
  const pickupLog = createLogEntry(
    'dice',
    `${placed.name} tente de ramasser le ballon avec Farceur (${result.diceRoll}/${result.targetNumber})`,
    placed.id,
    placed.team,
    { success: result.success, skill: 'trickster' }
  );
  state = { ...state, lastDiceResult: result, gameLog: [...state.gameLog, pickupLog] };
  if (!result.success) return bounceBall(state, rng);
  return {
    ...state,
    ball: undefined,
    players: state.players.map(player =>
      player.id === defender.id ? { ...player, hasBall: true } : player
    ),
  };
}

export function resolveBlockReactions(
  state: GameState,
  attacker: Player,
  defenderId: string,
  rng: RNG,
  choices: BlockReactionChoices
): GameState {
  const used = new Set<BlockReaction>();
  while (state.gamePhase === 'playing') {
    const defender = state.players.find(player => player.id === defenderId);
    if (!defender || state.hypnotizedPlayers?.includes(defender.id)) return state;
    const receivers =
      !used.has('dump-off') && canDumpOff(state, defender)
        ? getDumpOffReceivers(state, defender).filter(receiver => inBounds(state, receiver.pos))
        : [];
    const squares = used.has('trickster') ? [] : tricksterSquares(state, attacker, defender);
    const reaction =
      receivers.length && squares.length
        ? choices.chooseFirst(state, defender)
        : squares.length
          ? 'trickster'
          : receivers.length
            ? 'dump-off'
            : undefined;
    if (!reaction) return state;

    used.add(reaction);
    if (reaction === 'trickster') {
      const position = choices.choosePlacement(state, defender, squares);
      if (position) state = applyTrickster(state, defender, position, rng, choices);
    } else {
      const receiverId = choices.chooseReceiver(state, attacker, defender, receivers);
      if (receiverId === null) {
        const log = createLogEntry(
          'info',
          'Délestage refusé par le coach défenseur',
          defender.id,
          defender.team
        );
        state = { ...state, gameLog: [...state.gameLog, log] };
      } else {
        state = executeDumpOff(state, defender.id, receiverId, rng);
      }
    }
  }
  return state;
}

