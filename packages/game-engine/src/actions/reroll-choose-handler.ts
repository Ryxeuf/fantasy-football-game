/**
 * S27.8.14 — Module dedie a `handleRerollChoose`, le plus gros handler
 * de `choice-handlers.ts` (~199 lignes incluant les helpers privesS).
 * Extrait pour ramener `choice-handlers.ts` sous la cible secondaire
 * DoD `<= 400 lignes`.
 *
 * Le flux complet est preserve :
 *  1. Si `useReroll === false` : appliquer l'echec original
 *     (`applyRollFailure` ou `applyPickupFailure`).
 *  2. Sinon, test Solitaire (Loner) si applicable : si rate, la
 *     relance est consommee mais l'echec original s'applique.
 *  3. Si autorise (avec ou sans Loner reussi), consommer la relance
 *     et rejouer le jet (dodge / GFI / pickup).
 *
 * Aucune dependance vers `actions.ts` ni vers `choice-handlers.ts` :
 * tous les helpers proviennent de `mechanics/*`, `core/*`, `utils/*`,
 * `skills/*`, `actions/failure-helpers`, `actions/ball-pickup`.
 */

import type {
  GameState,
  Player,
  RNG,
  TeamId,
} from '../core/types';
import { cloneGameState } from '../core/clone-state';
import { getArmBarBonus } from '../mechanics/arm-bar';
import {
  isInOpponentEndzone,
  awardTouchdown,
} from '../mechanics/ball';
import { samePos } from '../mechanics/movement';
import { movementRerollOffer } from './skill-choice';
import { canUseTeamReroll } from '../core/game-state';
import { hasSkill } from '../skills/skill-effects';
import {
  performDodgeRollWithNotification,
  performPickupRollWithNotification,
} from '../utils/dice-notifications';
import { createLogEntry } from '../utils/logging';
import { rollDie } from '../utils/dice';
import { applyRollFailure, applyPickupFailure } from './failure-helpers';
import { handleBallPickup } from './ball-pickup';
import { getWeatherModifiers } from '../mechanics/weather-effects';

/**
 * Retourne le seuil Loner du joueur (3, 4 ou 5) ou `null` s'il n'a
 * pas Loner.
 */
export function getLonerThreshold(player: Player): number | null {
  if (hasSkill(player, 'loner-3')) return 3;
  if (hasSkill(player, 'loner-4')) return 4;
  if (hasSkill(player, 'loner-5')) return 5;
  return null;
}

/** Errata S3 du 9 décembre 2026 : le capitaine ne donne plus de relance gratuite. */
function consumeTeamReroll(state: GameState, team: TeamId): GameState {
  const newRerolls = { ...state.teamRerolls };
  if (team === 'A') {
    newRerolls.teamA = Math.max(0, (newRerolls.teamA ?? 0) - 1);
  } else {
    newRerolls.teamB = Math.max(0, (newRerolls.teamB ?? 0) - 1);
  }
  return { ...state, teamRerolls: newRerolls, rerollUsedThisTurn: true };
}

/**
 * Gere la decision sur l'utilisation d'une relance d'equipe pour un
 * jet rate (dodge / GFI / pickup), avec test Solitaire (Loner) le cas
 * echeant. Si le test Loner echoue, la relance est consommee mais
 * l'echec original s'applique.
 */
export function handleRerollChoose(
  state: GameState,
  move: { type: 'REROLL_CHOOSE'; useReroll: boolean },
  rng: RNG,
): GameState {
  if (!state.pendingReroll) return state;

  const {
    skill, proFallback, rushAfterDodge, rollType,
    playerId,
    team,
    modifiers,
    playerIndex,
    from,
    to,
  } = state.pendingReroll;
  // BUG fix immutabilite : shallow clone `{...state}` ne suffit pas car
  // les helpers `applyRollFailure` / `applyPickupFailure` / `handleBallPickup`
  // ont historiquement mute `state.players[idx]` directement. Avec un
  // shallow clone, `newState.players` est la MEME ref que `state.players`
  // du caller → corruption cross-state. Apres le fix immutabilite de ces
  // helpers (cette PR), le shallow clone est SUFFISANT. Sprint Perf : on
  // utilise `cloneGameState` (drop-in plus rapide que `structuredClone`,
  // cf. core/clone-state.ts) tout en preservant la defense-in-depth.
  let newState: GameState = cloneGameState({ ...state, pendingReroll: undefined });

  if (!move.useReroll) {
    // Refusing a source leaves the original die untouched. A Pro attempt
    // itself (even a failed 3+ check) never offers another source.
    if (proFallback && skill && skill !== 'pro') {
      return { ...newState, pendingReroll: { ...state.pendingReroll, skill: 'pro', proFallback: undefined } };
    }
    if (skill === 'pro' && canUseTeamReroll(state, team)) {
      return { ...newState, pendingReroll: { ...state.pendingReroll, skill: undefined, proFallback: undefined } };
    }
    // Relance refusee : appliquer les consequences de l'echec
    const declineLog = createLogEntry(
      'action',
      `Relance refusée`,
      playerId,
      team,
    );
    newState.gameLog = [...newState.gameLog, declineLog];

    if (rollType === 'pickup') {
      return applyPickupFailure(newState, playerIndex, rng);
    } else {
      // dodge ou gfi : chute + turnover
      return applyRollFailure(newState, playerIndex, rng);
    }
  }

  // Verification Loner : le joueur doit reussir un jet D6 >= seuil
  const lonerPlayer = newState.players[playerIndex];
  const lonerThreshold = skill ? null : getLonerThreshold(lonerPlayer);
  if (lonerThreshold !== null) {
    const lonerRoll = rollDie(rng, 6, 'loner', playerId);
    const lonerSuccess = lonerRoll >= lonerThreshold;
    const lonerLog = createLogEntry(
      'dice',
      `Solitaire (${lonerThreshold}+) : ${lonerRoll}/${lonerThreshold} ${
        lonerSuccess ? '✓' : '✗'
      }`,
      playerId,
      team,
      {
        diceRoll: lonerRoll,
        targetNumber: lonerThreshold,
        success: lonerSuccess,
      },
    );
    newState.gameLog = [...newState.gameLog, lonerLog];

    if (!lonerSuccess) {
      // Loner check failed: team reroll is consumed (wasted), original
      // failure applies
      newState = consumeTeamReroll(newState, team);
      const wastedLog = createLogEntry(
        'action',
        `Relance d'équipe gaspillée (Solitaire raté)`,
        playerId,
        team,
      );
      newState.gameLog = [...newState.gameLog, wastedLog];

      if (rollType === 'pickup') {
        return applyPickupFailure(newState, playerIndex, rng);
      } else {
        return applyRollFailure(newState, playerIndex, rng);
      }
    }
  }

  if (skill) {
    if (skill !== 'sure-hands') {
      newState.players = newState.players.map(p => p.id === playerId
        ? { ...p, usedRerollSkills: [...(p.usedRerollSkills ?? []), skill] } : p);
    }
  } else {
    newState = consumeTeamReroll(newState, team);
  }
  if (skill === 'pro') {
    const check = rollDie(rng, 6, 'pro-check', playerId);
    newState.gameLog = [...newState.gameLog, createLogEntry(
      'dice', `Pro : ${check}/3+ ${check >= 3 ? '✓' : '✗'}`,
      playerId, team, { skill: 'pro', diceRoll: check, targetNumber: 3, success: check >= 3 },
    )];
    if (check < 3) {
      if (rollType === 'pickup') return applyPickupFailure(newState, playerIndex, rng);
      const armBar = rollType === 'dodge' && from ? getArmBarBonus(newState, newState.players[playerIndex], from) : 0;
      return applyRollFailure(newState, playerIndex, rng, armBar);
    }
  }
  const rerollLog = createLogEntry(
    'action',
    skill ? 'Relance de compétence · ' + skill : `Relance d'équipe utilisée !`,
    playerId,
    team,
  );
  newState.gameLog = [...newState.gameLog, rerollLog];

  if (rollType === 'dodge') {
    // Relancer le jet d'esquive
    const dodgeResult = performDodgeRollWithNotification(
      newState.players[playerIndex],
      rng,
      modifiers,
      skill ? 'dodge-skill-reroll' : 'dodge-team-reroll',
    );
    newState.lastDiceResult = dodgeResult;
    const logEntry = createLogEntry(
      'dice',
      `Relance esquive: ${dodgeResult.diceRoll}/${dodgeResult.targetNumber} ${
        dodgeResult.success ? '✓' : '✗'
      }`,
      playerId,
      team,
      {
        diceRoll: dodgeResult.diceRoll,
        targetNumber: dodgeResult.targetNumber,
        success: dodgeResult.success,
      },
    );
    newState.gameLog = [...newState.gameLog, logEntry];

    if (dodgeResult.success) {
      if (rushAfterDodge) {
        const mover = newState.players[playerIndex];
        const targetNumber = 2 - getWeatherModifiers(newState.weatherCondition).gfiModifier;
        const diceRoll = rollDie(rng, 6, 'rush', playerId);
        const success = diceRoll >= targetNumber;
        newState.lastDiceResult = { type: 'gfi', playerId, playerName: mover.name, diceRoll, targetNumber, success, modifiers: 0 };
        newState.gameLog = [...newState.gameLog, createLogEntry('dice', 'Sprint après esquive', playerId, team, { diceRoll, targetNumber, success })];
        if (!success) {
          const reroll = movementRerollOffer(newState, mover, rng, 'sure-feet');
          if (!reroll.skill && !canUseTeamReroll(newState, team)) return applyRollFailure(newState, playerIndex, rng);
          return { ...newState, pendingReroll: { ...reroll, rollType: 'gfi', playerId, playerIndex, team, targetNumber, modifiers: 0, to: mover.pos } };
        }
      }
      // Touchdown check
      const mover = newState.players[playerIndex];
      if (mover.hasBall && isInOpponentEndzone(newState, mover)) {
        return awardTouchdown(newState, mover.team, mover);
      }
      if (newState.ball && !mover.hasBall && newState.ball.x === mover.pos.x && newState.ball.y === mover.pos.y) {
        return handleBallPickup(newState, mover, rng, playerIndex);
      }
      return newState;
    } else {
      // Echec apres team reroll : appliquer l'echec avec bonus Arm Bar.
      const dodger = newState.players[playerIndex];
      const armBarBonus = from ? getArmBarBonus(newState, dodger, from) : 0;
      return applyRollFailure(newState, playerIndex, rng, armBarBonus);
    }
  } else if (rollType === 'gfi') {
    // BUG fix audit round 4 : avant, le seuil de relance GFI etait
    // hardcode a 2+. En Blizzard, le seuil normal devient 3+ (modifier
    // meteo -1) → la relance ignorait cette penalite et passait sur
    // 2+, donnant un avantage incorrect au joueur. Fix : utiliser la
    // meme fonction de seuil que le jet original (gfiTargetFromWeather).
    const weatherMods = getWeatherModifiers(newState.weatherCondition);
    const gfiTarget = 2 - weatherMods.gfiModifier;
    const gfiRoll = rollDie(rng, 6, 'rush');
    const gfiSuccess = gfiRoll >= gfiTarget;
    newState.lastDiceResult = { type: 'gfi', playerId, playerName: lonerPlayer.name, diceRoll: gfiRoll, targetNumber: gfiTarget, success: gfiSuccess, modifiers: 0 };
    const logEntry = createLogEntry(
      'dice',
      `Relance GFI: ${gfiRoll}/${gfiTarget} ${gfiSuccess ? '✓' : '✗'}`,
      playerId,
      team,
      { diceRoll: gfiRoll, targetNumber: gfiTarget, success: gfiSuccess },
    );
    newState.gameLog = [...newState.gameLog, logEntry];

    if (gfiSuccess) {
      if (state.pendingReroll.blitzTargetId) return newState;
      // Touchdown check
      const mover = newState.players[playerIndex];
      if (mover.hasBall && isInOpponentEndzone(newState, mover)) {
        return awardTouchdown(newState, mover.team, mover);
      }
      // Ball pickup check
      if (newState.ball && to && samePos(newState.ball, to)) {
        return handleBallPickup(newState, mover, rng, playerIndex);
      }
      return newState;
    } else {
      return applyRollFailure(newState, playerIndex, rng);
    }
  } else if (rollType === 'pickup') {
    // Relancer le jet de pickup
    const pickupResult = performPickupRollWithNotification(
      newState.players[playerIndex],
      rng,
      modifiers,
    );
    newState.lastDiceResult = pickupResult;
    const logEntry = createLogEntry(
      'dice',
      `Relance pickup: ${pickupResult.diceRoll}/${pickupResult.targetNumber} ${
        pickupResult.success ? '✓' : '✗'
      }`,
      playerId,
      team,
      {
        diceRoll: pickupResult.diceRoll,
        targetNumber: pickupResult.targetNumber,
        success: pickupResult.success,
      },
    );
    newState.gameLog = [...newState.gameLog, logEntry];

    if (pickupResult.success) {
      newState.ball = undefined;
      newState.players[playerIndex] = {
        ...newState.players[playerIndex],
        hasBall: true,
      };
      const successLog = createLogEntry(
        'action',
        `Ballon ramassé avec succès (relance)`,
        playerId,
        team,
      );
      newState.gameLog = [...newState.gameLog, successLog];
      // Touchdown check
      const picker = newState.players[playerIndex];
      if (isInOpponentEndzone(newState, picker)) {
        return awardTouchdown(newState, picker.team, picker);
      }
      return newState;
    } else {
      return applyPickupFailure(newState, playerIndex, rng);
    }
  }

  return newState;
}


