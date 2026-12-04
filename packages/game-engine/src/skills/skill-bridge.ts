/**
 * Bridge entre le skill-registry et le moteur de jeu.
 * Fournit des fonctions utilitaires pour collecter les modificateurs
 * de compétences lors des jets de dés (dodge, pickup, etc.).
 */

import type { Player, GameState, Position, TeamId } from '../core/types';
import type { SkillTrigger, SkillContext } from './skill-registry';
import { collectModifiers, getSkillEffect, getOncePerMatchSlugsToConsume } from './skill-registry';
import { markStarPlayerRuleUsed } from './star-player-rules';
import { getAdjacentOpponents } from '../mechanics/movement';
import { hasSkill } from './skill-effects';
import { createLogEntry } from '../utils/logging';

/**
 * Marque les star player rules « once-per-match » consommés par un
 * trigger. À appeler après que le caller a effectivement utilisé les
 * modifiers retournés par `collectModifiers` (jet d'armure, esquive,
 * etc.). Sans cet appel, les skills une-fois-par-match (Crushing Blow,
 * Pirouette, Casse-Os) firent à chaque trigger → infinite uses.
 */
export function consumeOncePerMatchSkills(
  state: GameState,
  player: Player,
  trigger: SkillTrigger,
  ctx: Omit<SkillContext, 'player' | 'currentTrigger'> = { state },
): GameState {
  const slugs = getOncePerMatchSlugsToConsume(player, trigger, ctx);
  let newState = state;
  for (const slug of slugs) {
    newState = markStarPlayerRuleUsed(newState, player.id, slug);
  }
  return newState;
}

/**
 * Calcule les modificateurs de compétences pour un jet d'esquive.
 * Inclut les bonus du joueur (Two Heads, Break Tackle, Stunty, Very Long Legs)
 * et les malus des adversaires adjacents au départ (Prehensile Tail, Diving Tackle).
 */
export function getDodgeSkillModifiers(
  state: GameState,
  player: Player,
  from: Position
): number {
  // Bonus du joueur qui esquive
  const playerMods = collectModifiers(player, 'on-dodge', { state });
  const playerBonus = playerMods.dodgeModifier ?? 0;

  // Malus des adversaires adjacents à la case de départ
  const opponents = getAdjacentOpponents(state, from, player.team);
  let opponentPenalty = 0;
  for (const opp of opponents) {
    const oppMods = collectModifiers(opp, 'on-dodge', { state });
    opponentPenalty += oppMods.dodgeModifier ?? 0;
  }

  return playerBonus + opponentPenalty;
}

/**
 * BB3 S3 Diving Tackle : « Place this player Prone, and the dodge roll
 * suffers -2 ». Le coût « Prone » manquait — Diving Tackle donnait le
 * -2 sans poser le tackleur au sol. Maintenant, les tackleurs adjacents
 * qui ont contribue au -2 sont mis Prone (stunned=true). Le caller
 * decide a quel moment appliquer (typiquement apres la resolution
 * dodge — meme si le dodger reussit/echoue, le tackleur tombe).
 *
 * NOTE : la regle officielle est opt-in cote defenseur. Le moteur
 * applique auto (le -2 est toujours avantageux contre la perte du
 * Prone qui dure 1 tour). Future amelioration : passer par une UI
 * prompt « may declare Diving Tackle ».
 */
export function applyDivingTacklePronePostDodge(
  state: GameState,
  dodgerTeam: TeamId,
  from: Position,
): GameState {
  const opponents = getAdjacentOpponents(state, from, dodgerTeam);
  const tacklers = opponents.filter(
    (opp) =>
      hasSkill(opp, 'diving-tackle') || hasSkill(opp, 'diving_tackle'),
  );
  if (tacklers.length === 0) return state;

  let newState = state;
  for (const tackler of tacklers) {
    // BUG fix audit round 4 : avant, `Date.now()` etait utilise pour
    // construire l'id de log, cassant la determinisme replay. Maintenant
    // on passe par `createLogEntry` qui derive l'id du contenu (hash).
    const dtLog = createLogEntry(
      'action',
      `${tackler.name} se place au sol pour Diving Tackle.`,
      tackler.id,
      tackler.team,
      { skill: 'diving-tackle' },
    );
    newState = {
      ...newState,
      players: newState.players.map((p) =>
        p.id === tackler.id ? { ...p, stunned: true } : p,
      ),
      gameLog: [...newState.gameLog, dtLog],
    };
  }
  return newState;
}

/**
 * Calcule les modificateurs de compétences pour un jet de ramassage.
 * Inclut les bonus du joueur (Extra Arms, Big Hand).
 */
export function getPickupSkillModifiers(
  state: GameState,
  player: Player
): number {
  const mods = collectModifiers(player, 'on-pickup', { state });
  return mods.pickupModifier ?? 0;
}

/**
 * Vérifie si une compétence du joueur permet de relancer un jet pour le trigger donné.
 * Remplace les fonctions canRerollDodge, canRerollPickup, canRerollGFI hardcodées.
 */
/**
 * Détermine le contexte skills pour un jet d'armure donné.
 *
 * - `clawsActive` : Claws fait que l'armure casse toujours sur 8+ (Iron Hard
 *   Skin l'annule).
 * - `ironHardSkinActive` : le défenseur possède Iron Hard Skin. Quand ce
 *   drapeau est levé, aucun modificateur positif au jet d'armure provenant
 *   des Skills, Traits, Special Rules ou Prayers to Nuffle de l'attaquant
 *   ne doit être appliqué (Claws, Mighty Blow sur l'armure, Dirty Player,
 *   bonus Chainsaw, etc.). Le jet de BLESSURE n'est pas concerné.
 */
export function getArmorSkillContext(
  state: GameState,
  attacker: Player,
  defender: Player
): { clawsActive: boolean; ironHardSkinActive: boolean } {
  const attackerHasClaws = getSkillEffect('claws');
  const defenderHasIronHardSkin = getSkillEffect('iron-hard-skin');

  const clawsApplies = attackerHasClaws?.canApply({
    player: attacker,
    state,
  }) ?? false;

  const ironHardSkinApplies = defenderHasIronHardSkin?.canApply({
    player: defender,
    state,
  }) ?? false;

  return {
    clawsActive: clawsApplies && !ironHardSkinApplies,
    ironHardSkinActive: ironHardSkinApplies,
  };
}

/**
 * Collecte les modificateurs de blessure pour un joueur (défenseur).
 * Inclut Thick Skull (-1 au jet de blessure).
 */
export function getInjurySkillModifiers(
  state: GameState,
  player: Player
): number {
  const mods = collectModifiers(player, 'on-injury', { state });
  return mods.injuryModifier ?? 0;
}

/**
 * Collecte les modificateurs d'armure pour une faute.
 * Inclut Dirty Player +1.
 */
export function getFoulArmorSkillModifiers(
  state: GameState,
  player: Player
): number {
  const mods = collectModifiers(player, 'on-foul', { state });
  return mods.armorModifier ?? 0;
}

/**
 * Indique si un joueur peut ignorer l'expulsion automatique sur un doublet
 * naturel au jet d'armure d'une faute. Correspond au skill `sneaky-git`.
 */
export function isSneakyGitActive(state: GameState, player: Player): boolean {
  const effect = getSkillEffect('sneaky-git');
  return effect?.canApply({ player, state }) ?? false;
}

/**
 * Vérifie si un joueur possède Guard via le skill-registry.
 * Remplace l'appel direct à hasGuard() de skill-effects.
 */
export function checkGuard(player: Player, state: GameState): boolean {
  const effect = getSkillEffect('guard');
  return effect?.canApply({ player, state }) ?? false;
}

/**
 * Vérifie si Block annule BOTH_DOWN via le skill-registry.
 * Remplace blockNegatesBothDown() de skill-effects.
 */
export function checkBlockNegatesBothDown(player: Player, state: GameState): boolean {
  const effect = getSkillEffect('block');
  return effect?.canApply({ player, state, blockResult: 'BOTH_DOWN' }) ?? false;
}

/**
 * Vérifie si Dodge transforme STUMBLE en PUSH_BACK via le skill-registry.
 * Dodge est annulé si l'attaquant a Tackle.
 * Remplace dodgeNegatesStumble() de skill-effects.
 */
export function checkDodgeNegatesStumble(
  defender: Player,
  attacker: Player,
  state: GameState
): boolean {
  const effect = getSkillEffect('dodge');
  if (!effect) return false;
  if (!effect.canApply({ player: defender, state })) return false;
  const result = effect.modifyBlockResult?.({
    player: defender,
    state,
    blockResult: 'STUMBLE',
    opponent: attacker,
  });
  return result === 'PUSH_BACK';
}

/**
 * Vérifie si Wrestle s'active sur BOTH_DOWN via le skill-registry.
 * Remplace wrestleOnBothDown() de skill-effects.
 */
export function checkWrestleOnBothDown(player: Player, state: GameState): boolean {
  const effect = getSkillEffect('wrestle');
  return effect?.canApply({ player, state, blockResult: 'BOTH_DOWN' }) ?? false;
}

/**
 * Retourne le bonus Mighty Blow (+1) via le skill-registry.
 * Remplace getMightyBlowBonus() de skill-effects.
 */
export function getMightyBlowBonusFromRegistry(
  player: Player, state: GameState, stuntyInjuryTable = false,
): number {
  const mods = collectModifiers(player, 'on-armor', { state, stuntyInjuryTable });
  return mods.armorModifier ?? 0;
}

export function canSkillReroll(
  player: Player,
  trigger: SkillTrigger,
  state: GameState
): boolean {
  for (const skillSlug of player.skills) {
    const effect = getSkillEffect(skillSlug);
    if (!effect) continue;
    if (!effect.triggers.includes(trigger)) continue;
    if (!effect.canApply({ player, state })) continue;
    if (effect.canReroll && effect.canReroll({ player, state })) {
      return true;
    }
  }
  return false;
}
