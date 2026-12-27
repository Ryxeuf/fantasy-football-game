/**
 * Système de jets de dés pour Blood Bowl
 * Gère tous les types de dés : D6, 2D6, dés de blocage, etc.
 */

import { RNG, Player, DiceResult, BlockResult, BlockDiceResult } from '../core/types';
import { BLOCK_DIE_FACES } from '../mechanics/block-dice-faces';
import { hasSkill } from '../skills/skill-effects';

/** Supplies a named die to an interruptible resolution or draws it normally. */
export function rollDie(rng: RNG, faces: number, purpose: string, actor?: string): number {
  if (rng.rollDie) return rng.rollDie(faces, purpose, actor);
  const value = Math.floor(rng() * faces) + 1;
  rng.observeDie?.(value, faces, purpose, actor);
  return value;
}

/**
 * Lance un dé à 6 faces
 * @param rng - Générateur de nombres aléatoires
 * @returns Un nombre entre 1 et 6
 */
export function rollD6(rng: RNG): number {
  const value = Math.floor(rng() * 6) + 1;
  rng.observeDie?.(value, 6, 'D6');
  return value;
}

/**
 * Lance deux dés à 6 faces
 * @param rng - Générateur de nombres aléatoires
 * @returns Un nombre entre 2 et 12
 */
export function roll2D6(rng: RNG): number {
  return rollDie(rng, 6, '2D6') + rollDie(rng, 6, '2D6');
}

/**
 * Calcule le target pour un jet d'esquive
 * @param player - Le joueur qui fait le jet
 * @param modifiers - Modificateurs (positifs améliorent le jet)
 * @returns Le target (entre 2 et 6)
 */
export function calculateDodgeTarget(player: Player, modifiers: number = 0): number {
  // Target = AG - modifiers (modificateurs positifs améliorent le jet)
  return Math.max(2, Math.min(6, player.ag - modifiers));
}

/**
 * Effectue un jet d'esquive
 * @param player - Le joueur qui fait le jet
 * @param rng - Générateur de nombres aléatoires
 * @param modifiers - Modificateurs
 * @returns Le résultat du jet d'esquive
 */
export function performDodgeRoll(
  player: Player, rng: RNG, modifiers: number = 0, purpose = 'dodge',
): DiceResult {
  const diceRoll = rollDie(rng, 6, purpose, player.id);
  const targetNumber = calculateDodgeTarget(player, modifiers);
  const success = diceRoll >= targetNumber;

  return {
    type: 'dodge',
    playerId: player.id,
    diceRoll,
    targetNumber,
    success,
    modifiers,
  };
}

/**
 * Calcule le target pour un jet d'armure
 * @param player - Le joueur qui fait le jet
 * @param modifiers - Modificateurs (positifs rendent l'armure plus difficile à percer)
 * @returns Le target (entre 2 et 12)
 */
export function calculateArmorTarget(player: Player, modifiers: number = 0): number {
  // En Blood Bowl, le jet d'armure se fait sur 2D6
  // L'armure est percée si le résultat est >= à la valeur d'armure du joueur
  // Les modificateurs positifs rendent l'armure plus difficile à percer (augmentent la valeur cible)
  // La valeur de base est l'armure du joueur (av), et on ajoute les modificateurs positifs
  // Stunty : la valeur d'armure est réduite de 1 (plus fragile), ce qui rend la
  // cassure plus facile. S'applique toujours, cumulatif avec tout autre modificateur.
  //
  // BUG fix : avant, seul `Math.min(12, ...)` était appliqué (pas de min
  // clamp). Si le total descendait à 0 ou négatif (debuffs cumulés),
  // l'armure « tient » seulement si roll >= target, et 2D6 ≥ 2 toujours
  // vrai → l'armure cassait dans 100% des cas mais avec une cible
  // illisible. Clamper à `2` (le minimum atteignable par 2D6) garde
  // le contrat « 2D6 >= target » cohérent.
  const stuntyAdjust = hasSkill(player, 'stunty') ? -1 : 0;
  return Math.max(2, Math.min(12, player.av + modifiers + stuntyAdjust));
}

/**
 * Effectue un jet d'armure
 * @param player - Le joueur qui fait le jet
 * @param rng - Générateur de nombres aléatoires
 * @param modifiers - Modificateurs
 * @returns Le résultat du jet d'armure
 */
export function performArmorRoll(player: Player, rng: RNG, modifiers: number = 0): DiceResult {
  const diceRoll = rollDie(rng, 6, 'armour', player.id) + rollDie(rng, 6, 'armour', player.id);
  const targetNumber = calculateArmorTarget(player, modifiers);
  // En Blood Bowl, l'armure est percée (échec) si le résultat est >= à la valeur d'armure
  // Donc success = false si diceRoll >= targetNumber
  const success = diceRoll < targetNumber;

  return {
    type: 'armor',
    playerId: player.id,
    diceRoll,
    targetNumber,
    success,
    modifiers,
  };
}

/**
 * Calcule le target pour un jet de ramassage de balle
 * @param player - Le joueur qui fait le jet
 * @param modifiers - Modificateurs (positifs améliorent le jet)
 * @returns Le target (entre 2 et 6)
 */
export function calculatePickupTarget(player: Player, modifiers: number = 0): number {
  // Target = AG - modifiers (modificateurs positifs améliorent le jet)
  return Math.max(2, Math.min(6, player.ag - modifiers));
}

/**
 * Effectue un jet de ramassage de balle
 * @param player - Le joueur qui fait le jet
 * @param rng - Générateur de nombres aléatoires
 * @param modifiers - Modificateurs
 * @returns Le résultat du jet de ramassage
 */
export function performPickupRoll(
  player: Player, rng: RNG, modifiers: number = 0, purpose = 'pickup',
): DiceResult {
  const diceRoll = rollDie(rng, 6, purpose, player.id);
  const targetNumber = calculatePickupTarget(player, modifiers);
  const success = diceRoll >= targetNumber;

  return {
    type: 'pickup',
    playerId: player.id,
    diceRoll,
    targetNumber,
    success,
    modifiers,
  };
}

/**
 * Converts a raw 1-6 die value to a BlockResult.
 *
 * Les six faces viennent de `BLOCK_DIE_FACES` (cf. `mechanics/block-dice-faces`),
 * seule table de reference : `PUSH_BACK` y figure deux fois, les quatre
 * autres icones une seule fois.
 */
export function blockResultFromRoll(roll: number): BlockResult {
  return BLOCK_DIE_FACES[roll - 1] ?? 'PUSH_BACK';
}

/**
 * Lance un dé de blocage
 * @param rng - Générateur de nombres aléatoires
 * @returns Un résultat de blocage
 */
export function rollBlockDice(rng: RNG): BlockResult {
  const roll = Math.floor(rng() * 6) + 1;
  rng.observeDie?.(roll, 6, 'block');
  return blockResultFromRoll(roll);
}

/**
 * Lance plusieurs dés de blocage
 * @param rng - Générateur de nombres aléatoires
 * @param count - Nombre de dés à lancer
 * @returns Un tableau de résultats de blocage
 */
export function rollBlockDiceMany(rng: RNG, count: number): BlockResult[] {
  const results: BlockResult[] = [];
  for (let i = 0; i < count; i++) {
    results.push(rollBlockDice(rng));
  }
  return results;
}

/**
 * Lance plusieurs dés de blocage avec les valeurs des dés
 * @param rng - Générateur de nombres aléatoires
 * @param count - Nombre de dés à lancer
 * @returns Un tableau d'objets contenant la valeur du dé et le résultat
 */
export function rollBlockDiceManyWithRolls(
  rng: RNG,
  count: number
): Array<{ diceRoll: number; result: BlockResult }> {
  const results: Array<{ diceRoll: number; result: BlockResult }> = [];
  for (let i = 0; i < count; i++) {
    const diceRoll = Math.floor(rng() * 6) + 1;
    rng.observeDie?.(diceRoll, 6, 'block');
    const result = blockResultFromRoll(diceRoll);
    results.push({ diceRoll, result });
  }
  return results;
}

/**
 * Effectue un jet de blocage complet
 * @param attacker - Le joueur attaquant
 * @param target - Le joueur cible
 * @param rng - Générateur de nombres aléatoires
 * @param offensiveAssists - Nombre d'assists offensives
 * @param defensiveAssists - Nombre d'assists défensives
 * @returns Le résultat complet du blocage
 */
export function performBlockRoll(
  attacker: Player,
  target: Player,
  rng: RNG,
  offensiveAssists: number,
  defensiveAssists: number
): BlockDiceResult {
  const attackerStrength = attacker.st + offensiveAssists;
  const targetStrength = target.st + defensiveAssists;

  // Single die roll — derive both display value and result from same RNG call
  const diceRoll = Math.floor(rng() * 6) + 1;
  rng.observeDie?.(diceRoll, 6, 'block', attacker.id);
  const result = blockResultFromRoll(diceRoll);

  return {
    type: 'block',
    playerId: attacker.id,
    targetId: target.id,
    diceRoll,
    result,
    offensiveAssists,
    defensiveAssists,
    totalStrength: attackerStrength,
    targetStrength: targetStrength,
  };
}
