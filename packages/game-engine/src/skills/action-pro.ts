import type { GameState, Player, RNG } from '../core/types';
import { rollDie } from '../utils/dice';
import { createLogEntry } from '../utils/logging';
import { hasSkill } from './skill-effects';

/** Other than the movement and block adapters, only callers processing a die
 * during the active player's own action may offer this choice. */
export function canAttemptActionPro(state: GameState, player: Player, rng: RNG): boolean {
  const current = state.players.find(p => p.id === player.id);
  return Boolean(rng.chooseActionReroll && state.ruleset !== 'season_2' &&
    state.gamePhase === 'playing' && !state.isTurnover && current &&
    current.team === state.currentPlayer && hasSkill(current, 'pro') &&
    !current.usedRerollSkills?.includes('pro'));
}

export function tryActionPro<T>(
  state: GameState, player: Player, rng: RNG,
  purpose: string, initial: T, diceRoll: number, targetNumber: number,
  reroll: () => T, displayState: GameState = state,
): { state: GameState; result: T } {
  if (!canAttemptActionPro(state, player, rng) ||
      !rng.chooseActionReroll?.(displayState, { skill: 'pro', playerId: player.id, purpose, diceRoll, targetNumber })) {
    return { state, result: initial };
  }
  const check = rollDie(rng, 6, 'pro-check', player.id);
  const next = {
    ...state,
    players: state.players.map(p => p.id === player.id
      ? { ...p, usedRerollSkills: [...(p.usedRerollSkills ?? []), 'pro'] } : p),
    gameLog: [...state.gameLog, createLogEntry('dice', `Pro : ${check}/3+ ${check >= 3 ? '✓' : '✗'}`,
      player.id, player.team, { skill: 'pro', diceRoll: check, targetNumber: 3, success: check >= 3, purpose })],
  };
  return { state: next, result: check >= 3 ? reroll() : initial };
}

export function rollActivationWithPro(
  state: GameState, player: Player, rng: RNG, purpose: string, target: number, optionalSuccess = false,
): { state: GameState; roll: number } {
  const roll = rollDie(rng, 6, purpose, player.id);
  if (roll >= target && !(optionalSuccess && rng.optionalSpecialPro)) return { state, roll };
  const result = tryActionPro(state, player, rng, purpose, roll, roll, target,
    () => rollDie(rng, 6, purpose, player.id));
  return { state: result.state, roll: result.result };
}
