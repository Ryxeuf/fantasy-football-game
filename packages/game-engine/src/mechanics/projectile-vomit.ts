/**
 * Mécanique de Vomissement Projectile (Projectile Vomit) pour Blood Bowl
 *
 * Règles BB2020/BB3 :
 * - Le joueur doit posséder le trait "Projectile Vomit"
 * - Action spéciale remplaçant un Blocage
 * - Cible adjacente unique (adversaire debout et actif)
 * - Jet de D6 : 2+ = succès, 1 = échec
 * - Succès : la cible est mise à terre → jet d'armure → jet de blessure si armure percée
 * - Mighty Blow s'applique au jet d'armure
 * - Échec : l'activation du joueur prend fin (PAS de turnover)
 */

import { GameState, Player, RNG, DiceResult } from '../core/types';
import { cloneGameState } from '../core/clone-state';
import { hasSkill } from '../skills/skill-effects';
import { rollActivationWithPro } from '../skills/action-pro';
import { rollD6 } from '../utils/dice';
import { performArmorRoll } from '../utils/dice';
import { performInjuryRoll } from './injury';
import { createLogEntry } from '../utils/logging';
import { isAdjacent } from './movement';
import { bounceBall } from './ball';

/**
 * Vérifie si un joueur peut utiliser Vomissement Projectile sur une cible
 */
export function canProjectileVomit(
  state: GameState,
  vomiter: Player,
  target: Player,
): boolean {
  // Le joueur doit avoir le trait Projectile Vomit
  if (!hasSkill(vomiter, 'projectile-vomit')) return false;
  // La cible doit être un adversaire
  if (vomiter.team === target.team) return false;
  // Adjacents
  if (!isAdjacent(vomiter.pos, target.pos)) return false;
  // La cible doit être debout et active
  if (target.stunned) return false;
  if (target.state !== undefined && target.state !== 'active') return false;

  return true;
}

/**
 * Exécute un Vomissement Projectile complet
 */
export function executeProjectileVomit(
  state: GameState,
  vomiter: Player,
  target: Player,
  rng: RNG,
): GameState {
  let newState = cloneGameState(state);

  // Log de l'action
  const actionLog = createLogEntry(
    'action',
    `${vomiter.name} tente un Vomissement Projectile sur ${target.name}`,
    vomiter.id,
    vomiter.team,
  );
  newState.gameLog = [...newState.gameLog, actionLog];

  // Jet de D6 : 2+ = succès, 1 = échec
  const attempted = rng.chooseActionReroll
    ? rollActivationWithPro(newState, vomiter, rng, 'projectile-vomit', 2, true)
    : { state: newState, roll: rollD6(rng) };
  newState = attempted.state;
  const diceRoll = attempted.roll;
  const targetNumber = 2;
  const success = diceRoll >= targetNumber;

  const diceResult: DiceResult = {
    type: 'vomit',
    playerId: vomiter.id,
    diceRoll,
    targetNumber,
    success,
    modifiers: 0,
  };
  newState.lastDiceResult = diceResult;

  const rollLog = createLogEntry(
    'dice',
    `Jet de Vomissement Projectile de ${vomiter.name}: ${diceRoll}/${targetNumber} ${success ? '✓' : '✗'}`,
    vomiter.id,
    vomiter.team,
    { diceRoll, targetNumber },
  );
  newState.gameLog = [...newState.gameLog, rollLog];

  if (success) {
    // Succès : la cible est mise à terre
    const knockdownLog = createLogEntry(
      'action',
      `${target.name} est mis à terre par le Vomissement Projectile !`,
      target.id,
      target.team,
    );
    newState.gameLog = [...newState.gameLog, knockdownLog];

    // Mettre la cible à terre (stunned)
    const targetIdx = newState.players.findIndex(p => p.id === target.id);
    newState.players[targetIdx] = { ...newState.players[targetIdx], stunned: true };

    // Si la cible avait le ballon, elle le perd et le ballon rebondit
    if (newState.players[targetIdx].hasBall) {
      newState.players[targetIdx] = { ...newState.players[targetIdx], hasBall: false };
      const ballLossLog = createLogEntry(
        'action',
        `${target.name} perd le ballon !`,
        target.id,
        target.team,
      );
      newState.gameLog = [...newState.gameLog, ballLossLog];
      newState = bounceBall(newState, rng);
    }

    // BB2020 rule : Mighty Blow ne s'applique PAS aux jets d'armure ni
    // de blessure issus de Projectile Vomit. C'est une exclusion explicite
    // dans le texte de Projectile Vomit. Avant ce fix, Mighty Blow donnait
    // +1 à l'armure de PV, ce qui sur-évaluait les profils Mighty Blow +
    // Projectile Vomit (rare mais existant via inducements / skill access).
    const armorResult = performArmorRoll(newState.players[targetIdx], rng, 0);
    newState.lastDiceResult = armorResult;

    const armorLog = createLogEntry(
      'dice',
      `Jet d'armure de ${target.name}: ${armorResult.diceRoll}/${armorResult.targetNumber} ${armorResult.success ? '(tient)' : '(percée)'}`,
      target.id,
      target.team,
      { diceRoll: armorResult.diceRoll, targetNumber: armorResult.targetNumber },
    );
    newState.gameLog = [...newState.gameLog, armorLog];

    // Si l'armure est percée, jet de blessure (sans bonus Mighty Blow non plus).
    if (!armorResult.success) {
      newState = performInjuryRoll(newState, newState.players[targetIdx], rng, 0, vomiter.id);
    }

    // BB2020 rule : « After Projectile Vomit has been used, the activated
    // player's activation ends. » L'activation termine APRES un succes
    // comme apres un echec. Avant le fix, pm n'etait set a 0 que sur
    // echec — un PV reussi laissait le joueur continuer son tour, contre
    // la regle officielle.
    newState = {
      ...newState,
      players: newState.players.map((p) =>
        p.id === vomiter.id ? { ...p, pm: 0 } : p,
      ),
    };
  } else {
    // Échec : l'activation du joueur prend fin (pm = 0), PAS de turnover
    newState.players = newState.players.map(p =>
      p.id === vomiter.id ? { ...p, pm: 0 } : p,
    );

    const failLog = createLogEntry(
      'action',
      `Le Vomissement Projectile de ${vomiter.name} échoue ! Son activation prend fin.`,
      vomiter.id,
      vomiter.team,
    );
    newState.gameLog = [...newState.gameLog, failLog];
  }

  return newState;
}

