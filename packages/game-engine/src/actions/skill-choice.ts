import type { GameState, Player, Position } from '../core/types';
import { getAdjacentOpponents } from '../mechanics/movement';
import { hasSkill } from '../skills/skill-effects';

export function availableSkill(state: GameState, player: Player, skill: 'dodge' | 'sure-feet' | 'sure-hands', from?: Position) {
  if (state.ruleset === 'season_2' || !hasSkill(player, skill)) return undefined;
  if (skill === 'dodge' && from && getAdjacentOpponents(state, from, player.team).some(p => hasSkill(p, 'tackle'))) return undefined;
  if (skill !== 'sure-hands' && player.usedRerollSkills?.includes(skill)) return undefined;
  return skill;
}
