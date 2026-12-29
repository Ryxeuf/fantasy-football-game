/**
 * S27.8.15 — Module dedie a `handleBlock` (~200 lignes), le plus
 * gros handler de `block-action.ts`. Extrait pour ramener
 * `block-action.ts` sous la cible secondaire DoD `<= 400 lignes`.
 *
 * Le flux complet est preserve :
 *  - detection blitz pendant un mouvement (`canTeamBlitz`) vs blocage
 *    classique (`canBlock`).
 *  - Dump-off check : la cible peut interrompre le bloc avec une
 *    Passe Rapide (gate via `canDumpOff` + `getDumpOffReceivers`,
 *    pose `pendingDumpOff`).
 *  - Foul Appearance (1+) : annule le bloc sans turnover.
 *  - Calcul de force : assists offensifs/defensifs, modifiers ST de
 *    skills via `collectModifiers('on-block-attacker')` (Horns sur
 *    Blitz, Multiple Block en sequence).
 *  - Dauntless : tentative d'egalisation si en desavantage.
 *  - Resolution :
 *    - 1 de : roule immediatement et resout via `resolveBlockResult`.
 *    - >1 des : pose `pendingBlock` pour resolution differee par
 *      `handleBlockChoose`.
 *
 * Aucune dependance vers `block-action.ts` : `handleBlock` est appele
 * par `handleDumpOffChoose`, `handleMultiBlock`, `resolveFrenzyBlock`,
 * `resolveMultipleBlock` (tous restes dans `block-action.ts`) — la
 * dependance est unidirectionnelle, pas cyclique.
 */

import type { GameState, RNG } from '../core/types';
import {
  setPlayerAction,
  canTeamBlitz,
  getGfiCap,
  canUseTeamReroll,
} from '../core/game-state';
import { isAdjacent } from '../mechanics/movement';
import {
  canBlock,
  calculateOffensiveAssists,
  calculateDefensiveAssists,
  calculateBlockDiceCount,
  getBlockDiceChooser,
  resolveBlockResult,
  type BlockPushChoices,
} from '../mechanics/blocking';
import { canDumpOff, getDumpOffReceivers } from '../mechanics/dump-off';
import { resolveBlockReactions } from '../mechanics/block-reactions';
import { checkFoulAppearance } from '../mechanics/negative-traits';
import { checkDauntless } from '../mechanics/dauntless';
import { collectModifiers } from '../skills/skill-registry';
import { canSkillReroll, consumeOncePerMatchSkills } from '../skills/skill-bridge';
import { blockResultFromRoll, rollDie } from '../utils/dice';
import { rollBlockDiceManyWithNotification } from '../utils/dice-notifications';
import { createLogEntry } from '../utils/logging';
import { getWeatherModifiers } from '../mechanics/weather-effects';
import { movementRerollOffer } from './skill-choice';
import { applyRollFailure } from './failure-helpers';

/**
 * Gere une action de blocage (BLOCK ou Blitz pendant un mouvement).
 *
 * @param options.skipDumpOff Defini a true par `handleDumpOffChoose`
 *   apres resolution d'un dump-off pour eviter une boucle infinie.
 */
export function handleBlock(
  state: GameState,
  move: { type: 'BLOCK'; playerId: string; targetId: string },
  rng: RNG,
  options: { frenzy?: boolean; skipDumpOff?: boolean; rushPaid?: boolean; blockPushChoices?: BlockPushChoices } = {},
): GameState {
  const attacker = state.players.find((p) => p.id === move.playerId);
  let target = state.players.find((p) => p.id === move.targetId);

  if (!attacker || !target) return state;

  // Detecter un blitz pendant un mouvement : le joueur a deja bouge
  // et blitz un adversaire adjacent
  const playerAction = state.playerActions?.[move.playerId];
  const frenzyBlitz = options.frenzy && playerAction === 'BLITZ';
  const isBlitzDuringMove = frenzyBlitz ||
    playerAction === 'MOVE' && (state.declaredBlitzId === attacker.id || canTeamBlitz(state, attacker.team));

  if (options.frenzy) {
    // The continuation was validated and paid by resolveFrenzyBlock.
    if (attacker.stunned || target.stunned || attacker.team === target.team ||
        !isAdjacent(attacker.pos, target.pos)) return state;
  } else if (isBlitzDuringMove) {
    // Verifier manuellement les conditions du blitz-block (sans
    // canBlock qui exige pm > 0)
    const canRush = state.declaredBlitzId === attacker.id &&
      ((attacker.gfiUsed ?? 0) < getGfiCap(state, attacker) || options.rushPaid);
    if ((attacker.pm < 1 && !canRush) || attacker.stunned || target.stunned || attacker.team === target.team)
      return state;
    if (!isAdjacent(attacker.pos, target.pos)) return state;
  } else {
    // Verifier que le blocage est legal
    if (!canBlock(state, move.playerId, move.targetId)) return state;
  }

  // ─── Dump-off check ────────────────────────────────────────────────────
  // Si la cible possede le skill `dump-off` et a le ballon, elle peut
  // effectuer une Passe Rapide immediate avant que les des de bloc
  // soient lances. On interrompt le blocage en posant `pendingDumpOff`.
  // Le blocage reprend ensuite via `handleDumpOffChoose` (avec
  // `skipDumpOff: true`).
  const reactions = options.blockPushChoices?.reactions;
  if (!reactions && !options.skipDumpOff && canDumpOff(state, target)) {
    const receivers = getDumpOffReceivers(state, target);
    if (receivers.length > 0) {
      const dumpLog = createLogEntry(
        'info',
        `${target.name} peut tenter un Délestage (Dump-off) !`,
        target.id,
        target.team,
        { skill: 'dump-off' },
      );
      return {
        ...state,
        gameLog: [...state.gameLog, dumpLog],
        pendingDumpOff: {
          ...(options.frenzy ? { frenzy: true } : {}),
          attackerId: attacker.id,
          targetId: target.id,
          receiverOptions: receivers.map((r) => r.id),
          pendingBlockMove: {
            type: 'BLOCK',
            playerId: move.playerId,
            targetId: move.targetId,
          },
        },
      };
    }
  }

  // The declared blitz reserves one movement point for the block itself.
  // When regular movement is exhausted, pay it with a sprint on the
  // attacker's current square before resolving any block dice.
  if (!options.frenzy && !options.rushPaid && state.declaredBlitzId === attacker.id && attacker.pm <= 0) {
    const playerIndex = state.players.indexOf(attacker);
    const targetNumber = 2 - getWeatherModifiers(state.weatherCondition).gfiModifier;
    state = { ...state, players: state.players.map(p => p.id === attacker.id
      ? { ...p, gfiUsed: (p.gfiUsed ?? 0) + 1 } : p) };
    const attempt = () => {
      const diceRoll = rollDie(rng, 6, 'rush', attacker.id);
      const success = diceRoll >= targetNumber;
      state = { ...state,
        lastDiceResult: { type: 'gfi', playerId: attacker.id, playerName: attacker.name,
          diceRoll, targetNumber, success, modifiers: 0 },
        gameLog: [...state.gameLog, createLogEntry('dice', 'Sprint avant le blocage de Blitz',
          attacker.id, attacker.team, { diceRoll, targetNumber, success })] };
      return success;
    };
    let success = attempt();
    const autoReroll = !success && state.ruleset === 'season_2' && canSkillReroll(attacker, 'on-gfi', state);
    if (autoReroll) success = attempt();
    if (!success) {
      const offer = movementRerollOffer(state, attacker, rng, 'sure-feet');
      if (!autoReroll && (offer.skill || canUseTeamReroll(state, attacker.team))) {
        return { ...state, pendingReroll: { ...offer, rollType: 'gfi', playerId: attacker.id,
          team: attacker.team, targetNumber, modifiers: 0, playerIndex, blitzTargetId: target.id } };
      }
      return applyRollFailure(state, playerIndex, rng);
    }
  }

  // ─── Foul Appearance check ───────────────────────────────────────────
  // Rolled by the attacker before any block dice. On 1, the declared
  // action is wasted (no turnover) and the attacker's activation ends.
  const foulAppearanceCheck = checkFoulAppearance(
    state,
    attacker,
    target,
    rng,
    isBlitzDuringMove,
  );
  if (!foulAppearanceCheck.shouldContinueBlock) {
    return foulAppearanceCheck.newState;
  }
  let stateAfterFA = foulAppearanceCheck.newState;
  if (reactions) {
    stateAfterFA = resolveBlockReactions(stateAfterFA, attacker, target.id, rng, reactions);
    if (stateAfterFA.gamePhase !== 'playing') return stateAfterFA;
    target = stateAfterFA.players.find(player => player.id === move.targetId);
    if (!target) return stateAfterFA;
  }

  // Calculer les assists
  // Saison 2025 — « Fans en folie » (coup d'envoi 6) : le coach gagnant
  // obtient un Soutien Offensif supplementaire sur sa PREMIERE Action de
  // Blocage du Tour qui suit. Le bonus ne s'applique donc pas a un Blitz
  // (qui est une Action de Blitz) et est consomme des qu'il a servi.
  const cheeringFansTeamKey = attacker.team === 'A' ? 'teamA' : 'teamB';
  const cheeringFansBonus =
    !isBlitzDuringMove && (stateAfterFA.cheeringFansAssist?.[cheeringFansTeamKey] ?? false)
      ? 1
      : 0;
  const offensiveAssists =
    calculateOffensiveAssists(stateAfterFA, attacker, target) + cheeringFansBonus;
  const defensiveAssists = calculateDefensiveAssists(
    stateAfterFA,
    attacker,
    target,
  );

  // S27.7.3 — Modifiers ST de l'attaquant collectes via le registry :
  // Horns +1 ST (Blitz uniquement), Multiple Block -2 ST (sequence
  // active), futurs skills ST. Plus de hardcode dans la mecanique :
  // tout passe par `collectModifiers(..., 'on-block-attacker',
  // { state, opponent, isBlitz })`.
  const attackerSkillStMods = collectModifiers(attacker, 'on-block-attacker', {
    state: stateAfterFA,
    opponent: target,
    isBlitz: isBlitzDuringMove,
  });
  const attackerSkillStBonus = attackerSkillStMods.strengthModifier ?? 0;
  // BUG fix : consommer les star player rules « once-per-match » qui
  // contribuent au calcul de force du blocage (Casse-Os = Mighty Zug).
  // Avant le fix, `consumeOncePerMatchSkills` n'etait appele que sur
  // l'armor roll (mechanics/blocking.ts:205). Casse-Os donnait donc
  // un +1 ST a chaque blocage du match, contre la regle « une seule
  // fois ». Le bonus est consume meme si le bloc echoue (rule BB3 S3).
  const stateAfterCasseOs = attackerSkillStBonus !== 0
    ? consumeOncePerMatchSkills(stateAfterFA, attacker, 'on-block-attacker', {
        state: stateAfterFA,
        opponent: target,
        isBlitz: isBlitzDuringMove,
      })
    : stateAfterFA;

  // Forces de base avant Dauntless (penalite Multiple Block et bonus
  // Horns inclus via `attackerSkillStBonus`).
  const baseAttackerStrength =
    attacker.st + offensiveAssists + attackerSkillStBonus;
  const targetStrength = target.st + defensiveAssists;

  // ─── Dauntless check ───────────────────────────────────────────────────
  // Si l'attaquant a Dauntless et est en desavantage, il tente
  // d'egaliser la force.
  const dauntlessResult = checkDauntless(
    stateAfterCasseOs,
    attacker,
    target,
    baseAttackerStrength,
    targetStrength,
    rng,
    options.blockPushChoices?.proActionChecks,
  );
  const stateAfterDauntless = dauntlessResult.newState;
  const attackerStrength = dauntlessResult.newAttackerStrength;

  // Nombre de des et qui choisit
  const diceCount = calculateBlockDiceCount(attackerStrength, targetStrength);
  const chooser = getBlockDiceChooser(attackerStrength, targetStrength);

  // Enregistrer l'action — blitz consomme le compteur de blitz de
  // l'equipe
  let newState: GameState;
  if (isBlitzDuringMove) {
    newState = setPlayerAction(stateAfterDauntless, attacker.id, 'BLITZ');
    if (state.declaredBlitzId === attacker.id) {
      newState = { ...newState, declaredBlitzId: undefined,
        players: newState.players.map(p => p.id === attacker.id ? { ...p, pm: Math.max(0, p.pm - 1) } : p) };
    } else if (!frenzyBlitz) newState.teamBlitzCount = {
      ...newState.teamBlitzCount,
      [attacker.team]: (newState.teamBlitzCount[attacker.team] || 0) + 1,
    };
  } else {
    newState = setPlayerAction(stateAfterDauntless, attacker.id, 'BLOCK');
  }

  // Consommer le Soutien Offensif « Fans en folie » : il ne vaut que
  // pour cette premiere Action de Blocage.
  if (cheeringFansBonus > 0) {
    newState = {
      ...newState,
      cheeringFansAssist: {
        teamA: cheeringFansTeamKey === 'teamA' ? false : (newState.cheeringFansAssist?.teamA ?? false),
        teamB: cheeringFansTeamKey === 'teamB' ? false : (newState.cheeringFansAssist?.teamB ?? false),
      },
    };
  }

  // Preserve existing replay keys in the interruptible runner.
  const purpose = options.frenzy && !rng.rollDie ? 'frenzy-block' : 'block';
  const title = options.frenzy ? 'Frénésie · second blocage' : 'Blocage';
  const reroll = options.blockPushChoices?.rerollBlock;
  const blitz = Boolean(isBlitzDuringMove || state.declaredBlitzId === attacker.id);
  // Si un seul de, resoudre immediatement
  if (diceCount === 1) {
    // Single RNG call: derive both diceRoll and blockResult from same
    // value
    const original = rollDie(rng, 6, purpose, attacker.id);
    const change = reroll?.(newState, attacker, blitz, [blockResultFromRoll(original)]);
    if (change) newState = change.state;
    const diceRoll = change?.value || original;
    const blockResult = blockResultFromRoll(diceRoll);
    const blockDiceResult = {
      type: 'block' as const,
      playerId: attacker.id,
      targetId: target.id,
      diceRoll,
      result: blockResult,
      offensiveAssists,
      defensiveAssists,
      totalStrength: attackerStrength,
      targetStrength,
    };

    // Log du resultat de blocage
    const blockLogEntry = createLogEntry(
      'dice',
      `${title}: ${diceRoll} → ${blockResult}`,
      attacker.id,
      attacker.team,
      { diceRoll, result: blockResult, offensiveAssists, defensiveAssists },
    );
    newState.gameLog = [...newState.gameLog, blockLogEntry];

    return resolveBlockResult(newState, blockDiceResult, rng, options.blockPushChoices);
  } else {
    // Plusieurs des : enregistrer un choix en attente
    const options = rollBlockDiceManyWithNotification(
      rng,
      diceCount,
      attacker.name,
      attacker.id,
      purpose,
    );

    const change = reroll?.(newState, attacker, blitz, options);
    if (change) {
      newState = change.state;
      if (change.value) options[change.index] = blockResultFromRoll(change.value);
    }

    // Log des des lances (on logge les resultats faute des valeurs
    // brutes)
    const blockLogEntry = createLogEntry(
      'dice',
      `${title}: ${options.join(', ')} (${diceCount} dés)`,
      attacker.id,
      attacker.team,
      { results: options, diceCount, offensiveAssists, defensiveAssists },
    );
    newState.gameLog = [...newState.gameLog, blockLogEntry];

    return {
      ...newState,
      pendingBlock: {
        ...(frenzyBlitz || state.declaredBlitzId === attacker.id ? { blitzCostPaid: true } : {}),
        attackerId: attacker.id,
        targetId: target.id,
        options,
        chooser,
        offensiveAssists,
        defensiveAssists,
        totalStrength: attackerStrength,
        targetStrength,
      },
    };
  }
}

