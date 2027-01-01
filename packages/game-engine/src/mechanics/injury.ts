/**
 * Système de blessures pour Blood Bowl
 * Gère les jets d'armure, de blessure et les zones de dugout
 */

import { GameState, Player, RNG, CasualtyOutcome, LastingInjuryType, LastingInjuryDetail, PendingApothecary } from '../core/types';
import { cloneGameState } from '../core/clone-state';
import { performArmorRoll, rollDie } from '../utils/dice';
import { createLogEntry } from '../utils/logging';
import { movePlayerToDugoutZone } from './dugout';
import { isApothecaryAvailable } from './apothecary';
import { hasRegeneration, tryRegeneration } from './regeneration';
import { hasSkill } from '../skills/skill-effects';
import { resolveBlockInjury, type BlockInjuryChoices } from './block-injury';

/**
 * Armored Skull (BB3 Season 2/3): apply a -1 modifier to any Injury roll
 * made against a player with this skill. Used by Dwarf Deathroller and
 * similarly armored star players.
 */
export function armoredSkullModifier(player: Player): number {
  return hasSkill(player, 'armored-skull') ? -1 : 0;
}

/**
 * Effectue un jet de blessure contre un joueur
 * @param state - État du jeu
 * @param player - Joueur blessé
 * @param rng - Générateur de nombres aléatoires
 * @param bonus - Bonus de jet (Mighty Blow, etc.)
 * @param causedById - ID du joueur causant la blessure
 * @param preRolledDice - Dés pre-rollés (utilisé par foul pour check doubles)
 * @returns Nouvel état du jeu après le jet de blessure
 */
export function performInjuryRoll(
  state: GameState,
  player: Player,
  rng: RNG,
  bonus: number = 0,
  causedById?: string,
  preRolledDice?: [number, number],
  blockInjuryChoices?: BlockInjuryChoices,
): GameState {
  const newState = cloneGameState(state);

  // Jet de 2D6 pour la blessure (+ bonus de Mighty Blow éventuel, - Armored Skull si applicable)
  // BUG fix : foul send-off check requires access to the raw injury dice
  // (doubles sur ARMOR or INJURY → expulsion BB2020). Pre-rolled dice
  // peuvent etre fournies par `executeFoul` pour conserver les valeurs.
  const die1 = preRolledDice ? preRolledDice[0] : rollDie(rng, 6, 'injury', player.id);
  const die2 = preRolledDice ? preRolledDice[1] : rollDie(rng, 6, 'injury', player.id);
  const armoredSkullMod = armoredSkullModifier(player);
  const injuryRoll = die1 + die2 + bonus + armoredSkullMod;

  // Log du jet de blessure
  const injuryLog = createLogEntry(
    'dice',
    `Jet de blessure: ${injuryRoll}`,
    player.id,
    player.team,
    { injuryRoll, die1, die2 }
  );
  newState.gameLog = [...newState.gameLog, injuryLog];

  if (blockInjuryChoices) {
    return resolveBlockInjury(newState, player, injuryRoll, rng, blockInjuryChoices, false, causedById);
  }

  // Déterminer le résultat selon la table de blessure
  if (injuryRoll <= 7) {
    // 2-7: Stunned - reste sur le terrain
    return handleStunned(newState, player);
  } else if (injuryRoll <= 9) {
    // 8-9: KO - va en zone KO
    return handleKnockedOut(newState, player, rng);
  } else {
    // 10+: Casualty - va en zone blessés
    return handleCasualty(newState, player, rng, causedById);
  }
}

/**
 * Gère un joueur sonné (2-7)
 * NOTE: `state` is intentionally mutated here. All callers (performInjuryRoll,
 * handleInjuryByCrowd) pass an already-cloned state (via structuredClone), so
 * direct mutation is safe and avoids an unnecessary extra clone.
 */
function handleStunned(state: GameState, player: Player): GameState {
  // Le joueur reste sur le terrain mais devient sonné
  state.players = state.players.map(p =>
    p.id === player.id ? { ...p, stunned: true, state: 'stunned', stunnedThisTurn: p.team === state.currentPlayer } : p
  );

  const stunnedLog = createLogEntry('action', `${player.name} est sonné`, player.id, player.team);
  state.gameLog = [...state.gameLog, stunnedLog];

  return state;
}

/**
 * Gère un joueur KO (8-9)
 */
function handleKnockedOut(state: GameState, player: Player, rng: RNG): GameState {
  // Le joueur va en zone KO
  const newState = movePlayerToDugoutZone(state, player.id, 'knockedOut', player.team);

  const koLog = createLogEntry(
    'action',
    `${player.name} est KO et retiré du terrain`,
    player.id,
    player.team
  );
  newState.gameLog = [...newState.gameLog, koLog];

  // Lot O.A.1 — BB Season 2/3 : apothecaire propose en premier, regen
  // en fallback. Si le coach refuse l'apothecaire, la regen est tentee
  // dans `applyApothecaryChoice` (flag `fallbackToRegeneration`).
  const hasRegen = hasRegeneration(newState, player.id);
  if (isApothecaryAvailable(newState, player.id)) {
    newState.pendingApothecary = {
      playerId: player.id,
      team: player.team,
      injuryType: 'ko',
      fallbackToRegeneration: hasRegen,
    };
    return newState;
  }

  // Pas d'apothecaire dispo → tentative de regeneration directe.
  if (hasRegen) {
    const regenResult = tryRegeneration(newState, player.id, rng, 'ko');
    if (regenResult) return regenResult;
  }

  return newState;
}

/**
 * BB2020/BB3 lasting injury table (D6 roll for characteristic reduction).
 * 1: -1 MA, 2: -1 AV, 3: -1 PA (or -1 AG if no PA), 4-5: -1 AG, 6: -1 ST
 */
export function rollLastingInjuryType(rng: RNG, playerPa: number, actor?: string): LastingInjuryType {
  const roll = rollDie(rng, 6, 'lasting-injury', actor);
  switch (roll) {
    case 1: return '-1ma';
    case 2: return '-1av';
    case 3: return playerPa === 0 ? '-1ag' : '-1pa';
    case 4:
    case 5: return '-1ag';
    case 6: return '-1st';
    default: return '-1ag'; // safety fallback
  }
}

const LASTING_INJURY_LABELS: Record<LastingInjuryType, string> = {
  'niggling': 'Blessure gênante (Niggling Injury)',
  '-1ma': '-1 Mouvement (MA)',
  '-1av': '-1 Armure (AV)',
  '-1pa': '-1 Passe (PA)',
  '-1ag': '-1 Agilité (AG)',
  '-1st': '-1 Force (ST)',
};

/**
 * BUG fix audit round 6 (CRITICAL) — helper deterministe pour appliquer
 * ou REVERTIR un stat-reduction de lasting injury. Avant, `handleCasualty`
 * appliquait `-1` immediatement sur `player.ma/av/pa/ag/st`, mais
 * l'apothecary reroll ou la regen reussie ne revertaient JAMAIS le
 * stat → player permanently de-statte.
 *
 *  - `applyLastingInjuryStat(player, type)` : applique -1 (clamp).
 *  - `revertLastingInjuryStat(player, type)` : applique +1.
 *  - `niggling` : pas de stat reduction, no-op.
 */
export function applyLastingInjuryStat(
  player: Player,
  type: LastingInjuryType,
): Player {
  switch (type) {
    case '-1ma': return { ...player, ma: Math.max(1, player.ma - 1) };
    case '-1av': return { ...player, av: Math.max(1, player.av - 1) };
    case '-1ag': return { ...player, ag: Math.max(1, player.ag - 1) };
    case '-1pa': return { ...player, pa: Math.max(0, player.pa - 1) };
    case '-1st': return { ...player, st: Math.max(1, player.st - 1) };
    case 'niggling': return player;
    default: return player;
  }
}

export function revertLastingInjuryStat(
  player: Player,
  type: LastingInjuryType,
): Player {
  switch (type) {
    case '-1ma': return { ...player, ma: player.ma + 1 };
    case '-1av': return { ...player, av: player.av + 1 };
    case '-1ag': return { ...player, ag: player.ag + 1 };
    case '-1pa': return { ...player, pa: player.pa + 1 };
    case '-1st': return { ...player, st: player.st + 1 };
    case 'niggling': return player;
    default: return player;
  }
}

/**
 * Gère un joueur blessé (10+)
 */
function handleCasualty(state: GameState, player: Player, rng: RNG, causedById?: string): GameState {
  // Tracker la casualty dans les stats (SPP pour l'attaquant)
  if (causedById) {
    if (!state.matchStats[causedById]) {
      state.matchStats[causedById] = { touchdowns: 0, casualties: 0, completions: 0, interceptions: 0, mvp: false };
    }
    state.matchStats[causedById].casualties += 1;
  }

  // Le joueur va en zone blessés
  const newState = movePlayerToDugoutZone(state, player.id, 'casualty', player.team);

  // Jet de casualty (D16).
  //
  // BB2020 rule : « Stunty players suffer +1 modifier to any Casualty roll
  // made against them. » Avant ce fix, le modifier Stunty était omis —
  // les joueurs Stunty (Halfling, Goblin, Skink, Snotling) avaient le
  // même taux de blessures graves que les joueurs normaux malgré leur
  // fragilité réglementaire.
  const stuntyMod = hasSkill(player, 'stunty') ? 1 : 0;
  const rawCasualtyRoll = rollDie(rng, 16, 'casualty', player.id);
  const casualtyRoll = Math.min(16, rawCasualtyRoll + stuntyMod);

  const casualtyLog = createLogEntry(
    'dice',
    `Jet de casualty: ${casualtyRoll}${stuntyMod > 0 ? ` (D16=${rawCasualtyRoll} +1 Stunty)` : ''}`,
    player.id,
    player.team,
    { casualtyRoll, rawCasualtyRoll, stuntyMod }
  );
  newState.gameLog = [...newState.gameLog, casualtyLog];

  // Initialize lastingInjuryDetails if not present
  if (!newState.lastingInjuryDetails) {
    newState.lastingInjuryDetails = {};
  }

  // Déterminer le type de blessure
  let outcome: CasualtyOutcome;
  if (casualtyRoll <= 6) {
    outcome = 'badly_hurt';
    const badlyHurtLog = createLogEntry(
      'action',
      `${player.name} est gravement blessé - manque le reste du match`,
      player.id,
      player.team
    );
    newState.gameLog = [...newState.gameLog, badlyHurtLog];
  } else if (casualtyRoll <= 9) {
    outcome = 'seriously_hurt';
    const seriouslyHurtLog = createLogEntry(
      'action',
      `${player.name} est sérieusement blessé - manquera le prochain match`,
      player.id,
      player.team
    );
    newState.gameLog = [...newState.gameLog, seriouslyHurtLog];
    // Seriously hurt: miss next match, no permanent stat change
    newState.lastingInjuryDetails[player.id] = {
      outcome: 'seriously_hurt',
      injuryType: 'niggling', // placeholder, only missNextMatch matters here
      missNextMatch: true,
    };
  } else if (casualtyRoll <= 12) {
    outcome = 'serious_injury';
    // Serious injury: Niggling Injury + miss next match
    newState.lastingInjuryDetails[player.id] = {
      outcome: 'serious_injury',
      injuryType: 'niggling',
      missNextMatch: true,
    };
    const seriousInjuryLog = createLogEntry(
      'action',
      `${player.name} a une blessure sérieuse - ${LASTING_INJURY_LABELS['niggling']} + manquera le prochain match`,
      player.id,
      player.team,
      { injuryType: 'niggling' }
    );
    newState.gameLog = [...newState.gameLog, seriousInjuryLog];
  } else if (casualtyRoll <= 14) {
    outcome = 'lasting_injury';
    // Lasting injury: roll D6 for specific stat reduction
    const injuryType = rollLastingInjuryType(rng, player.pa, player.id);
    newState.lastingInjuryDetails[player.id] = {
      outcome: 'lasting_injury',
      injuryType,
      missNextMatch: true,
    };
    // BB3 S3 : la lasting injury reduit immediatement la stat du joueur
    // sur le terrain. Le type est stocke dans `lastingInjuryDetails` ET
    // applique directement via `applyLastingInjuryStat` (clamp min 1).
    // Audit round 6 : factorise via helper `applyLastingInjuryStat` (partage
    // avec apothecary revert path qui doit savoir REVERT cette stat
    // sur reroll less-severe outcome / regen success).
    newState.players = newState.players.map(p =>
      p.id === player.id ? applyLastingInjuryStat(p, injuryType) : p,
    );
    const lastingInjuryLog = createLogEntry(
      'action',
      `${player.name} a une blessure permanente - ${LASTING_INJURY_LABELS[injuryType]} + manquera le prochain match`,
      player.id,
      player.team,
      { injuryType, statReduced: true }
    );
    newState.gameLog = [...newState.gameLog, lastingInjuryLog];
  } else {
    outcome = 'dead';
    const deadLog = createLogEntry('action', `${player.name} est MORT !`, player.id, player.team);
    newState.gameLog = [...newState.gameLog, deadLog];
  }

  // Enregistrer le résultat de la blessure dans l'état du jeu
  newState.casualtyResults = { ...newState.casualtyResults, [player.id]: outcome };

  // Lot O.A.1 — BB Season 2/3 : apothecaire propose en premier, regen
  // en fallback. Si refus apothecaire ET joueur a Regeneration, regen
  // est tentee dans `applyApothecaryChoice`.
  const hasRegen = hasRegeneration(newState, player.id);
  if (isApothecaryAvailable(newState, player.id)) {
    const pendingApothecary: PendingApothecary = {
      playerId: player.id,
      team: player.team,
      injuryType: 'casualty',
      originalCasualtyOutcome: outcome,
      originalCasualtyRoll: casualtyRoll,
      causedById,
      fallbackToRegeneration: hasRegen,
    };
    // Store lasting injury if applicable
    if (newState.lastingInjuryDetails[player.id]) {
      pendingApothecary.originalLastingInjury = { ...newState.lastingInjuryDetails[player.id] };
    }
    newState.pendingApothecary = pendingApothecary;
    return newState;
  }

  // Pas d'apothecaire dispo → tentative de regeneration directe.
  if (hasRegen) {
    const regenResult = tryRegeneration(newState, player.id, rng, 'casualty');
    if (regenResult) return regenResult;
  }

  return newState;
}

/**
 * Gère l'exclusion d'un joueur (Sent off)
 */
export function handleSentOff(state: GameState, player: Player): GameState {
  const newState = movePlayerToDugoutZone(state, player.id, 'sentOff', player.team);

  const sentOffLog = createLogEntry(
    'action',
    `${player.name} est exclu par l'arbitre`,
    player.id,
    player.team
  );
  newState.gameLog = [...newState.gameLog, sentOffLog];

  return newState;
}

/**
 * Gère une blessure par la foule (surf).
 * Pas de jet d'armure. Le résultat minimum est KO (Stunned est promu en KO).
 */
export function handleInjuryByCrowd(
  state: GameState, player: Player, rng: RNG, blockInjuryChoices?: BlockInjuryChoices,
): GameState {
  const newState = cloneGameState(state);

  // Jet de 2D6 pour la blessure (pas de bonus, - Armored Skull si applicable)
  const armoredSkullMod = armoredSkullModifier(player);
  const injuryRoll = rollDie(rng, 6, 'crowd-injury', player.id) + rollDie(rng, 6, 'crowd-injury', player.id) + armoredSkullMod;

  const injuryLog = createLogEntry(
    'dice',
    `Jet de blessure (foule): ${injuryRoll}`,
    player.id,
    player.team,
    { injuryRoll }
  );
  newState.gameLog = [...newState.gameLog, injuryLog];

  if (blockInjuryChoices) {
    return resolveBlockInjury(newState, player, injuryRoll, rng, blockInjuryChoices, true);
  }

  // En Blood Bowl, une blessure par la foule est au minimum un KO.
  // Stunned (2-7) est promu en KO.
  if (injuryRoll <= 9) {
    // 2-9: KO (inclut le résultat Stunned promu)
    const koState = movePlayerToDugoutZone(newState, player.id, 'knockedOut', player.team);
    const koLog = createLogEntry(
      'action',
      `${player.name} est KO par la foule et retiré du terrain`,
      player.id,
      player.team
    );
    koState.gameLog = [...koState.gameLog, koLog];
    return koState;
  } else {
    // 10+: Casualty
    return handleCasualty(newState, player, rng);
  }
}
