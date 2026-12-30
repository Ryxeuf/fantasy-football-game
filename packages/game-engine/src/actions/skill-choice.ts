import type { GameState, Player, Position, RNG } from '../core/types';
import { getAdjacentOpponents } from '../mechanics/movement';
import { hasSkill } from '../skills/skill-effects';

export function availableSkill(state: GameState, player: Player, skill: 'dodge' | 'sure-feet' | 'sure-hands', from?: Position) {
  if (state.ruleset === 'season_2' || !hasSkill(player, skill)) return undefined;
  if (skill === 'dodge' && from && getAdjacentOpponents(state, from, player.team).some(p => hasSkill(p, 'tackle'))) return undefined;
  if (skill !== 'sure-hands' && player.usedRerollSkills?.includes(skill)) return undefined;
  return skill;
}


/** Only called during the mover's own action, for a failed eligible die. */
export function movementRerollOffer(
  state: GameState, player: Player, rng: Pick<RNG, 'legacyMovementRerolls'>,
  native: 'dodge' | 'sure-feet' | 'sure-hands', from?: Position,
): Pick<NonNullable<GameState['pendingReroll']>, 'skill' | 'proFallback'> {
  const skill = availableSkill(state, player, native, from);
  const current = state.players.find(p => p.id === player.id);
  const pro = !rng.legacyMovementRerolls && state.ruleset !== 'season_2' &&
    state.gamePhase === 'playing' && state.currentPlayer === player.team &&
    !state.isTurnover && current && hasSkill(current, 'pro') &&
    !current.usedRerollSkills?.includes('pro');
  if (!pro) return { skill };
  if (skill) return { skill, proFallback: true };
  return { skill: 'pro' };
}
