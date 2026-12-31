/**
 * Mécanique de passe et remise (handoff) pour Blood Bowl
 * Gère les jets de passe, distances, interceptions et réceptions
 */

import { GameState, Player, Position, TeamId, RNG, DiceResult } from '../core/types';
import { cloneGameState } from '../core/clone-state';
import { isSeason2Rules, type GameRuleset } from '../core/ruleset';
import { rollDie } from '../utils/dice';
import { samePos, isAdjacent, getAdjacentOpponents } from './movement';
import { createLogEntry } from '../utils/logging';
import { bounceBall, checkTouchdowns, isInOpponentEndzone, awardTouchdown } from './ball';
import { canAttemptActionPro, tryActionPro } from '../skills/action-pro';
import { hasSkill } from '../skills/skill-effects';
import { collectModifiers } from '../skills/skill-registry';
import { getDisturbingPresenceModifier } from './disturbing-presence';

/**
 * Distances de passe selon BB2020
 */
export type PassRange = 'quick' | 'short' | 'long' | 'bomb';

/**
 * Calcule la distance entre deux positions (distance de Chebyshev)
 */
export function getDistance(from: Position, to: Position): number {
  return Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y));
}

/**
 * Détermine la catégorie de distance de passe
 */
export function getPassRange(from: Position, to: Position): PassRange | null {
  const dist = getDistance(from, to);
  if (dist <= 3) return 'quick';
  if (dist <= 6) return 'short';
  if (dist <= 10) return 'long';
  if (dist <= 13) return 'bomb';
  return null; // Hors de portée
}

/**
 * Détermine si un joueur peut tenter une passe sur une distance donnée.
 * Les joueurs Stunty ne peuvent pas tenter de passes Long ni Long Bomb :
 * l'action est restreinte aux portées Quick et Short.
 * Les joueurs avec Hail Mary Pass peuvent viser n'importe quelle case du
 * terrain (la règle de portée est ignorée, même au-delà de Long Bomb).
 */
export function canAttemptPassForRange(passer: Player, range: PassRange | null): boolean {
  if (!range) {
    return hasSkill(passer, 'hail-mary-pass') || hasSkill(passer, 'hail_mary_pass');
  }
  if (hasSkill(passer, 'stunty') && (range === 'long' || range === 'bomb')) {
    return false;
  }
  return true;
}

/**
 * Modificateur de distance pour le jet de passe
 */
export function getPassRangeModifier(range: PassRange): number {
  switch (range) {
    case 'quick': return 1;
    case 'short': return 0;
    case 'long': return -1;
    case 'bomb': return -2;
  }
}

/**
 * Calcule les modificateurs de passe
 */
export function calculatePassModifiers(
  state: GameState,
  passer: Player,
  targetPos: Position
): number {
  let modifiers = 0;

  // Modificateur de distance
  const range = getPassRange(passer.pos, targetPos);
  if (range) {
    modifiers += getPassRangeModifier(range);
  }

  // Accurate / Strong Arm / Cannoneer : modificateurs range-dependants
  // collectes depuis le skill-registry (B0.1). Le filtre par range est
  // dans le canApply de chaque skill, additionne ici via passModifier.
  if (range) {
    const passMods = collectModifiers(passer, 'on-pass', { state, passRange: range });
    modifiers += passMods.passModifier ?? 0;
  }

  // Malus pour chaque adversaire en zone de tacle du passeur.
  // Nerves of Steel (O.1 batch 3) annule ce malus.
  const opponentsNearPasser = getAdjacentOpponents(state, passer.pos, passer.team);
  const hasNervesOfSteel =
    passer.skills.includes('nerves-of-steel') ||
    passer.skills.includes('nerves_of_steel');
  if (!hasNervesOfSteel) {
    modifiers -= opponentsNearPasser.length;
  }

  // Disturbing Presence : -1 par adversaire avec le skill a <= 3 cases
  modifiers += getDisturbingPresenceModifier(state, passer.pos, passer.team);

  return modifiers;
}

/**
 * Effectue un jet de passe
 */
function passThreshold(passer: Player, modifiers: number) {
  return passer.pa <= 0 ? 6 : Math.max(2, Math.min(6, passer.pa - modifiers));
}

export function performPassRoll(passer: Player, rng: RNG, modifiers: number): DiceResult {
  const diceRoll = rollDie(rng, 6, 'pass', passer.id);
  const targetNumber = passThreshold(passer, modifiers);
  const success = diceRoll >= targetNumber;

  return {
    type: 'pass',
    playerId: passer.id,
    diceRoll,
    targetNumber,
    success,
    modifiers,
  };
}

/**
 * Calcule les modificateurs de réception
 */
export function calculateCatchModifiers(
  state: GameState,
  catcher: Player
): number {
  let modifiers = 0;

  // Malus pour chaque adversaire en zone de tacle du receveur.
  // Nerves of Steel (O.1 batch 3) annule ce malus.
  const opponentsNearCatcher = getAdjacentOpponents(state, catcher.pos, catcher.team);
  const hasNervesOfSteel =
    catcher.skills.includes('nerves-of-steel') ||
    catcher.skills.includes('nerves_of_steel');
  if (!hasNervesOfSteel) {
    modifiers -= opponentsNearCatcher.length;
  }

  // Extra Arms / Diving Catch : modificateurs de reception collectes via
  // skill-registry (B0.1). Note : l'effet "peut receptionner sur une case
  // adjacente" de Diving Catch n'est pas encore implemente (deviation/scatter
  // vers une case voisine suite a une passe ratee).
  const catchMods = collectModifiers(catcher, 'on-catch', { state });
  modifiers += catchMods.catchModifier ?? 0;

  // Disturbing Presence : -1 par adversaire avec le skill a <= 3 cases
  modifiers += getDisturbingPresenceModifier(state, catcher.pos, catcher.team);

  return modifiers;
}

/**
 * Effectue un jet de réception
 */
/**
 * Effectue un jet de reception avec la possibilite d'utiliser le skill `catch`
 * pour relancer une fois en cas d'echec (sans consommer la relance d'equipe).
 * BB2020 : "If this player fails to catch a Pass, Pick Up, Intercept or Bounce,
 * they may re-roll the dice." — implemente ici uniquement sur Catch.
 */
function catchRetry(catcher: Player, ruleset?: GameRuleset) {
  // Catch (relance standard). Grande Gueule offre la meme relance au texte
  // 2020 seulement : en Saison 3 elle donne le Croquement a la place.
  const hasCatch = catcher.skills.some(s => s.toLowerCase() === 'catch');
  const hasMouthReroll =
    isSeason2Rules(ruleset) &&
    (catcher.skills.includes('monstrous-mouth') ||
      catcher.skills.includes('monstrous_mouth'));
  return hasCatch || hasMouthReroll;
}

export function performCatchRollWithSkill(
  catcher: Player,
  rng: RNG,
  modifiers: number,
  ruleset?: GameRuleset,
): { result: DiceResult; rerolled: boolean } {
  const first = performCatchRoll(catcher, rng, modifiers);
  if (first.success) {
    return { result: first, rerolled: false };
  }
  if (!catchRetry(catcher, ruleset)) {
    return { result: first, rerolled: false };
  }
  const second = performCatchRoll(catcher, rng, modifiers);
  return { result: second, rerolled: true };
}

/**
 * Effectue un jet de passe avec la possibilite d'utiliser le skill `pass`
 * pour relancer une fois en cas d'echec.
 */
export function performPassRollWithSkill(
  passer: Player,
  rng: RNG,
  modifiers: number,
): { result: DiceResult; rerolled: boolean } {
  const first = performPassRoll(passer, rng, modifiers);
  if (first.success) {
    return { result: first, rerolled: false };
  }
  // Audit round 11 (HIGH/regle BB) : avant, le skill `Pass` relancait
  // n'importe quel echec, y compris un naturel 1 (Fumble). Or BB2020 :
  // un Fumble (D6 = 1 sur le jet de passe) n'est PAS un echec
  // ordinaire — c'est un Turnover immediat et le ballon est lache,
  // qui ne peut PAS etre relance par le skill `Pass` (ni par un team
  // reroll). Seuls les echecs sans Fumble peuvent etre relances.
  // Fix : court-circuit sur diceRoll === 1.
  if (first.diceRoll === 1) {
    return { result: first, rerolled: false };
  }
  const hasPass = passer.skills.some(s => s.toLowerCase() === 'pass');
  if (!hasPass) {
    return { result: first, rerolled: false };
  }
  const second = performPassRoll(passer, rng, modifiers);
  return { result: second, rerolled: true };
}

function catchThreshold(catcher: Player, modifiers: number) {
  return Math.max(2, Math.min(6, catcher.ag - modifiers));
}

export function performCatchRoll(catcher: Player, rng: RNG, modifiers: number): DiceResult {
  const diceRoll = rollDie(rng, 6, 'catch', catcher.id);
  const targetNumber = catchThreshold(catcher, modifiers);
  const success = diceRoll >= targetNumber;

  return {
    type: 'catch',
    playerId: catcher.id,
    diceRoll,
    targetNumber,
    success,
    modifiers,
  };
}

/**
 * Trouve les joueurs adverses pouvant tenter une interception
 * Un joueur peut intercepter s'il est sur la trajectoire du ballon (cases traversées)
 */
export function findInterceptors(
  state: GameState,
  from: Position,
  to: Position,
  passingTeam: TeamId
): Player[] {
  const interceptors: Player[] = [];

  // Les adversaires adjacents aux cases traversées par le ballon (Bresenham simplifié)
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));

  if (steps === 0) return [];

  const visited = new Set<string>();
  visited.add(`${from.x},${from.y}`);
  visited.add(`${to.x},${to.y}`);

  for (let i = 1; i < steps; i++) {
    const x = Math.round(from.x + (dx * i) / steps);
    const y = Math.round(from.y + (dy * i) / steps);
    visited.add(`${x},${y}`);
  }

  // Chercher les adversaires debout sur les cases traversées (pas from/to)
  for (const player of state.players) {
    if (player.team === passingTeam) continue;
    if (player.stunned || player.state === 'knocked_out' || player.state === 'casualty') continue;
    if (samePos(player.pos, from) || samePos(player.pos, to)) continue;

    const key = `${player.pos.x},${player.pos.y}`;
    if (visited.has(key)) {
      interceptors.push(player);
    }
  }

  return interceptors;
}

/**
 * Effectue un jet d'interception (AG du joueur, -2 de base).
 * Applique egalement le malus Disturbing Presence (-1 par adversaire avec
 * le skill a <= 3 cases de l'intercepteur) et, au texte 2025, le -1 de Minus.
 */
function interceptionCheck(interceptor: Player, state?: GameState) {
  const dpModifier = state
    ? getDisturbingPresenceModifier(state, interceptor.pos, interceptor.team)
    : 0;
  const stuntyModifier =
    hasSkill(interceptor, 'stunty') && !isSeason2Rules(state?.ruleset) ? -1 : 0;
  // Total modifier = -2 (interception de base) + DP (negatif ou nul) + Minus
  const totalModifier = -2 + dpModifier + stuntyModifier;
  // targetNumber base = interceptor.ag - totalModifier (un modificateur negatif augmente le target)
  const targetNumber = Math.max(2, Math.min(6, interceptor.ag - totalModifier));
  return { targetNumber, totalModifier };
}

export function performInterceptionRoll(
  interceptor: Player,
  rng: RNG,
  state?: GameState,
): DiceResult {
  const diceRoll = rollDie(rng, 6, 'interception', interceptor.id);
  const { targetNumber, totalModifier } = interceptionCheck(interceptor, state);
  const success = diceRoll >= targetNumber;

  return {
    type: 'catch',
    playerId: interceptor.id,
    diceRoll,
    targetNumber,
    success,
    modifiers: totalModifier,
  };
}

/**
 * Exécute une passe complète
 */
export function executePass(
  state: GameState,
  passer: Player,
  target: Player,
  rng: RNG,
  { causesTurnover = true }: { causesTurnover?: boolean } = {},
): GameState {
  let newState = cloneGameState(state);
  const lossLogType = causesTurnover ? 'turnover' : 'action';

  // Retirer le ballon du passeur
  newState.players = newState.players.map(p =>
    p.id === passer.id ? { ...p, hasBall: false } : p
  );
  newState.ball = undefined;

  // Cloud Burster (O.1 batch 3g) : sur une passe Long ou Bomb, le passeur peut
  // forcer le coach adverse a relancer une interception reussie (une fois par
  // interceptor, sans cumul avec un autre reroll).
  const passRange = getPassRange(passer.pos, target.pos);
  const passerHasCloudBurster =
    hasSkill(passer, 'cloud-burster') || hasSkill(passer, 'cloud_burster');
  const cloudBursterApplies =
    passerHasCloudBurster && (passRange === 'long' || passRange === 'bomb');

  // Vérifier les interceptions
  const interceptors = findInterceptors(newState, passer.pos, target.pos, passer.team);
  for (const interceptor of interceptors) {
    let interceptResult = performInterceptionRoll(interceptor, rng, newState);

    const interceptLog = createLogEntry(
      'dice',
      `Tentative d'interception de ${interceptor.name}: ${interceptResult.diceRoll}/${interceptResult.targetNumber} ${interceptResult.success ? '✓' : '✗'}`,
      interceptor.id,
      interceptor.team,
      { diceRoll: interceptResult.diceRoll, targetNumber: interceptResult.targetNumber }
    );
    newState.gameLog = [...newState.gameLog, interceptLog];

    if (interceptResult.success && cloudBursterApplies) {
      const cbLog = createLogEntry(
        'info',
        `Cloud Burster : ${passer.name} force la relance de l'interception de ${interceptor.name}.`,
        passer.id,
        passer.team,
        { skill: 'cloud-burster' },
      );
      newState.gameLog = [...newState.gameLog, cbLog];
      interceptResult = performInterceptionRoll(interceptor, rng, newState);
      const rerollLog = createLogEntry(
        'dice',
        `Relance d'interception de ${interceptor.name}: ${interceptResult.diceRoll}/${interceptResult.targetNumber} ${interceptResult.success ? '✓' : '✗'}`,
        interceptor.id,
        interceptor.team,
        { diceRoll: interceptResult.diceRoll, targetNumber: interceptResult.targetNumber },
      );
      newState.gameLog = [...newState.gameLog, rerollLog];
    }

    if (interceptResult.success) {
      // Interception réussie !
      newState.players = newState.players.map(p =>
        p.id === interceptor.id ? { ...p, hasBall: true } : p
      );

      // Tracker la stat d'interception
      if (!newState.matchStats[interceptor.id]) {
        newState.matchStats[interceptor.id] = { touchdowns: 0, casualties: 0, completions: 0, interceptions: 0, mvp: false };
      }
      newState.matchStats[interceptor.id].interceptions += 1;

      const interceptSuccessLog = createLogEntry(
        lossLogType,
        `Interception par ${interceptor.name} !${causesTurnover ? ' Turnover !' : ''}`,
        interceptor.id,
        interceptor.team
      );
      newState.gameLog = [...newState.gameLog, interceptSuccessLog];
      if (causesTurnover) newState.isTurnover = true;

      return checkTouchdowns(newState);
    }
  }

  // Jet de passe (avec relance `pass` skill si echec et skill present)
  const passModifiers = calculatePassModifiers(newState, passer, target.pos);
  let passRollOutcome: { result: DiceResult; rerolled: boolean };
  if (causesTurnover && rng.chooseActionReroll && newState.ruleset !== 'season_2' &&
      passer.team === newState.currentPlayer && hasSkill(passer, 'pro')) {
    const first = performPassRoll(passer, rng, passModifiers);
    passRollOutcome = { result: first, rerolled: false };
    if (!first.success) {
      // The pass has not been resolved yet. Show possession while the coach
      // chooses, even though the executor has staged removal of the ball.
      const displayState = { ...newState, players: newState.players.map(p =>
        p.id === passer.id ? { ...p, hasBall: true } : p), ball: state.ball };
      const native = first.diceRoll !== 1 && hasSkill(passer, 'pass') &&
        rng.chooseActionReroll(displayState, { skill: 'pass', playerId: passer.id,
          purpose: 'pass', diceRoll: first.diceRoll, targetNumber: first.targetNumber });
      if (native) {
        passRollOutcome = { result: performPassRoll(passer, rng, passModifiers), rerolled: true };
      } else if (canAttemptActionPro(newState, passer, rng)) {
        const pro = tryActionPro(newState, passer, rng, 'pass', first, first.diceRoll, first.targetNumber,
          () => performPassRoll(passer, rng, passModifiers), displayState);
        newState = pro.state;
        passRollOutcome = { result: pro.result, rerolled: false };
      }
    }
  } else {
    passRollOutcome = performPassRollWithSkill(passer, rng, passModifiers);
  }
  const passResult = passRollOutcome.result;
  if (passRollOutcome.rerolled) {
    const rerollLog = createLogEntry(
      'info',
      `${passer.name} utilise Pass pour relancer son jet de passe`,
      passer.id,
      passer.team,
      { skill: 'pass' },
    );
    newState.gameLog = [...newState.gameLog, rerollLog];
  }

  newState.lastDiceResult = passResult;

  const passLog = createLogEntry(
    'dice',
    `Jet de passe de ${passer.name}: ${passResult.diceRoll}/${passResult.targetNumber} ${passResult.success ? '✓' : '✗'}`,
    passer.id,
    passer.team,
    { diceRoll: passResult.diceRoll, targetNumber: passResult.targetNumber, modifiers: passModifiers }
  );
  newState.gameLog = [...newState.gameLog, passLog];

  if (!passResult.success) {
    // Safe Pass : sur echec, le passeur garde le ballon. Pas de turnover,
    // pas de rebond, l'activation se termine (geree par handlePass via
    // setPlayerAction + checkPlayerTurnEnd).
    if (hasSkill(passer, 'safe-pass') || hasSkill(passer, 'safe_pass')) {
      newState.players = newState.players.map(p =>
        p.id === passer.id ? { ...p, hasBall: true } : p
      );
      newState.ball = undefined;
      const safePassLog = createLogEntry(
        'info',
        `Passe Assuree : ${passer.name} garde possession du ballon.`,
        passer.id,
        passer.team,
        { skill: 'safe-pass' }
      );
      newState.gameLog = [...newState.gameLog, safePassLog];
      return newState;
    }

    // BB2020 rule : un fumble (jet naturel de 1) lâche le ballon aux pieds
    // du passeur ; une passe inaccurée (autre échec) part de la case cible
    // et rebondit. Avant ce fix, tout échec faisait rebondir depuis la
    // cible — perte de la distinction fumble/inaccurate, qui donnait un
    // énorme avantage indu sur les long-bomb fumbles (le ballon partait
    // au bout du terrain au lieu de rester aux pieds du passeur).
    const isFumble = passResult.diceRoll === 1;
    const failLog = createLogEntry(
      lossLogType,
      isFumble
        ? `Passe ratée (fumble) — ballon aux pieds de ${passer.name}.${causesTurnover ? ' Turnover !' : ''}`
        : `Passe ratée (inaccurate)${causesTurnover ? ' — Turnover !' : ''}`,
      passer.id,
      passer.team,
      { fumble: isFumble },
    );
    newState.gameLog = [...newState.gameLog, failLog];
    if (causesTurnover) newState.isTurnover = true;
    // Le passeur perd la balle dans les deux cas.
    newState.players = newState.players.map(p =>
      p.id === passer.id ? { ...p, hasBall: false } : p
    );
    newState.ball = isFumble ? { ...passer.pos } : { ...target.pos };
    return bounceBall(newState, rng);
  }

  // Hail Mary Pass : la passe n'est jamais precise. Meme sur un jet reussi,
  // le ballon ne va pas directement dans les mains du receveur. Il devie depuis
  // la case cible, sans turnover (le receveur ou un autre joueur peut tenter
  // de le rattraper via le rebond).
  if (hasSkill(passer, 'hail-mary-pass') || hasSkill(passer, 'hail_mary_pass')) {
    const hmpLog = createLogEntry(
      'info',
      `Passe Desesperee : la passe n'est jamais precise, le ballon devie depuis la cible.`,
      passer.id,
      passer.team,
      { skill: 'hail-mary-pass' }
    );
    newState.gameLog = [...newState.gameLog, hmpLog];
    newState.ball = { ...target.pos };
    return bounceBall(newState, rng);
  }

  // No Hands: receiver cannot catch the ball (no roll)
  if (hasSkill(target, 'no-hands')) {
    const noHandsLog = createLogEntry(
      'info',
      `Sans Ballon: ${target.name} ne peut pas réceptionner le ballon !`,
      target.id,
      target.team,
      { skill: 'no-hands' }
    );
    const failLog = createLogEntry(
      lossLogType,
      `Réception impossible (Sans Ballon)${causesTurnover ? ' - Turnover !' : ''}`,
      target.id,
      target.team
    );
    newState.gameLog = [...newState.gameLog, noHandsLog, failLog];
    if (causesTurnover) newState.isTurnover = true;
    newState.ball = { ...target.pos };
    return bounceBall(newState, rng);
  }

  // Passe réussie : le receveur doit réceptionner (avec relance `catch` skill)
  const catchModifiers = calculateCatchModifiers(newState, target);
  const catchOutcome = performCatchRollWithSkill(target, rng, catchModifiers, newState.ruleset);
  const catchResult = catchOutcome.result;
  if (catchOutcome.rerolled) {
    const catchRerollLog = createLogEntry(
      'info',
      `${target.name} utilise Catch pour relancer sa reception`,
      target.id,
      target.team,
      { skill: 'catch' },
    );
    newState.gameLog = [...newState.gameLog, catchRerollLog];
  }

  const catchLog = createLogEntry(
    'dice',
    `Jet de réception de ${target.name}: ${catchResult.diceRoll}/${catchResult.targetNumber} ${catchResult.success ? '✓' : '✗'}`,
    target.id,
    target.team,
    { diceRoll: catchResult.diceRoll, targetNumber: catchResult.targetNumber }
  );
  newState.gameLog = [...newState.gameLog, catchLog];

  if (catchResult.success) {
    // Réception réussie
    newState.players = newState.players.map(p =>
      p.id === target.id ? { ...p, hasBall: true } : p
    );

    // Tracker la complétion pour le passeur
    if (!newState.matchStats[passer.id]) {
      newState.matchStats[passer.id] = { touchdowns: 0, casualties: 0, completions: 0, interceptions: 0, mvp: false };
    }
    newState.matchStats[passer.id].completions += 1;

    const successLog = createLogEntry(
      'action',
      `Passe réussie de ${passer.name} à ${target.name}`,
      passer.id,
      passer.team
    );
    newState.gameLog = [...newState.gameLog, successLog];

    // Vérifier touchdown
    const receiver = newState.players.find(p => p.id === target.id)!;
    if (isInOpponentEndzone(newState, receiver)) {
      return awardTouchdown(newState, receiver.team, receiver);
    }

    return newState;
  } else {
    // Réception ratée : turnover, le ballon rebondit
    const failCatchLog = createLogEntry(
      lossLogType,
      `Réception ratée par ${target.name}${causesTurnover ? ' - Turnover !' : ''}`,
      target.id,
      target.team
    );
    newState.gameLog = [...newState.gameLog, failCatchLog];
    if (causesTurnover) newState.isTurnover = true;
    newState.ball = { ...target.pos };
    return bounceBall(newState, rng);
  }
}

/**
 * Exécute un handoff (remise)
 * Pas de jet de passe, seulement un jet de réception
 */
export function executeHandoff(
  state: GameState,
  passer: Player,
  target: Player,
  rng: RNG
): GameState {
  const newState = cloneGameState(state);

  // Retirer le ballon du passeur
  newState.players = newState.players.map(p =>
    p.id === passer.id ? { ...p, hasBall: false } : p
  );
  newState.ball = undefined;

  const handoffLog = createLogEntry(
    'action',
    `${passer.name} tente une remise à ${target.name}`,
    passer.id,
    passer.team
  );
  newState.gameLog = [...newState.gameLog, handoffLog];

  // No Hands: receiver cannot catch the ball (no roll)
  if (hasSkill(target, 'no-hands')) {
    const noHandsLog = createLogEntry(
      'info',
      `Sans Ballon: ${target.name} ne peut pas réceptionner le ballon !`,
      target.id,
      target.team,
      { skill: 'no-hands' }
    );
    const failLog = createLogEntry(
      'turnover',
      `Remise impossible (Sans Ballon) - Turnover !`,
      target.id,
      target.team
    );
    newState.gameLog = [...newState.gameLog, noHandsLog, failLog];
    newState.isTurnover = true;
    newState.ball = { ...target.pos };
    return bounceBall(newState, rng);
  }

  // Jet de réception pour le receveur (avec relance `catch` skill)
  const catchModifiers = calculateCatchModifiers(newState, target);
  const catchOutcomeHO = performCatchRollWithSkill(target, rng, catchModifiers, newState.ruleset);
  const catchResult = catchOutcomeHO.result;
  if (catchOutcomeHO.rerolled) {
    const catchRerollLog = createLogEntry(
      'info',
      `${target.name} utilise Catch pour relancer sa reception`,
      target.id,
      target.team,
      { skill: 'catch' },
    );
    newState.gameLog = [...newState.gameLog, catchRerollLog];
  }

  newState.lastDiceResult = catchResult;

  const catchLog = createLogEntry(
    'dice',
    `Jet de réception de ${target.name}: ${catchResult.diceRoll}/${catchResult.targetNumber} ${catchResult.success ? '✓' : '✗'}`,
    target.id,
    target.team,
    { diceRoll: catchResult.diceRoll, targetNumber: catchResult.targetNumber }
  );
  newState.gameLog = [...newState.gameLog, catchLog];

  if (catchResult.success) {
    // Réception réussie
    newState.players = newState.players.map(p =>
      p.id === target.id ? { ...p, hasBall: true } : p
    );

    const successLog = createLogEntry(
      'action',
      `Remise réussie de ${passer.name} à ${target.name}`,
      passer.id,
      passer.team
    );
    newState.gameLog = [...newState.gameLog, successLog];

    // Vérifier touchdown
    const receiver = newState.players.find(p => p.id === target.id)!;
    if (isInOpponentEndzone(newState, receiver)) {
      return awardTouchdown(newState, receiver.team, receiver);
    }

    return newState;
  } else {
    // Réception ratée : turnover, le ballon rebondit
    const failLog = createLogEntry(
      'turnover',
      `Remise ratée - ${target.name} échappe le ballon - Turnover !`,
      target.id,
      target.team
    );
    newState.gameLog = [...newState.gameLog, failLog];
    newState.isTurnover = true;
    newState.ball = { ...target.pos };
    return bounceBall(newState, rng);
  }
}


/** Conditional on the throw being attempted, before optional Pro or defensive movement. */
export function passPreview(state: GameState, passerId: string, receiverId: string, handoff = false) {
  const passer = state.players.find(p => p.id === passerId);
  const target = state.players.find(p => p.id === receiverId);
  if (!passer?.hasBall || !target || target.team !== passer.team || target === passer) return;
  const range = getPassRange(passer.pos, target.pos);
  if (!canAttemptPassForRange(passer, range)) return;
  const staged = { ...state, ball: undefined, players: state.players.map(p =>
    p.id === passer.id ? { ...p, hasBall: false } : p) };
  const probability = (threshold: number) => (7 - threshold) / 6;
  const noHands = hasSkill(target, 'no-hands');
  const catchTarget = catchThreshold(target, calculateCatchModifiers(staged, target));
  const retry = catchRetry(target, state.ruleset);
  const p = probability(catchTarget);
  const caught = noHands ? 0 : retry ? p + (1 - p) * p : p;
  if (handoff) {
    if (!isAdjacent(passer.pos, target.pos)) return;
    return { handoff, passer, target, range, threats: [], cloud: false, interception: 0,
      throwTarget: null, pass: false, accurate: 1, safe: false, scatter: false,
      noHands, catchTarget, retry, reception: caught, complete: caught, turnover: 1 - caught };
  }
  const cloud = (range === 'long' || range === 'bomb') &&
    (hasSkill(passer, 'cloud-burster') || hasSkill(passer, 'cloud_burster'));
  const threats = findInterceptors(staged, passer.pos, target.pos, passer.team).map(player => {
    const { targetNumber } = interceptionCheck(player, staged);
    const p = probability(targetNumber);
    return { player, threshold: targetNumber, chance: cloud ? p * p : p };
  });
  const clear = threats.reduce((p, threat) => p * (1 - threat.chance), 1);
  const throwTarget = passThreshold(passer, calculatePassModifiers(staged, passer, target.pos));
  const pass = passer.skills.some(s => s.toLowerCase() === 'pass');
  // Pass cannot reroll a natural one.
  const accurate = probability(throwTarget) * (1 + (pass ? (throwTarget - 2) / 6 : 0));
  const safe = hasSkill(passer, 'safe-pass') || hasSkill(passer, 'safe_pass');
  const scatter = hasSkill(passer, 'hail-mary-pass') || hasSkill(passer, 'hail_mary_pass');
  const reception = scatter ? 0 : caught;
  const complete = clear * accurate * reception;
  const turnover = (1 - clear) + clear * ((safe ? 0 : 1 - accurate) +
    (scatter ? 0 : accurate * (1 - reception)));
  return { handoff, passer, target, range, threats, cloud, interception: 1 - clear, throwTarget,
    pass, accurate, safe, scatter, noHands, catchTarget, retry, reception, complete, turnover };
}
