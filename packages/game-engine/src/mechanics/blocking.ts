/**
 * Système de blocage pour Blood Bowl
 * Gère les blocages, les assists, les dés de blocage et la résolution des résultats
 */

import {
  GameState,
  Position,
  TeamId,
  BlockResult,
  BlockDiceResult,
  RNG,
  Player,
} from '../core/types';
import { cloneGameState } from '../core/clone-state';
import { isSeason2Rules } from '../core/ruleset';
import { isAdjacent, inBounds, isPositionOccupied, samePos } from './movement';
import { checkGuard, checkBlockNegatesBothDown, checkDodgeNegatesStumble, getMightyBlowBonusFromRegistry, checkWrestleOnBothDown, getArmorSkillContext, getInjurySkillModifiers, consumeOncePerMatchSkills } from '../skills/skill-bridge';
import { hasSkill } from '../skills/skill-effects';
import { collectModifiers } from '../skills/skill-registry';
import { performArmorRoll, rollDie } from '../utils/dice';
import { performArmorRollWithNotification } from '../utils/dice-notifications';
import { createLogEntry } from '../utils/logging';
import { canTeamBlitz } from '../core/game-state';
import { performInjuryRoll, handleSentOff, handleInjuryByCrowd } from './injury';
import { shouldConvertBothDownToPushBack, isJuggernautActiveForBlock } from './juggernaut';
import { bounceBall, checkTouchdowns, settleLooseBall, throwInBall } from './ball';
import { applyApothecaryChoice } from './apothecary';
import {
  isStandFirmActiveForBlock,
  isStandFirmActiveForChainPush,
} from './stand-firm';
import { isFendActiveForFollowUp } from './fend';
import { hasFrenzy } from './frenzy';
import { isGuardCancelledByDefensive } from './defensive';
import type { BlockReactionChoices } from './block-reactions';
import type { BlockInjuryChoices } from './block-injury';

type PushSkillChoice = { kind: 'stand-firm' } | { kind: 'sidestep'; square: Position };

export interface BlockPushChoices {
  /** Opt-in to the versioned Pro continuation (rush and pre-block checks). */
  proActionChecks?: boolean;
  rerollBlock?: (state: GameState, attacker: Player, blitz: boolean, faces: BlockResult[]) =>
    { state: GameState; index: number; value: number } | undefined;
  reactions?: BlockReactionChoices;
  injuries?: BlockInjuryChoices;
  chooseSkill(
    state: GameState,
    player: Player,
    standFirm: boolean,
    sidestepSquares: Position[],
    path?: string[],
  ): PushSkillChoice | undefined;
  chooseDirection(
    state: GameState, pending: NonNullable<GameState['pendingPushChoice']>, chained: boolean,
    path?: string[],
  ): Position;
  chooseFend(state: GameState, player: Player): boolean;
  chooseCrowdApothecary(state: GameState, team: TeamId): boolean;
  chooseFollowUp(state: GameState, pending: NonNullable<GameState['pendingFollowUpChoice']>): boolean;
}

interface InteractiveChainPush {
  choices: BlockPushChoices;
  attacker: Player;
  block: BlockDiceResult;
  pusher?: Player;
  ancestors?: ReadonlySet<string>;
  recordCrowdPush(player: Player, outside: Position): void;
}

export function pushSkillOptions(state: GameState, player: Player, attacker?: Player) {
  if (state.hypnotizedPlayers?.includes(player.id)) return { standFirm: false, sidestepSquares: [] };
  const standFirm = attacker
    ? isStandFirmActiveForBlock(state, attacker, player)
    : isStandFirmActiveForChainPush(player);
  const sidestepSquares: Position[] = [];
  const grabCancelsSidestep =
    attacker && hasSkill(attacker, 'grab') && !state.hypnotizedPlayers?.includes(attacker.id);
  if (!player.stunned && hasSkill(player, 'sidestep') && !grabCancelsSidestep) {
    for (let x = player.pos.x - 1; x <= player.pos.x + 1; x++) {
      for (let y = player.pos.y - 1; y <= player.pos.y + 1; y++) {
        const square = { x, y };
        if (inBounds(state, square) && !isPositionOccupied(state, square)) sidestepSquares.push(square);
      }
    }
  }
  return { standFirm, sidestepSquares };
}

function choosePushSkill(
  state: GameState,
  player: Player,
  choices: BlockPushChoices,
  attacker?: Player,
  ancestors?: ReadonlySet<string>,
): PushSkillChoice | undefined {
  const { standFirm, sidestepSquares } = pushSkillOptions(state, player, attacker);
  if (standFirm || sidestepSquares.length) {
    return choices.chooseSkill(state, player, standFirm, sidestepSquares, [...(ancestors ?? (attacker ? [attacker.id] : [])), player.id]);
  }
}

/**
 * Applique un chain push : si la case de destination est occupée, le joueur qui s'y trouve
 * est poussé dans la même direction (récursif). Si hors-limites, le joueur est surfé.
 * @returns Le nouvel état après tous les déplacements en chaîne
 */
export function applyChainPush(
  state: GameState,
  pushedPlayerId: string,
  direction: Position,
  rng: RNG,
  interactive?: InteractiveChainPush,
): GameState {
  const pushed = state.players.find(p => p.id === pushedPlayerId);
  if (!pushed) return state;

  // Stand Firm : un joueur debout avec Stand Firm peut refuser d'etre pousse
  // en chaine. Le chain stoppe ici, personne ne bouge.
  const directAttacker = interactive && !interactive.pusher ? interactive.attacker : undefined;
  const skill = interactive?.pusher ? choosePushSkill(state, pushed, interactive.choices, undefined, interactive.ancestors) : undefined;
  if (skill?.kind === 'stand-firm' || (!interactive && isStandFirmActiveForChainPush(pushed))) {
    const standFirmLog = createLogEntry(
      'action',
      `${pushed.name} utilise Stand Firm : refuse d'etre pousse en chaine`,
      undefined,
      pushed.team,
      { skill: 'stand-firm' },
    );
    return { ...state, gameLog: [...state.gameLog, standFirmLog] };
  }

  if (interactive?.pusher && !skill) {
    const standard = chooseStandardPush(state, interactive.pusher, pushed, interactive, true);
    if (!standard.direction) return standard.state;
    state = standard.state;
    direction = standard.direction;
  }
  const newPos = skill?.kind === 'sidestep' ? skill.square : {
    x: pushed.pos.x + direction.x,
    y: pushed.pos.y + direction.y,
  };

  // Hors-limites → surf
  if (!inBounds(state, newPos)) {
    const surfLog = createLogEntry(
      'action',
      directAttacker
        ? `${pushed.name} est poussé dans la foule par ${directAttacker.name} !`
        : `${pushed.name} est poussé dans la foule (chain push) !`,
      directAttacker?.id,
      directAttacker?.team ?? (pushed.team === 'A' ? 'B' : 'A')
    );
    const newState = { ...state, gameLog: [...state.gameLog, surfLog] };
    if (pushed.hasBall) {
      newState.players = newState.players.map(p =>
        p.id === pushedPlayerId ? { ...p, hasBall: false } : p
      );
      newState.ball = { ...pushed.pos };
    }
    if (interactive) {
      // Libérer la case tout de suite et attendre la poursuite pour jeter les dés.
      interactive.recordCrowdPush(pushed, newPos);
      return {
        ...newState,
        players: newState.players.map(p => p.id === pushedPlayerId ? { ...p, pos: { x: -1, y: -1 } } : p),
      };
    }
    return handleInjuryByCrowd(newState, pushed, rng);
  }

  // Case occupée → chain push récursif
  const occupant = state.players.find(
    p => p.pos.x === newPos.x && p.pos.y === newPos.y && p.id !== pushedPlayerId
  );
  let newState = state;
  if (occupant) {
    const chainLog = createLogEntry(
      'action',
      `${occupant.name} est repoussé en chaîne !`,
      undefined,
      pushed.team === 'A' ? 'B' : 'A'
    );
    newState = { ...newState, gameLog: [...newState.gameLog, chainLog] };
    // Historical (non-interactive) resolution has no secondary coach choice.
    // Keep its straight direction when possible, but never chain into another
    // occupied square while a legal free square exists.
    const freeChainDirections = interactive ? [] : getPushDirections(pushed.pos, occupant.pos)
      .filter(dir => {
        const square = { x: occupant.pos.x + dir.x, y: occupant.pos.y + dir.y };
        return inBounds(state, square) && !isPositionOccupied(state, square);
      });
    const chainDirection = freeChainDirections.find(dir => samePos(dir, direction))
      ?? freeChainDirections[0] ?? direction;
    newState = applyChainPush(
      newState, occupant.id, chainDirection, rng, interactive && {
        ...interactive,
        pusher: pushed,
        ancestors: new Set([...(interactive.ancestors ?? []), pushed.id]),
      },
    );

    // Si la case de destination est toujours occupee (p.ex. Stand Firm du
    // chain target qui refuse de bouger), on ne peut pas pousser le joueur
    // initial : personne ne bouge.
    const stillOccupied = newState.players.some(
      p => p.pos.x === newPos.x && p.pos.y === newPos.y && p.id !== pushedPlayerId
    );
    if (stillOccupied) {
      return newState;
    }
  }

  // Déplacer le joueur poussé
  newState = {
    ...newState,
    players: newState.players.map(p =>
      p.id === pushedPlayerId ? { ...p, pos: newPos } : p
    ),
  };

  // Invariant ball : si le poussé portait le ballon, state.ball suit jusqu'à
  // sa nouvelle case. Si plus tard il tombe (KD post-block), `bounceBall`
  // sera appelé depuis sa case actuelle, ce qui est correct.
  const pushedNow = newState.players.find(p => p.id === pushedPlayerId);
  if (pushedNow && pushedNow.hasBall) {
    newState = { ...newState, ball: { ...newPos } };
  }

  return newState;
}

/**
 * Effectue le jet d'armure + blessure avec Mighty Blow.
 * Mighty Blow (+1) s'applique soit au jet d'armure, soit au jet de blessure.
 * Stratégie optimale : si l'armure casse naturellement, le bonus est gardé pour la blessure.
 */
function armorAndInjuryWithMightyBlow(
  state: GameState,
  victim: Player,
  attacker: Player,
  rng: RNG,
  injuries?: BlockInjuryChoices,
): GameState {
  const currentAttacker = injuries ? state.players.find(player => player.id === attacker.id) : undefined;
  const cannotUseAttackSkills = currentAttacker && isSeason2Rules(state.ruleset) &&
    (currentAttacker.stunned || !inBounds(state, currentAttacker.pos));
  const mbBonusRaw = cannotUseAttackSkills ? 0
    : getMightyBlowBonusFromRegistry(attacker, state, injuries !== undefined);
  const diceRoll = rollDie(rng, 6, 'armour', victim.id) + rollDie(rng, 6, 'armour', victim.id);

  // Claws: armor breaks on 8+ regardless of AV (unless defender has Iron Hard Skin)
  // Iron Hard Skin: bloque les modificateurs positifs de l'attaquant sur le jet
  // d'armure (Mighty Blow notamment). La blessure n'est pas concernée.
  // Le moteur historique représente Microbe par un malus d'armure.
  // La procédure versionnée applique sa table dédiée au jet de blessure.
  const armorSkills = getArmorSkillContext(state, attacker, victim);
  const clawsActive = armorSkills.clawsActive && !cannotUseAttackSkills;
  const { ironHardSkinActive } = armorSkills;
  const mbBonusOnArmor = ironHardSkinActive ? 0 : mbBonusRaw;
  const armorAdjustment = injuries ? 0
    : (collectModifiers(victim, 'on-armor', { state, opponent: attacker }).armorModifier ?? 0);
  const baseTarget = clawsActive ? Math.min(victim.av, 8) : victim.av;
  const naturalArmorTarget = baseTarget + armorAdjustment;
  const modifiedArmorTarget = injuries ? victim.av : naturalArmorTarget;

  const armorBrokenNaturally = diceRoll >= naturalArmorTarget;
  const armorBrokenWithMB = (diceRoll + mbBonusOnArmor) >= modifiedArmorTarget;

  let armorBroken: boolean;
  let mbUsedOnArmor: boolean;

  if (armorBrokenNaturally) {
    armorBroken = true;
    mbUsedOnArmor = false; // Garder MB pour la blessure
  } else if (armorBrokenWithMB) {
    armorBroken = true;
    mbUsedOnArmor = true;
  } else {
    armorBroken = false;
    mbUsedOnArmor = true; // Dépensé sur l'armure (sans effet)
  }

  // Log du jet d'armure
  const armorTarget = mbUsedOnArmor ? modifiedArmorTarget : naturalArmorTarget;
  const effectiveRoll = mbUsedOnArmor ? diceRoll + mbBonusOnArmor : diceRoll;
  const armorLog = createLogEntry(
    'dice',
    `Jet d'armure: ${effectiveRoll}/${armorTarget} ${armorBroken ? '✗ (percée)' : '✓ (tient)'}${mbBonusOnArmor > 0 && mbUsedOnArmor ? ' [Mighty Blow +1]' : ''}${clawsActive ? ' [Claws]' : ''}${ironHardSkinActive ? ' [Iron Hard Skin]' : ''}`,
    victim.id,
    victim.team,
    {
      diceRoll: effectiveRoll,
      targetNumber: armorTarget,
      success: !armorBroken,
      mightyBlow: mbBonusRaw > 0,
      mightyBlowAppliedTo: mbUsedOnArmor ? 'armor' : 'injury',
      ironHardSkin: ironHardSkinActive,
    }
  );
  state.gameLog = [...state.gameLog, armorLog];

  state.lastDiceResult = {
    type: 'armor',
    playerId: victim.id,
    diceRoll: effectiveRoll,
    targetNumber: armorTarget,
    success: !armorBroken,
    modifiers: mbUsedOnArmor ? mbBonusOnArmor : 0,
  };

  if (armorBroken) {
    // Le bonus Mighty Blow est reporté sur la blessure si non utilisé sur
    // l'armure. Iron Hard Skin NE bloque PAS Mighty Blow sur la blessure.
    const injuryBonus = mbUsedOnArmor ? 0 : mbBonusRaw;
    // Thick Skull: -1 to injury roll (KO on 9+ instead of 8+)
    const injuryDefenderMod = injuries ? 0 : getInjurySkillModifiers(state, victim);
    state = performInjuryRoll(state, victim, rng, injuryBonus + injuryDefenderMod, attacker.id, undefined, injuries);
  }

  // BUG fix : consommer les star player rules « once-per-match » qui ont
  // contribué au jet d'armure côté attaquant (Crushing Blow notamment).
  // Sans cet appel, Crushing Blow firait son +1 armure à chaque block,
  // pas une seule fois par match.
  if (!cannotUseAttackSkills) {
    state = consumeOncePerMatchSkills(state, attacker, 'on-armor', { state, opponent: victim });
  }

  return state;
}

/**
 * Vérifie si un joueur peut effectuer un blocage
 * @param state - État du jeu
 * @param playerId - ID du joueur attaquant
 * @param targetId - ID du joueur cible
 * @returns True si le blocage est possible
 */
export function canBlock(state: GameState, playerId: string, targetId: string): boolean {
  const player = state.players.find(p => p.id === playerId);
  const target = state.players.find(p => p.id === targetId);

  if (!player || !target) return false;

  // Le joueur doit être debout et non étourdi
  if (player.stunned || player.pm <= 0) return false;

  // La cible doit être debout et non étourdie
  if (target.stunned || target.pos.x < 0 || target.pos.y < 0 ||
      (target.state && target.state !== 'active')) return false;

  // Les joueurs doivent être adjacents
  if (!isAdjacent(player.pos, target.pos)) return false;

  // Les joueurs doivent être d'équipes différentes
  if (player.team === target.team) return false;

  // O.1 batch 3g : un joueur avec Titchy ne peut pas declarer d'action de Blocage.
  if (player.skills.includes('titchy')) return false;

  return true;
}

/**
 * Vérifie si un joueur peut effectuer un blitz
 * @param state - État du jeu
 * @param attackerId - ID du joueur attaquant
 * @param to - Position de destination
 * @param targetId - ID du joueur cible
 * @returns True si le blitz est possible
 */
export function canBlitz(
  state: GameState,
  attackerId: string,
  to: Position,
  targetId: string
): boolean {
  const attacker = state.players.find(p => p.id === attackerId);
  const target = state.players.find(p => p.id === targetId);

  if (!attacker || !target) return false;

  // Vérifier que c'est le tour de l'équipe du joueur
  if (attacker.team !== state.currentPlayer) return false;

  // Vérifier que l'équipe n'a pas déjà utilisé son blitz ce tour
  if (!canTeamBlitz(state, attacker.team)) return false;

  // Vérifier que l'attaquant peut bouger (pas étourdi, a des PM)
  if (attacker.stunned || attacker.pm <= 0) return false;

  // Vérifier que la cible n'est pas étourdie
  if (target.stunned) return false;

  // Vérifier que les joueurs sont d'équipes différentes
  if (attacker.team === target.team) return false;

  // Vérifier que la position de destination est valide
  if (!inBounds(state, to)) return false;

  // Vérifier que la position de destination n'est pas occupée
  const occupied = state.players.some(p => p.pos.x === to.x && p.pos.y === to.y);
  if (occupied) return false;

  // BUG fix audit round 6 (HIGH) : avant, la distance etait Manhattan
  // (|dx| + |dy|), mais le moteur BB utilise Chebyshev (max(|dx|,|dy|))
  // — chaque MOVE coute 1 PM peu importe diagonal vs orthogonal. Avec
  // Manhattan, un blitz diagonal a distance 1 etait compte comme 2 PM
  // (1+1) au lieu de 1 → blitz wrongly rejected pour PM marginal.
  // Fix : Chebyshev pour aligner avec handleMove/handleNormalMove.
  // +1 pour le blocage lui-meme (BB rule).
  const distance = Math.max(Math.abs(attacker.pos.x - to.x), Math.abs(attacker.pos.y - to.y));
  if (attacker.pm < distance + 1) return false;

  // Vérifier que la cible sera adjacente après le mouvement
  return isAdjacent(to, target.pos);
}

/**
 * Calcule les assists offensives pour un blocage
 * @param state - État du jeu
 * @param attacker - Joueur attaquant
 * @param target - Joueur cible
 * @returns Nombre d'assists offensives
 */
export function calculateOffensiveAssists(
  state: GameState,
  attacker: Player,
  target: Player,
  onAssist?: (player: Player) => void,
  onMarked?: (player: Player) => void,
): number {
  let assists = 0;

  // Trouver tous les coéquipiers de l'attaquant qui marquent la cible.
  // Lot 3 « cerveau du coach » : un soutien n'exige pas de PM restants
  // (BB2020 : « adjacent à la cible, non marqué par un autre adversaire ») —
  // le critère `pm > 0` privait de soutien tout joueur ayant fini son
  // déplacement, donc tout blocage joué après les déplacements.
  const teammates = state.players.filter(
    p => p.team === attacker.team && p.id !== attacker.id && !p.stunned && p.pos.x >= 0
  );

  for (const teammate of teammates) {
    // Le coéquipier doit marquer la cible
    if (isAdjacent(teammate.pos, target.pos)) {
      // Guard : un joueur avec Guard peut assister même s'il est marqué par d'autres adversaires.
      // Defensive (BB3) : pendant le tour adverse, le Guard est annulé si un adversaire
      // Defensive adjacent marque le joueur Guard.
      const guardActive =
        checkGuard(teammate, state) && !isGuardCancelledByDefensive(state, teammate);
      if (guardActive) {
        assists++;
        onAssist?.(teammate);
      } else {
        // Vérifier que le coéquipier n'est pas marqué par un autre adversaire que la cible
        const opponentsMarkingTeammate = getAdjacentOpponents(state, teammate.pos, teammate.team);
        const isMarkedByOtherThanTarget = opponentsMarkingTeammate.some(opp => opp.id !== target.id);

        if (!isMarkedByOtherThanTarget) {
          assists++;
          onAssist?.(teammate);
        } else onMarked?.(teammate);
      }
    }
  }

  return assists;
}

/**
 * Calcule les assists défensives pour un blocage
 * @param state - État du jeu
 * @param attacker - Joueur attaquant
 * @param target - Joueur cible
 * @returns Nombre d'assists défensives
 */
export function calculateDefensiveAssists(
  state: GameState,
  attacker: Player,
  target: Player,
  onAssist?: (player: Player) => void,
  onMarked?: (player: Player) => void,
): number {
  let assists = 0;

  // Trouver tous les coéquipiers de la cible qui marquent l'attaquant
  // (même règle : debout et sur le terrain, pas de condition de PM).
  const teammates = state.players.filter(
    p => p.team === target.team && p.id !== target.id && !p.stunned && p.pos.x >= 0
  );

  for (const teammate of teammates) {
    // Le coéquipier doit marquer l'attaquant
    if (isAdjacent(teammate.pos, attacker.pos)) {
      // Guard : un joueur avec Guard peut assister même s'il est marqué par d'autres adversaires
      if (checkGuard(teammate, state)) {
        assists++;
        onAssist?.(teammate);
      } else {
        // Vérifier que le coéquipier n'est pas marqué par un autre adversaire que l'attaquant
        const opponentsMarkingTeammate = getAdjacentOpponents(state, teammate.pos, teammate.team);
        const isMarkedByOtherThanAttacker = opponentsMarkingTeammate.some(
          opp => opp.id !== attacker.id
        );

        if (!isMarkedByOtherThanAttacker) {
          assists++;
          onAssist?.(teammate);
        } else onMarked?.(teammate);
      }
    }
  }

  return assists;
}

/**
 * Trouve tous les adversaires adjacents à une position
 * @param state - État du jeu
 * @param position - Position de référence
 * @param team - Équipe du joueur (pour identifier les adversaires)
 * @returns Liste des adversaires adjacents
 */
function getAdjacentOpponents(state: GameState, position: Position, team: TeamId): Player[] {
  const opponents: Player[] = [];
  const dirs = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
    { x: 1, y: 1 },
    { x: 1, y: -1 },
    { x: -1, y: 1 },
    { x: -1, y: -1 },
  ];

  for (const dir of dirs) {
    const checkPos = { x: position.x + dir.x, y: position.y + dir.y };
    // BUG fix : avant, le filtre ne testait que `!p.stunned`. Les
    // joueurs en zone KO / casualty / sent_off ont pos=(-1,-1) ou
    // similaire en dugout — ils pouvaient match `checkPos` près de
    // (0,0) et compter comme adversaire adjacent. Filtrer par état
    // exclut explicitement les joueurs hors terrain.
    const opponent = state.players.find(
      p =>
        p.team !== team &&
        p.pos.x === checkPos.x &&
        p.pos.y === checkPos.y &&
        !p.stunned &&
        p.state !== 'knocked_out' &&
        p.state !== 'casualty' &&
        p.state !== 'sent_off'
    );
    if (opponent) {
      opponents.push(opponent);
    }
  }

  return opponents;
}

/**
 * Calcule le nombre de dés de blocage à lancer.
 *
 * BB2020 rule : 3 dés (camp avantagé choisit) lorsque la force d'un camp
 * est **exactement le double ou plus** de l'autre. 2 dés lorsque
 * différence sans 2×. 1 dé sur égalité.
 *
 * BUG fix : avant, la condition côté défenseur `attackerStrength <
 * targetStrength / 2` était strictement `<`, donc attacker=1, target=2
 * (ratio 2×) retournait 2 dés au lieu de 3. Asymétrie avec la branche
 * attaquant `attackerStrength < targetStrength * 2` qui mettait 1 vs 2
 * ratio défavorable / 2 vs 1 ratio favorable dans des cases différentes.
 * Maintenant symétrique via `attackerStrength * 2 <= targetStrength`.
 */
export function calculateBlockDiceCount(attackerStrength: number, targetStrength: number): number {
  if (attackerStrength * 2 <= targetStrength) {
    return 3; // 3 dés, le défenseur choisit (target ≥ 2× attacker)
  } else if (attackerStrength < targetStrength) {
    return 2; // 2 dés, le défenseur choisit
  } else if (attackerStrength === targetStrength) {
    return 1; // 1 dé
  } else if (targetStrength * 2 <= attackerStrength) {
    return 3; // 3 dés, l'attaquant choisit (attacker ≥ 2× target)
  } else {
    return 2; // 2 dés, l'attaquant choisit
  }
}

/**
 * Détermine qui choisit le résultat des dés de blocage
 * @param attackerStrength - Force totale de l'attaquant
 * @param targetStrength - Force totale de la cible
 * @returns "attacker" ou "defender"
 */
export function getBlockDiceChooser(
  attackerStrength: number,
  targetStrength: number
): 'attacker' | 'defender' {
  if (attackerStrength < targetStrength) {
    return 'defender';
  } else {
    return 'attacker';
  }
}

/**
 * Obtient la direction de poussée de base
 * @param attackerPos - Position de l'attaquant
 * @param targetPos - Position de la cible
 * @returns Direction normalisée de poussée
 */
export function getPushDirection(attackerPos: Position, targetPos: Position): Position {
  const dx = targetPos.x - attackerPos.x;
  const dy = targetPos.y - attackerPos.y;

  // Normaliser la direction
  const normalizedX = dx === 0 ? 0 : dx / Math.abs(dx);
  const normalizedY = dy === 0 ? 0 : dy / Math.abs(dy);

  return { x: normalizedX, y: normalizedY };
}

/**
 * Obtient les directions possibles de poussée
 * @param attackerPos - Position de l'attaquant
 * @param targetPos - Position de la cible
 * @returns Liste des directions de poussée possibles
 */
export function getPushDirections(attackerPos: Position, targetPos: Position): Position[] {
  const dx = targetPos.x - attackerPos.x;
  const dy = targetPos.y - attackerPos.y;

  // Normaliser la direction de l'attaquant vers la cible
  const normalizedX = dx === 0 ? 0 : Math.sign(dx);
  const normalizedY = dy === 0 ? 0 : Math.sign(dy);

  // Les directions de poussée sont dans la même direction que attaquant→cible
  // (la cible est poussée loin de l'attaquant)
  const pushX = normalizedX;
  const pushY = normalizedY;

  const directions: Position[] = [];

  // Direction directe (opposée à l'attaquant)
  directions.push({ x: pushX, y: pushY });

  // Calculer les directions à 45° de la direction directe
  if (pushX !== 0 && pushY !== 0) {
    // Si on est en diagonale, les directions à 45° sont les directions cardinales
    directions.push({ x: pushX, y: 0 });
    directions.push({ x: 0, y: pushY });
  } else if (pushX !== 0) {
    // Si on est horizontal, les directions à 45° sont les diagonales
    directions.push({ x: pushX, y: 1 });
    directions.push({ x: pushX, y: -1 });
  } else if (pushY !== 0) {
    // Si on est vertical, les directions à 45° sont les diagonales
    directions.push({ x: 1, y: pushY });
    directions.push({ x: -1, y: pushY });
  }

  return directions;
}

/**
 * Gère la poussée avec choix de direction
 * @param state - État du jeu
 * @param attacker - Joueur attaquant
 * @param target - Joueur cible
 * @param blockResult - Résultat du blocage
 * @returns Nouvel état du jeu
 */
export function handlePushWithChoice(
  state: GameState,
  attacker: Player,
  target: Player,
  blockResult: string,
  rng: RNG
): GameState {
  // BUG fix : pour POW/STUMBLE le caller marque target.stunned=true AVANT
  // d'appeler cette fonction, mais le parametre `target` capture l'objet
  // pre-knockdown (immutabilite : map() cree un nouveau Player). Le check
  // Stand Firm voyait donc target.stunned=false et autorisait Stand Firm
  // alors que BB2020 dit Stand Firm requiert le joueur DEBOUT — un joueur
  // tout juste tombe par POW/STUMBLE ne peut PAS utiliser Stand Firm.
  // Re-fetch le target depuis le state actuel pour lire le bon stunned.
  const currentTarget = state.players.find((p) => p.id === target.id) ?? target;
  if (isStandFirmActiveForBlock(state, attacker, currentTarget)) {
    const standFirmLog = createLogEntry(
      'action',
      `${target.name} utilise Stand Firm : refuse d'etre pousse`,
      target.id,
      target.team,
      { skill: 'stand-firm', blockResult },
    );
    return { ...state, gameLog: [...state.gameLog, standFirmLog] };
  }

  const pushDirections = getPushDirections(attacker.pos, target.pos);
  let availableDirections: Position[] = [];
  let hasOutOfBounds = false;

  for (const dir of pushDirections) {
    const newPos = {
      x: target.pos.x + dir.x,
      y: target.pos.y + dir.y,
    };
    if (!inBounds(state, newPos)) {
      hasOutOfBounds = true;
    } else {
      // Case libre ou occupée (chain push) — les deux sont des directions valides
      availableDirections.push(dir);
    }
  }

  const freeDirections = availableDirections.filter(dir => !isPositionOccupied(state, {
    x: target.pos.x + dir.x, y: target.pos.y + dir.y,
  }));
  if (freeDirections.length) availableDirections = freeDirections;

  if (availableDirections.length === 0 && hasOutOfBounds) {
    // Surf! Le joueur est poussé dans la foule
    const surfLog = createLogEntry(
      'action',
      `${target.name} est poussé dans la foule par ${attacker.name} !`,
      attacker.id,
      attacker.team
    );
    const newState = { ...state, gameLog: [...state.gameLog, surfLog] };

    // Gérer le ballon si le joueur surfé le portait
    if (target.hasBall) {
      newState.players = newState.players.map(p =>
        p.id === target.id ? { ...p, hasBall: false } : p
      );
      newState.ball = { ...target.pos };
      // Note: bounceBall sera appelé par la fonction appelante
    }

    // Fend : verifier avant la blessure par la foule (qui stun la cible)
    const fendActiveSurf = isFendActiveForFollowUp(state, attacker, target);

    // Blessure automatique par la foule (pas de jet d'armure, minimum KO)
    let resultState = handleInjuryByCrowd(newState, target, rng);

    if (fendActiveSurf) {
      const fendLog = createLogEntry(
        'action',
        `${target.name} utilise Fend : ${attacker.name} ne peut pas suivre`,
        target.id,
        target.team,
        { skill: 'fend' },
      );
      resultState = { ...resultState, gameLog: [...resultState.gameLog, fendLog] };
    } else {
      // L'attaquant peut suivre (follow-up) sur la case liberee
      resultState.players = resultState.players.map(p =>
        p.id === attacker.id ? { ...p, pos: target.pos } : p
      );
    }

    return resultState;
  } else if (availableDirections.length === 0) {
    // Aucune direction disponible (toutes occupées, aucune hors limites) - pas de poussée possible
    const noPushLog = createLogEntry(
      'action',
      `${target.name} ne peut pas être repoussé (aucune case libre)`,
      attacker.id,
      attacker.team
    );
    return { ...state, gameLog: [...state.gameLog, noPushLog] };
  } else if (availableDirections.length === 1) {
    // Une seule direction disponible - pousser automatiquement (avec chain push)
    const pushDirection = availableDirections[0];
    const newTargetPos = {
      x: target.pos.x + pushDirection.x,
      y: target.pos.y + pushDirection.y,
    };

    // Fend : verifier avant la poussee (la cible doit etre debout). En
    // pratique, quand handlePushWithChoice est appele depuis POW/STUMBLE
    // knockdown, la cible est deja stunned et Fend n'est pas actif ; mais on
    // verifie quand meme pour le cas Dodge → PUSH_BACK si on passait par ici.
    const fendActive = isFendActiveForFollowUp(state, attacker, target);

    const newState = applyChainPush(state, target.id, pushDirection, rng);

    if (fendActive) {
      const fendLog = createLogEntry(
        'action',
        `${target.name} utilise Fend : ${attacker.name} ne peut pas suivre`,
        target.id,
        target.team,
        { skill: 'fend' },
      );
      newState.gameLog = [...newState.gameLog, fendLog];
    } else {
      // Demander confirmation pour le follow-up
      newState.pendingFollowUpChoice = {
        attackerId: attacker.id,
        targetId: target.id,
        targetNewPosition: newTargetPos,
        targetOldPosition: target.pos,
      };
    }

    const pushLog = createLogEntry(
      'action',
      `${target.name} repoussé vers (${newTargetPos.x}, ${newTargetPos.y})`,
      attacker.id,
      attacker.team
    );
    newState.gameLog = [...newState.gameLog, pushLog];

    return newState;
  } else {
    // Plusieurs directions disponibles - l'attaquant doit choisir
    const newState = { ...state };
    newState.pendingPushChoice = {
      attackerId: attacker.id,
      targetId: target.id,
      availableDirections,
      blockResult: blockResult as BlockResult,
      offensiveAssists: 0,
      defensiveAssists: 0,
      totalStrength: 3,
      targetStrength: 2,
    };

    const choiceLog = createLogEntry(
      'action',
      `${attacker.name} doit choisir la direction de poussée pour ${target.name}`,
      attacker.id,
      attacker.team
    );
    newState.gameLog = [...newState.gameLog, choiceLog];

    return newState;
  }
}

/**
 * Résout un résultat de blocage
 * @param state - État du jeu
 * @param blockResult - Résultat du blocage
 * @param rng - Générateur de nombres aléatoires
 * @returns Nouvel état du jeu après résolution
 */
export function resolveBlockResult(
  state: GameState,
  blockResult: BlockDiceResult,
  rng: RNG,
  choices?: BlockPushChoices,
): GameState {
  const attacker = state.players.find(p => p.id === blockResult.playerId);
  const target = state.players.find(p => p.id === blockResult.targetId);

  if (!attacker || !target) return state;

  const newState = cloneGameState(state);

  // Log du résultat de blocage
  const blockLogEntry = createLogEntry(
    'dice',
    `Blocage: ${blockResult.result} (${blockResult.totalStrength} vs ${blockResult.targetStrength})`,
    attacker.id,
    attacker.team,
    {
      result: blockResult.result,
      attackerStrength: blockResult.totalStrength,
      targetStrength: blockResult.targetStrength,
      offensiveAssists: blockResult.offensiveAssists,
      defensiveAssists: blockResult.defensiveAssists,
    }
  );
  newState.gameLog = [...newState.gameLog, blockLogEntry];

  if (choices && (blockResult.result === 'PUSH_BACK' || blockResult.result === 'STUMBLE' ||
    blockResult.result === 'POW')) {
    return resolveInteractivePush(newState, attacker, target, blockResult, rng, choices);
  }

  switch (blockResult.result) {
    case 'PLAYER_DOWN':
      return handlePlayerDown(newState, attacker, target, rng, choices?.injuries);
    case 'BOTH_DOWN':
      return handleBothDown(newState, attacker, target, rng, choices?.injuries);
    case 'PUSH_BACK':
      return handlePushBack(newState, attacker, target, rng);
    case 'STUMBLE':
      return handleStumble(newState, attacker, target, rng);
    case 'POW':
      return handlePow(newState, attacker, target, rng);
    default:
      return newState;
  }
}

/**
 * Gère le résultat PLAYER_DOWN
 */
function handlePlayerDown(
  state: GameState, attacker: Player, target: Player, rng: RNG, injuries?: BlockInjuryChoices,
): GameState {
  // L'attaquant est mis au sol
  state.players = state.players.map(p => (p.id === attacker.id ? { ...p, stunned: true } : p));
  state.isTurnover = true;

  // Log de la chute de l'attaquant
  const attackerDownLog = createLogEntry(
    'action',
    `${attacker.name} est mis au sol par ${target.name}`,
    attacker.id,
    attacker.team
  );
  state.gameLog = [...state.gameLog, attackerDownLog];

  state = armorAndInjuryOnAttacker(state, attacker, target, rng, false, injuries);

  // Si l'attaquant avait le ballon, le perdre
  if (attacker.hasBall) {
    state.players = state.players.map(p => (p.id === attacker.id ? { ...p, hasBall: false } : p));
    state.ball = { ...attacker.pos };
    if (injuries) return bounceBall(state, rng);
    // Note: bounceBall sera appelé par la fonction appelante
  }

  return state;
}

function armorAndInjuryOnAttacker(
  state: GameState, attacker: Player, target: Player, rng: RNG, bothDown: boolean,
  injuries?: BlockInjuryChoices,
): GameState {
  if (injuries && !isSeason2Rules(state.ruleset)) {
    // En Saison 3, le défenseur plaque comme s'il avait effectué le blocage.
    return armorAndInjuryWithMightyBlow(state, attacker, target, rng, injuries);
  }
  const armor = performArmorRollWithNotification(attacker, rng);
  state.lastDiceResult = armor;
  const log = createLogEntry(
    'dice',
    `Jet d'armure${bothDown ? ' attaquant' : ''}: ${armor.diceRoll}/${armor.targetNumber} ${armor.success ? '✓' : '✗'}`,
    attacker.id,
    attacker.team,
    {
      diceRoll: armor.diceRoll,
      targetNumber: armor.targetNumber,
      success: armor.success,
      ...(!bothDown && { modifiers: armor.modifiers }),
    }
  );
  state.gameLog = [...state.gameLog, log];
  if (armor.success) return state;
  return performInjuryRoll(state, attacker, rng, 0, injuries ? target.id : undefined, undefined, injuries);
}

/**
 * Gère le résultat BOTH_DOWN
 * Wrestle : si l'un des joueurs a Wrestle, les deux sont mis au sol (pas de jet d'armure, pas de turnover)
 * Block : un joueur avec Block peut choisir de ne pas tomber sur BOTH_DOWN
 * Wrestle prévaut sur Block (BB2020)
 */
function handleBothDown(
  state: GameState, attacker: Player, target: Player, rng: RNG, injuries?: BlockInjuryChoices,
): GameState {
  // Juggernaut : pendant un Blitz, l'attaquant peut convertir BOTH_DOWN en
  // PUSH_BACK. `shouldConvertBothDownToPushBack` auto-resout le choix "may" :
  // on garde BOTH_DOWN quand l'attaquant a Block (Block donne un meilleur
  // resultat : defenseur au sol, attaquant debout). La regle annule aussi
  // Wrestle/Fend/Stand Firm du defenseur cible (traites ici / dans handlePushBack).
  if (shouldConvertBothDownToPushBack(state, attacker)) {
    const juggernautLog = createLogEntry(
      'action',
      `${attacker.name} utilise Juggernaut : BOTH_DOWN devient PUSH_BACK`,
      attacker.id,
      attacker.team,
      { skill: 'juggernaut', convertedFrom: 'BOTH_DOWN', convertedTo: 'PUSH_BACK' },
    );
    const stateWithLog: GameState = {
      ...state,
      gameLog: [...state.gameLog, juggernautLog],
    };
    return handlePushBack(stateWithLog, attacker, target, rng);
  }

  // BB2020 : Juggernaut sur Blitz annule Wrestle de la cible. Avant le fix,
  // un attaquant Juggernaut+Block contre une cible Wrestle voyait Wrestle
  // s'activer (les deux tombent), alors que Juggernaut anti-Wrestle
  // devrait laisser l'attaquant debout (Block) et la cible au sol.
  const juggernautNegatesTargetWrestle = isJuggernautActiveForBlock(state, attacker);
  const attackerHasWrestle = checkWrestleOnBothDown(attacker, state);
  const targetHasWrestle =
    !juggernautNegatesTargetWrestle && checkWrestleOnBothDown(target, state);
  const wrestleActive = attackerHasWrestle || targetHasWrestle;

  // BB3 S3 Wrestle : « Both players are Placed Prone. No Armour rolls
  // are made. A Turnover is caused as the active team's Block action
  // ends without successfully resolving (the attacker has been knocked
  // down). » Avant le fix, le turnover etait conditionne a la perte du
  // ballon — incorrect. L'attaquant est tombe → turnover automatique.
  if (wrestleActive) {
    state.players = state.players.map(p => {
      if (p.id === attacker.id) return { ...p, stunned: true };
      if (p.id === target.id) return { ...p, stunned: true };
      return p;
    });
    state.isTurnover = true; // BB3 S3 : attaquant tombe → turnover.

    const wrestleUser = attackerHasWrestle ? attacker.name : target.name;
    const wrestleLog = createLogEntry(
      'action',
      `Les Deux Plaqués — ${wrestleUser} utilise Wrestle : ${attacker.name} et ${target.name} sont mis au sol (pas de jet d'armure, turnover)`,
      attacker.id,
      attacker.team
    );
    state.gameLog = [...state.gameLog, wrestleLog];

    // Si l'attaquant avait le ballon, il le perd
    if (attacker.hasBall) {
      state.players = state.players.map(p => (p.id === attacker.id ? { ...p, hasBall: false } : p));
      state.ball = { ...attacker.pos };
    }

    // Si le défenseur avait le ballon, il le perd
    if (target.hasBall) {
      state.players = state.players.map(p => (p.id === target.id ? { ...p, hasBall: false } : p));
      state.ball = { ...target.pos };
    }

    return state;
  }

  // Comportement standard Block
  const attackerHasBlock = checkBlockNegatesBothDown(attacker, state);
  const targetHasBlock = checkBlockNegatesBothDown(target, state);

  // Déterminer qui tombe
  const attackerFalls = !attackerHasBlock;
  const targetFalls = !targetHasBlock;

  // Si personne ne tombe (les deux ont Block), simple push ou rien
  if (!attackerFalls && !targetFalls) {
    const blockLog = createLogEntry(
      'action',
      `Les Deux Plaqués — ${attacker.name} (Block) et ${target.name} (Block) restent debout`,
      attacker.id,
      attacker.team
    );
    state.gameLog = [...state.gameLog, blockLog];
    // Pas de turnover si l'attaquant ne tombe pas
    return state;
  }

  // Mettre au sol ceux qui tombent
  state.players = state.players.map(p => {
    if (p.id === attacker.id && attackerFalls) return { ...p, stunned: true };
    if (p.id === target.id && targetFalls) return { ...p, stunned: true };
    return p;
  });

  // Turnover uniquement si l'attaquant tombe
  if (attackerFalls) {
    state.isTurnover = true;
  }

  // Log
  const bothDownLog = createLogEntry(
    'action',
    attackerHasBlock && !targetHasBlock
      ? `Les Deux Plaqués — ${attacker.name} (Block) reste debout, ${target.name} tombe`
      : !attackerHasBlock && targetHasBlock
        ? `Les Deux Plaqués — ${attacker.name} tombe, ${target.name} (Block) reste debout`
        : `${attacker.name} et ${target.name} tombent tous les deux`,
    attacker.id,
    attacker.team
  );
  state.gameLog = [...state.gameLog, bothDownLog];

  // Jets d'armure pour ceux qui tombent
  if (attackerFalls) {
    state = armorAndInjuryOnAttacker(state, attacker, target, rng, true, injuries);
  }

  if (targetFalls) {
    // Mighty Blow de l'attaquant s'applique au jet d'armure/blessure de la cible
    state = armorAndInjuryWithMightyBlow(state, target, attacker, rng, injuries);
  }

  // Si l'attaquant avait le ballon et tombe, le perdre
  if (attacker.hasBall && attackerFalls) {
    state.players = state.players.map(p => (p.id === attacker.id ? { ...p, hasBall: false } : p));
    state.ball = { ...attacker.pos };
    // Note: bounceBall sera appelé par la fonction appelante
  }

  // Lot 3 « cerveau du coach » (bug trouvé par le bench) : la CIBLE qui
  // tombe sur Les Deux Plaqués perdait son ballon seulement si elle était
  // sortie du terrain… où le ballon la suivait (`ball` indéfini, porteur
  // KO en réserve avec `hasBall`). Un porteur mis au sol lâche le ballon
  // sur sa case, qu'il y reste ou non.
  const targetNow = state.players.find(p => p.id === target.id);
  if (targetFalls && targetNow?.hasBall) {
    state.players = state.players.map(p => (p.id === target.id ? { ...p, hasBall: false } : p));
    state.ball = { ...target.pos };
  }

  if (injuries && ((attacker.hasBall && attackerFalls) || (target.hasBall && targetFalls))) {
    return bounceBall(state, rng);
  }
  return state;
}

function stripBallOnPushBack(
  state: GameState,
  attacker: Player,
  target: Player,
): GameState {
  const attackerHasStripBall =
    attacker.skills.includes('strip-ball') ||
    attacker.skills.includes('strip_ball');
  const targetHasMonstrousMouth =
    target.skills.includes('monstrous-mouth') ||
    target.skills.includes('monstrous_mouth');
  if (attackerHasStripBall && target.hasBall && !targetHasMonstrousMouth) {
    const stripLog = createLogEntry(
      'action',
      `${attacker.name} utilise Strip Ball : ${target.name} lache le ballon !`,
      attacker.id,
      attacker.team,
      { skill: 'strip-ball' },
    );
    return {
      ...state,
      players: state.players.map(p =>
        p.id === target.id ? { ...p, hasBall: false } : p,
      ),
      ball: { ...target.pos },
      gameLog: [...state.gameLog, stripLog],
    };
  }
  return state;
}

export function standardPushDirections(
  state: GameState, pusher: Player, target: Player, ancestors?: InteractiveChainPush['ancestors'],
): Position[] {
  const square = (dir: Position) => ({ x: target.pos.x + dir.x, y: target.pos.y + dir.y });
  const directions = getPushDirections(pusher.pos, target.pos).filter(dir =>
    !state.players.some(player => ancestors?.has(player.id) && samePos(player.pos, square(dir))),
  );
  if (!directions.length) return [];
  const onPitch = (dir: Position) => inBounds(state, square(dir));
  const playable = directions.filter(onPitch);
  const free = playable.filter(dir => !isPositionOccupied(state, square(dir)));
  const crowd = directions.find(dir => !onPitch(dir));
  if (!free.length && crowd && (!isSeason2Rules(state.ruleset) || playable.length < 2)) {
    return [crowd];
  }
  return free.length ? free : playable;
}

function chooseStandardPush(
  state: GameState,
  pusher: Player,
  target: Player,
  { attacker, block, choices, ancestors }: InteractiveChainPush,
  chained: boolean,
): { state: GameState; direction?: Position } {
  const availableDirections = standardPushDirections(state, pusher, target, ancestors);
  if (!availableDirections.length) return { state };
  if (availableDirections.length === 1) return { state, direction: availableDirections[0] };
  const log = createLogEntry(
    'action', `${attacker.name} doit choisir la direction de poussée pour ${target.name}`,
    attacker.id, attacker.team,
  );
  state = { ...state, gameLog: [...state.gameLog, log] };
  const direction = choices.chooseDirection(state, {
    attackerId: attacker.id,
    targetId: target.id,
    availableDirections,
    blockResult: block.result,
    offensiveAssists: block.offensiveAssists,
    defensiveAssists: block.defensiveAssists,
    totalStrength: block.totalStrength,
    targetStrength: block.targetStrength,
  }, chained, [...(ancestors ?? [attacker.id]), target.id]);
  return { state, direction };
}

function resolveInteractivePush(
  state: GameState,
  attacker: Player,
  target: Player,
  block: BlockDiceResult,
  rng: RNG,
  choices: BlockPushChoices,
): GameState {
  const knockdown = block.result === 'POW' ||
    (block.result === 'STUMBLE' && !checkDodgeNegatesStumble(target, attacker, state));
  const skill = choosePushSkill(state, target, choices, attacker);
  const standFirm = skill?.kind === 'stand-firm';
  let crowdPlayer: Player | undefined;
  let ballOut: Position | undefined;
  let crowdTurnover = false;
  const interactive: InteractiveChainPush = {
    attacker, block, choices,
    ancestors: new Set([attacker.id]),
    recordCrowdPush(player, outside) {
      crowdPlayer = player;
      if (player.hasBall) ballOut = outside;
      crowdTurnover = player.team === state.currentPlayer &&
        (player.hasBall || !isSeason2Rules(state.ruleset));
    },
  };
  const log = (...args: Parameters<typeof createLogEntry>) => {
    state = { ...state, gameLog: [...state.gameLog, createLogEntry(...args)] };
  };
  let destination = target.pos;
  if (standFirm) {
    log('action', `${target.name} utilise Stand Firm : refuse d'etre pousse`, target.id, target.team,
      { skill: 'stand-firm' });
  } else {
    if (skill?.kind === 'sidestep') {
      destination = skill.square;
    } else {
      const standard = chooseStandardPush(state, attacker, target, interactive, false);
      state = standard.state;
      if (!standard.direction) return state;
      destination = { x: target.pos.x + standard.direction.x, y: target.pos.y + standard.direction.y };
    }
    state = applyChainPush(state, target.id, {
      x: destination.x - target.pos.x, y: destination.y - target.pos.y,
    }, rng, interactive);
  }

  const pushed = state.players.find(player => player.id === target.id && inBounds(state, player.pos));
  const moved = !pushed || !samePos(pushed.pos, target.pos);
  const victim = knockdown && pushed ? { ...pushed, stunned: true } : undefined;
  let strippedBall = false;
  if (moved && pushed) {
    log('action', `${target.name} repoussé vers (${destination.x}, ${destination.y}) par ${attacker.name}`,
      attacker.id, attacker.team);
  }
  if (victim) {
    state = { ...state, players: state.players.map(player => player.id === victim.id ? victim : player) };
    const detail = block.result === 'POW' ? ' (Défenseur Plaqué)' : '';
    log('action', `${target.name} est mis au sol par ${attacker.name}${detail}`, attacker.id, attacker.team);
    state = dropBallFromCurrentSquare(state, victim.id);
  } else if (pushed && (moved || (standFirm && isSeason2Rules(state.ruleset))) &&
    !hasSkill(pushed, 'sure-hands')) {
    const stripped = stripBallOnPushBack(state, attacker, pushed);
    strippedBall = stripped !== state;
    state = stripped;
  }

  state = checkTouchdowns(state, choices.reactions?.deferredScorer());
  const playContinues = state.gamePhase === 'playing';
  const frenzy = hasFrenzy(attacker);
  const fend = playContinues && moved && !state.hypnotizedPlayers?.includes(target.id) &&
    isFendActiveForFollowUp(state, attacker, target) && choices.chooseFend(state, target);
  if (fend) {
    log('action', `${target.name} utilise Fend : ${attacker.name} ne peut pas suivre`, target.id, target.team,
      { skill: 'fend' });
  } else if (playContinues && moved) {
    const follow = frenzy || choices.chooseFollowUp(state, {
      attackerId: attacker.id,
      targetId: target.id,
      targetNewPosition: destination,
      targetOldPosition: target.pos,
    });
    if (follow) {
      const moving = state.players.find(player => player.id === attacker.id);
      state = {
        ...state,
        players: state.players.map(player => player.id === attacker.id ? { ...player, pos: target.pos } : player),
        ball: moving?.hasBall ? { ...target.pos } : state.ball,
      };
      log('action', `${attacker.name} suit ${target.name} (${frenzy ? 'Frenzy' : 'follow-up'})`,
        attacker.id, attacker.team);
    } else {
      log('action', `${attacker.name} ne suit pas ${target.name}`, attacker.id, attacker.team);
    }
  }
  if (crowdPlayer) state = handleInjuryByCrowd(state, crowdPlayer, rng, choices.injuries);
  const secondBlock = playContinues && frenzy && !fend && !knockdown && pushed && !crowdTurnover &&
    !state.frenzySecondBlockTriggered?.includes(attacker.id);
  // Une blessure dans la chaîne peut précéder un plaquage ou un second blocage.
  if (state.pendingApothecary && (victim || secondBlock)) {
    const useApothecary = choices.chooseCrowdApothecary(state, state.pendingApothecary.team);
    state = applyApothecaryChoice(state, useApothecary, rng);
  }
  // La poursuite fixe les positions avant le jet d'armure et un éventuel rebond.
  if (victim) {
    state = armorAndInjuryWithMightyBlow(state, victim, attacker, rng, choices.injuries);
  }
  if (victim?.hasBall || strippedBall) state = bounceBall(state, rng);
  if (ballOut) state = throwInBall(state, ballOut, rng);
  if (crowdTurnover) state = { ...state, isTurnover: true };
  if (secondBlock) {
    state = settleLooseBall(state, rng);
    if (state.gamePhase === 'playing') {
      state = { ...state, pendingFrenzyBlock: { attackerId: attacker.id, targetId: target.id } };
    }
  }
  return checkTouchdowns(state, state.pendingApothecary ? choices.reactions?.deferredScorer() : undefined);
}

/**
 * Gère le résultat PUSH_BACK
 */
function handlePushBack(state: GameState, attacker: Player, target: Player, rng: RNG): GameState {
  const stripped = stripBallOnPushBack(state, attacker, target);
  if (stripped !== state) {
    // Le dispatcher historique fait rebondir la balle depuis la case de départ.
    target = { ...target, hasBall: false };
    state = bounceBall(stripped, rng);
  }

  // Stand Firm : la cible peut refuser d'etre poussee. Elle reste sur sa case,
  // l'attaquant ne fait pas de follow-up.
  if (isStandFirmActiveForBlock(state, attacker, target)) {
    const standFirmLog = createLogEntry(
      'action',
      `${target.name} utilise Stand Firm : refuse d'etre pousse`,
      target.id,
      target.team,
      { skill: 'stand-firm' },
    );
    return { ...state, gameLog: [...state.gameLog, standFirmLog] };
  }

  // La cible est repoussée d'une case - vérifier les directions disponibles
  const pushDirections = getPushDirections(attacker.pos, target.pos);
  let availableDirections: Position[] = [];
  let hasOutOfBounds = false;

  for (const pushDirection of pushDirections) {
    const newTargetPos = {
      x: target.pos.x + pushDirection.x,
      y: target.pos.y + pushDirection.y,
    };

    if (!inBounds(state, newTargetPos)) {
      hasOutOfBounds = true;
    } else {
      // Case libre ou occupée (chain push) — les deux sont des directions valides
      availableDirections.push(pushDirection);
    }
  }

  const freeDirections = availableDirections.filter(dir => !isPositionOccupied(state, {
    x: target.pos.x + dir.x, y: target.pos.y + dir.y,
  }));
  if (freeDirections.length) availableDirections = freeDirections;

  if (availableDirections.length === 0 && hasOutOfBounds) {
    // Surf! Le joueur est poussé dans la foule
    const surfLog = createLogEntry(
      'action',
      `${target.name} est poussé dans la foule par ${attacker.name} !`,
      attacker.id,
      attacker.team
    );
    state.gameLog = [...state.gameLog, surfLog];

    // Gérer le ballon si le joueur surfé le portait
    if (target.hasBall) {
      state.players = state.players.map(p =>
        p.id === target.id ? { ...p, hasBall: false } : p
      );
      state.ball = { ...target.pos };
      // Note: bounceBall sera appelé par la fonction appelante
    }

    // Fend : l'attaquant ne peut pas suivre (meme vers la case liberee par la
    // foule). Verifier AVANT d'appliquer la blessure (qui stun la cible).
    const fendActiveSurf = isFendActiveForFollowUp(state, attacker, target);

    // Blessure automatique par la foule (pas de jet d'armure, minimum KO)
    state = handleInjuryByCrowd(state, target, rng);

    if (fendActiveSurf) {
      const fendLog = createLogEntry(
        'action',
        `${target.name} utilise Fend : ${attacker.name} ne peut pas suivre`,
        target.id,
        target.team,
        { skill: 'fend' },
      );
      state.gameLog = [...state.gameLog, fendLog];
    } else {
      // L'attaquant peut suivre (follow-up) sur la case liberee
      state.players = state.players.map(p =>
        p.id === attacker.id ? { ...p, pos: target.pos } : p
      );
    }
  } else if (availableDirections.length === 0) {
    // Aucune direction disponible (toutes occupées, aucune hors limites) - ne pas pousser
    const noPushLog = createLogEntry(
      'action',
      `${target.name} ne peut pas être repoussé (toutes les directions bloquées)`,
      attacker.id,
      attacker.team
    );
    state.gameLog = [...state.gameLog, noPushLog];
  } else if (availableDirections.length === 1) {
    // Une seule direction disponible - pousser automatiquement (avec chain push)
    const pushDirection = availableDirections[0];
    const newTargetPos = {
      x: target.pos.x + pushDirection.x,
      y: target.pos.y + pushDirection.y,
    };

    // Fend : verifier avant la poussee (la cible doit etre debout)
    const fendActive = isFendActiveForFollowUp(state, attacker, target);
    // BB2020 : Frenzy donne EXACTEMENT un second bloc par action Block.
    // Si l'attaquant a deja consomme ce bonus dans la sequence en cours,
    // ne pas armer un nouveau pendingFrenzyBlock (sinon chaine infinie).
    const frenzyAlreadyConsumed =
      state.frenzySecondBlockTriggered?.includes(attacker.id) ?? false;
    const frenzyActive = hasFrenzy(attacker);

    state = applyChainPush(state, target.id, pushDirection, rng);

    // BB2020 LRB Fend : « This skill has no effect against the Frenzy skill. »
    // → Frenzy bypass Fend. Avant le fix, Fend bloquait Frenzy (l'inverse
    // de la regle officielle). Maintenant Frenzy a la priorite ; Fend
    // s'applique uniquement si l'attaquant n'a pas Frenzy active.
    if (frenzyActive) {
      // Frenzy : follow-up obligatoire + second bloc (priorite sur Fend)
      state.players = state.players.map(p =>
        p.id === attacker.id ? { ...p, pos: target.pos } : p
      );
      if (attacker.hasBall) state.ball = { ...target.pos };
      const frenzyFollowLog = createLogEntry(
        'action',
        `${attacker.name} suit ${target.name} (Frenzy — obligatoire, ignore Fend)`,
        attacker.id,
        attacker.team,
        { skill: 'frenzy' },
      );
      state.gameLog = [...state.gameLog, frenzyFollowLog];
      if (!frenzyAlreadyConsumed) state.pendingFrenzyBlock = {
        attackerId: attacker.id,
        targetId: target.id,
      };
    } else if (fendActive) {
      const fendLog = createLogEntry(
        'action',
        `${target.name} utilise Fend : ${attacker.name} ne peut pas suivre`,
        target.id,
        target.team,
        { skill: 'fend' },
      );
      state.gameLog = [...state.gameLog, fendLog];
    } else {
      // Follow-up is optional on PUSH_BACK — let the attacker choose
      state.pendingFollowUpChoice = {
        attackerId: attacker.id,
        targetId: target.id,
        targetNewPosition: newTargetPos,
        targetOldPosition: target.pos,
      };
    }

    const pushLog = createLogEntry(
      'action',
      `${target.name} repoussé vers (${newTargetPos.x}, ${newTargetPos.y})`,
      attacker.id,
      attacker.team
    );
    state.gameLog = [...state.gameLog, pushLog];
  } else {
    // Plusieurs directions disponibles - l'attaquant doit choisir
    state.pendingPushChoice = {
      attackerId: attacker.id,
      targetId: target.id,
      availableDirections,
      blockResult: 'PUSH_BACK',
      offensiveAssists: 0,
      defensiveAssists: 0,
      totalStrength: 3,
      targetStrength: 2,
    };
    // Frenzy : marquer le second bloc en attente pour après le choix de
    // direction + follow-up automatique. BB2020 : pas de troisième bloc
    // si le second a déjà été consommé dans la séquence en cours.
    const frenzyAlreadyConsumedMulti =
      state.frenzySecondBlockTriggered?.includes(attacker.id) ?? false;
    if (hasFrenzy(attacker) && !frenzyAlreadyConsumedMulti) {
      state.pendingFrenzyBlock = {
        attackerId: attacker.id,
        targetId: target.id,
      };
    }

    const choiceLog = createLogEntry(
      'action',
      `${attacker.name} doit choisir la direction de poussée pour ${target.name}`,
      attacker.id,
      attacker.team
    );
    state.gameLog = [...state.gameLog, choiceLog];
  }

  return state;
}

/**
 * Gère le résultat STUMBLE
 */
function handleStumble(state: GameState, attacker: Player, target: Player, rng: RNG): GameState {
  // Si la cible a Dodge (et l'attaquant n'a pas Tackle), c'est un Push Back
  if (checkDodgeNegatesStumble(target, attacker, state)) {
    return handlePushBack(state, attacker, target, rng);
  } else {
    // Sans Esquive, Bousculé se lit Défenseur Plaqué : Repoussé d'abord,
    // puis Plaqué sur la case d'arrivée (le défenseur tombe, PAS un
    // turnover). Poussé hors du terrain, il n'y a plus de case où le
    // plaquer : seule la Blessure par le Public s'applique.
    state.players = state.players.map(p => (p.id === target.id ? { ...p, stunned: true } : p));

    // Log de la mise au sol
    const stumbleDownLog = createLogEntry(
      'action',
      `${target.name} est mis au sol par ${attacker.name}`,
      attacker.id,
      attacker.team
    );
    state.gameLog = [...state.gameLog, stumbleDownLog];

    // Meme raison que dans `handlePow` : la prediction doit lire l'etat
    // POST-knockdown pour voir le meme Stand Firm que la poussee.
    const surfs = willBePushedOffPitch(state, attacker, target);

    // Jet d'armure + blessure avec Mighty Blow
    if (!surfs) {
      state = armorAndInjuryWithMightyBlow(state, target, attacker, rng);
    }

    // Gérer la poussée avec choix de direction
    let pushResult = handlePushWithChoice(state, attacker, target, 'STUMBLE', rng);

    // Si la cible avait le ballon, le perdre sur sa case d'arrivée
    if (target.hasBall) {
      pushResult = dropBallFromCurrentSquare(pushResult, target.id);
      // Note: bounceBall sera appelé par la fonction appelante
    }

    return pushResult;
  }
}

/**
 * Un Repoussé qui envoie la cible HORS du terrain la fait sortir avant
 * tout Plaquage : le livre applique le Repoussé D'ABORD, puis plaque la
 * cible « sur la case où elle se trouve à présent ». S'il n'y a plus de
 * case, il n'y a pas de Plaquage — seule la Blessure par le Public
 * s'applique.
 *
 * Sans ce test, `handlePow` / `handleStumble` roulaient l'armure et la
 * blessure du blocage AVANT la poussée, puis `handlePushWithChoice`
 * ajoutait la blessure par la foule : la cible encaissait DEUX jets de
 * blessure et pouvait « mourir » deux fois sur un seul blocage.
 */
function willBePushedOffPitch(
  state: GameState,
  attacker: Player,
  target: Player,
): boolean {
  // Stand Firm : la cible ne bouge pas, donc elle ne sort pas.
  const currentTarget = state.players.find(p => p.id === target.id) ?? target;
  if (isStandFirmActiveForBlock(state, attacker, currentTarget)) return false;

  const directions = getPushDirections(attacker.pos, target.pos);
  let hasOutOfBounds = false;
  for (const dir of directions) {
    const newPos = { x: target.pos.x + dir.x, y: target.pos.y + dir.y };
    if (inBounds(state, newPos)) return false;
    hasOutOfBounds = true;
  }
  return hasOutOfBounds;
}

/**
 * Lâche le ballon de la cible sur la case qu'elle occupe APRÈS la
 * poussée. Lire `target.pos` (capturé avant la poussée) laissait le
 * ballon sur la case de départ alors que `applyChainPush` avait déjà
 * fait suivre le porteur.
 */
function dropBallFromCurrentSquare(state: GameState, targetId: string): GameState {
  const moved = state.players.find(p => p.id === targetId);
  if (!moved || !moved.hasBall) return state;
  return {
    ...state,
    players: state.players.map(p => (p.id === targetId ? { ...p, hasBall: false } : p)),
    ball: { ...moved.pos },
  };
}

/**
 * Gère le résultat POW
 */
function handlePow(state: GameState, attacker: Player, target: Player, rng: RNG): GameState {
  // Défenseur Plaqué : on applique le Repoussé, PUIS la cible est plaquée
  // sur la case où elle se trouve à présent (le défenseur tombe, PAS un
  // turnover). Si la poussée la sort du terrain, il n'y a plus de case où
  // la plaquer : seule la Blessure par le Public s'applique.
  state.players = state.players.map(p => (p.id === target.id ? { ...p, stunned: true } : p));

  // Log de la mise au sol
  const powLog = createLogEntry(
    'action',
    `${target.name} est mis au sol par ${attacker.name} (Défenseur Plaqué)`,
    attacker.id,
    attacker.team
  );
  state.gameLog = [...state.gameLog, powLog];

  // APRES le passage a `stunned` : `handlePushWithChoice` evalue Stand Firm
  // sur la cible deja tombee, la prediction doit voir le meme etat sous
  // peine de diverger (et de reintroduire le double jet de blessure).
  const surfs = willBePushedOffPitch(state, attacker, target);

  // Jet d'armure + blessure avec Mighty Blow
  if (!surfs) {
    state = armorAndInjuryWithMightyBlow(state, target, attacker, rng);
  }

  // Gérer la poussée avec choix de direction
  let pushResult = handlePushWithChoice(state, attacker, target, 'POW', rng);

  // Si la cible avait le ballon, le perdre sur sa case d'arrivée
  if (target.hasBall) {
    pushResult = dropBallFromCurrentSquare(pushResult, target.id);
    // Note: bounceBall sera appelé par la fonction appelante
  }

  return pushResult;
}

