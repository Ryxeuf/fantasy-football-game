/**
 * Systeme d'apothecaire pour Blood Bowl (BB2020)
 *
 * Regles:
 * - Chaque equipe peut avoir un apothecaire (une utilisation par match)
 * - Sur KO: le joueur va en Reserves au lieu de KO
 * - Sur Casualty: re-lance le D16, le coach garde le meilleur resultat,
 *   le joueur va en Reserves
 * - Ne peut PAS etre utilise sur Stunned
 */

import { GameState, TeamId, RNG, CasualtyOutcome, PendingApothecary, Player } from '../core/types';
import { cloneGameState } from '../core/clone-state';
import { movePlayerToDugoutZone } from './dugout';
import {
  rollLastingInjuryType,
  applyLastingInjuryStat,
  revertLastingInjuryStat,
} from './injury';
import { tryRegeneration } from './regeneration';
import { createLogEntry } from '../utils/logging';
import { hasSkill } from '../skills/skill-effects';
import { rollDie } from '../utils/dice';

/** Severity ranking for casualty outcomes (lower = less severe) */
const CASUALTY_SEVERITY: Record<CasualtyOutcome, number> = {
  badly_hurt: 0,
  seriously_hurt: 1,
  serious_injury: 2,
  lasting_injury: 3,
  dead: 4,
};

/**
 * Checks if the team has an apothecary available for the given player
 */
export function isApothecaryAvailable(state: GameState, playerId: string): boolean {
  const player = state.players.find(p => p.id === playerId);
  if (!player) return false;

  if (!state.apothecaryAvailable) return false;
  const teamKey = player.team === 'A' ? 'teamA' : 'teamB';
  // BB2020 : apothecaryAvailable est un compteur (un apothecary natif
  // ou achete via Wandering Apothecary/Igor inducement = +1 use). Le
  // joueur peut soigner si compteur > 0.
  return (state.apothecaryAvailable[teamKey] ?? 0) > 0;
}

/**
 * Rolls a D16 casualty outcome (same logic as in injury.ts handleCasualty)
 *
 * BB2020 rule : « Stunty players suffer +1 modifier to any Casualty roll
 * made against them. » Le modificateur s'applique aussi au re-roll
 * apothecary. Avant le fix, le re-roll D16 ne tenait pas compte du
 * Stunty → la mecanique cherchait a soigner un Goblin/Halfling avec un
 * D16 base alors que la regle veut +1 (rendant les blessures graves
 * plus probables, donc le re-roll moins "sain" qu'il devrait).
 */
function rollCasualtyOutcome(
  rng: RNG,
  player?: Player,
): { roll: number; outcome: CasualtyOutcome; stuntyMod: number } {
  const stuntyMod = player && hasSkill(player, 'stunty') ? 1 : 0;
  const rawRoll = rollDie(rng, 16, 'apothecary-casualty', player?.id);
  const roll = Math.min(16, rawRoll + stuntyMod);

  if (roll <= 6) return { roll, outcome: 'badly_hurt', stuntyMod };
  if (roll <= 9) return { roll, outcome: 'seriously_hurt', stuntyMod };
  if (roll <= 12) return { roll, outcome: 'serious_injury', stuntyMod };
  if (roll <= 14) return { roll, outcome: 'lasting_injury', stuntyMod };
  return { roll, outcome: 'dead', stuntyMod };
}

/**
 * Applies the coach's apothecary choice.
 *
 * @param state - Current game state (with pendingApothecary set)
 * @param useApothecary - Whether the coach chooses to use the apothecary
 * @param rng - RNG for re-rolling casualty
 * @returns New game state
 */
export function applyApothecaryChoice(
  state: GameState,
  useApothecary: boolean,
  rng: RNG
): GameState {
  const pending = state.pendingApothecary;
  if (!pending) return state;

  const newState = cloneGameState(state);
  newState.pendingApothecary = undefined;

  if (!useApothecary) {
    const declineLog = createLogEntry(
      'action',
      `Apothecaire décliné pour ${getPlayerName(newState, pending.playerId)}`,
      pending.playerId,
      pending.team
    );
    newState.gameLog = [...newState.gameLog, declineLog];

    // Lot O.A.1 — BB Season 2/3 : si le joueur a Regeneration et qu'on
    // refuse l'apothecaire, la regen est tentee en fallback. Si elle
    // reussit, le joueur quitte la zone blesses/KO.
    if (pending.fallbackToRegeneration) {
      const regenResult = tryRegeneration(
        newState,
        pending.playerId,
        rng,
        pending.injuryType,
      );
      if (regenResult) return regenResult;
    }

    return newState;
  }

  // Consume apothecary (decrement count, min 0)
  const teamKey = pending.team === 'A' ? 'teamA' : 'teamB';
  const current = newState.apothecaryAvailable[teamKey] ?? 0;
  newState.apothecaryAvailable = {
    ...newState.apothecaryAvailable,
    [teamKey]: Math.max(0, current - 1),
  };

  const playerName = getPlayerName(newState, pending.playerId);

  if (pending.injuryType === 'ko') {
    return applyApothecaryOnKO(newState, pending, playerName);
  }

  return applyApothecaryOnCasualty(newState, pending, playerName, rng);
}

/**
 * Apothecary on KO: move player from KO to Reserves
 */
function applyApothecaryOnKO(
  state: GameState,
  pending: PendingApothecary,
  playerName: string
): GameState {
  const newState = movePlayerToDugoutZone(state, pending.playerId, 'reserves', pending.team);

  // Update player state
  newState.players = newState.players.map(p =>
    p.id === pending.playerId ? { ...p, state: 'active', stunned: false } : p
  );

  const log = createLogEntry(
    'action',
    `Apothecaire utilise : ${playerName} recupere du KO et rejoint les reserves`,
    pending.playerId,
    pending.team
  );
  newState.gameLog = [...newState.gameLog, log];

  return newState;
}

/**
 * Apothecary on Casualty: re-roll D16, pick better result, move to Reserves
 */
function applyApothecaryOnCasualty(
  state: GameState,
  pending: PendingApothecary,
  playerName: string,
  rng: RNG
): GameState {
  // Re-roll casualty
  const player = state.players.find(p => p.id === pending.playerId);
  const newCasualty = rollCasualtyOutcome(rng, player);

  const stuntySuffix = newCasualty.stuntyMod > 0 ? ` (+${newCasualty.stuntyMod} Stunty)` : '';
  const rerollLog = createLogEntry(
    'dice',
    `Apothecaire - re-lancer casualty: ${newCasualty.roll} (${newCasualty.outcome})${stuntySuffix}`,
    pending.playerId,
    pending.team,
    { casualtyRoll: newCasualty.roll, outcome: newCasualty.outcome, stuntyMod: newCasualty.stuntyMod }
  );
  state.gameLog = [...state.gameLog, rerollLog];

  // Determine which result is better (lower severity)
  const originalSeverity = CASUALTY_SEVERITY[pending.originalCasualtyOutcome!];
  const newSeverity = CASUALTY_SEVERITY[newCasualty.outcome];
  const keepOriginal = originalSeverity <= newSeverity;
  const chosenOutcome = keepOriginal ? pending.originalCasualtyOutcome! : newCasualty.outcome;

  // Update casualty result
  state.casualtyResults = { ...state.casualtyResults, [pending.playerId]: chosenOutcome };

  // BUG fix audit round 6 (CRITICAL) : avant, l'apothecary reroll mettait
  // a jour `state.casualtyResults` et `state.lastingInjuryDetails`, mais
  // NE REVERTAIT JAMAIS le stat-reduction applique par `handleCasualty`
  // a `player.ma/av/ag/pa/st`. Si l'apothecary choisit un outcome moins
  // severe (e.g. lasting_injury → badly_hurt), ou un lasting injury
  // different (e.g. -1ma → -1av), le stat original etait reduit a vie.
  // Fix : revertir le stat de l'injury type courant (lu depuis
  // `state.lastingInjuryDetails` AVANT l'update), puis appliquer le
  // nouveau stat si lasting injury choisi.
  const currentLasting = state.lastingInjuryDetails[pending.playerId];
  // Revert l'ancien stat-reduction si lasting injury appliquee.
  if (currentLasting) {
    state.players = state.players.map(p =>
      p.id === pending.playerId
        ? revertLastingInjuryStat(p, currentLasting.injuryType)
        : p,
    );
  }

  // Handle lasting injury details
  if (keepOriginal) {
    // Keep original lasting injury (or clear if badly_hurt)
    if (pending.originalLastingInjury) {
      state.lastingInjuryDetails = {
        ...state.lastingInjuryDetails,
        [pending.playerId]: pending.originalLastingInjury,
      };
      // Re-apply stat reduction for the original type.
      state.players = state.players.map(p =>
        p.id === pending.playerId
          ? applyLastingInjuryStat(p, pending.originalLastingInjury!.injuryType)
          : p,
      );
    } else {
      // badly_hurt or seriously_hurt without lasting injury
      const { [pending.playerId]: _, ...rest } = state.lastingInjuryDetails;
      state.lastingInjuryDetails = rest;
    }
  } else {
    // Apply new casualty's lasting injury
    updateLastingInjuryForOutcome(state, pending.playerId, newCasualty.outcome, newCasualty.roll, rng, player?.pa ?? 0);
    // Re-apply stat reduction for the new lasting injury (if any).
    const newLasting = state.lastingInjuryDetails[pending.playerId];
    if (newLasting) {
      state.players = state.players.map(p =>
        p.id === pending.playerId
          ? applyLastingInjuryStat(p, newLasting.injuryType)
          : p,
      );
    }
  }

  // Move player from casualty to reserves
  const newState = movePlayerToDugoutZone(state, pending.playerId, 'reserves', pending.team);
  newState.players = newState.players.map(p =>
    p.id === pending.playerId ? { ...p, state: 'active', stunned: false } : p
  );

  const choiceLog = createLogEntry(
    'action',
    `Apothecaire utilise : ${playerName} est soigne (${chosenOutcome}) et rejoint les reserves`,
    pending.playerId,
    pending.team,
    { originalOutcome: pending.originalCasualtyOutcome, newOutcome: newCasualty.outcome, chosen: chosenOutcome }
  );
  newState.gameLog = [...newState.gameLog, choiceLog];

  return newState;
}

/**
 * Updates lasting injury details for a new casualty outcome
 */
function updateLastingInjuryForOutcome(
  state: GameState,
  playerId: string,
  outcome: CasualtyOutcome,
  _roll: number,
  rng: RNG,
  playerPa: number
): void {
  const { [playerId]: _, ...rest } = state.lastingInjuryDetails;
  state.lastingInjuryDetails = rest;

  if (outcome === 'seriously_hurt') {
    state.lastingInjuryDetails[playerId] = {
      outcome: 'seriously_hurt',
      injuryType: 'niggling',
      missNextMatch: true,
    };
  } else if (outcome === 'serious_injury') {
    state.lastingInjuryDetails[playerId] = {
      outcome: 'serious_injury',
      injuryType: 'niggling',
      missNextMatch: true,
    };
  } else if (outcome === 'lasting_injury') {
    const injuryType = rollLastingInjuryType(rng, playerPa);
    state.lastingInjuryDetails[playerId] = {
      outcome: 'lasting_injury',
      injuryType,
      missNextMatch: true,
    };
  }
  // badly_hurt and dead: no lasting injury details needed
}

function getPlayerName(state: GameState, playerId: string): string {
  return state.players.find(p => p.id === playerId)?.name ?? playerId;
}
