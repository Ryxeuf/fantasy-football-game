/**
 * S27.8.11 — Module dedie a `getLegalMoves` et son helper local
 * `getAdjacentOpponents` (variante privee, plus permissive que celle
 * de `mechanics/movement`). Extrait depuis `actions/actions.ts` pour
 * reduire le monolithique vers la cible DoD `actions.ts <= 600 lignes`.
 *
 * Aucune dependance vers `actions.ts` : tous les helpers proviennent
 * de `mechanics/*` ou `core/*`. Aucune mutation du `GameState`.
 *
 * NOTE : la version locale de `getAdjacentOpponents` ne filtre pas les
 * joueurs hypnotises ni les Titchy contrairement a celle exportee
 * depuis `mechanics/movement.ts`. Ce comportement est preserve a
 * l'identique pour eviter toute regression dans `getLegalMoves`.
 */

import { GameState, Move, Player, Position, TeamId } from '../core/types';
import { hasSkill } from '../skills/skill-effects';
import { inBounds, isAdjacent } from '../mechanics/movement';
import { canBlock, canBlitz } from '../mechanics/blocking';
import {
  hasPlayerActed,
  canPlayerMove,
  canPlayerContinueMoving,
  shouldAutoEndTurn,
  canTeamBlitz,
  getGfiCap,
  canPlayerStandUp,
  getPlayerAction,
} from '../core/game-state';
import { getPassRange, canAttemptPassForRange } from '../mechanics/passing';
import { canThrowTeamMate, getThrowRange } from '../mechanics/throw-team-mate';
import { canHypnoticGaze } from '../mechanics/hypnotic-gaze';
import { canProjectileVomit } from '../mechanics/projectile-vomit';
import { canStab } from '../mechanics/stab';
import { canChomp, hasMonstrousMouth, isChomped } from '../mechanics/chomp';
import { canChainsaw } from '../mechanics/chainsaw';
import { canInstablePerformAction } from '../mechanics/negative-traits';
import {
  canLeap as playerCanLeap,
  getLegalLeapDestinations,
} from '../mechanics/leap';

/**
 * Trouve tous les adversaires adjacents a une position.
 *
 * Variante locale a `getLegalMoves` : ne filtre que les joueurs
 * `stunned`. Contrairement a `mechanics/movement#getAdjacentOpponents`
 * elle n'exclut PAS les hypnotises ni les `titchy`.
 *
 * @param state - Etat du jeu
 * @param position - Position de reference
 * @param team - Equipe du joueur (pour identifier les adversaires)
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
    const opponent = state.players.find(
      p => p.team !== team && p.pos.x === checkPos.x && p.pos.y === checkPos.y && !p.stunned
    );
    if (opponent) {
      opponents.push(opponent);
    }
  }

  return opponents;
}

/**
 * Obtient tous les mouvements legaux pour l'etat actuel.
 *
 * @param state - Etat du jeu
 * @returns Liste des mouvements possibles
 */
export function getLegalMoves(state: GameState): Move[] {
  const moves: Move[] = [{ type: 'END_TURN' }];
  const team = state.currentPlayer;

  // Si le match est terminé, aucune action possible
  if (state.gamePhase === 'ended') {
    return [];
  }

  // Vérifier que state.players existe
  if (!state.players || !Array.isArray(state.players)) {
    return moves;
  }

  // Si un pendingKickoffEvent est en attente, seules les actions kickoff sont possibles
  if (state.pendingKickoffEvent) {
    switch (state.pendingKickoffEvent.type) {
      case 'solid-defence':
        return [{ type: 'KICKOFF_SOLID_DEFENCE', positions: [] } as Move];
      case 'high-kick':
        return [{ type: 'KICKOFF_HIGH_KICK', playerId: null } as Move];
      case 'quick-snap':
        return [{ type: 'KICKOFF_QUICK_SNAP', moves: [] } as Move];
      case 'blitz':
        return [{ type: 'KICKOFF_BLITZ_RESOLVE' } as Move];
    }
  }

  // Si un pendingApothecary est en attente, seul le choix d'apothecaire est possible
  if (state.pendingApothecary) {
    return [
      { type: 'APOTHECARY_CHOOSE', useApothecary: true } as Move,
      { type: 'APOTHECARY_CHOOSE', useApothecary: false } as Move,
    ];
  }

  // Si un pendingReroll est en attente, seules les relances sont possibles
  if (state.pendingReroll) {
    return [
      { type: 'REROLL_CHOOSE', useReroll: true } as Move,
      { type: 'REROLL_CHOOSE', useReroll: false } as Move,
    ];
  }

  // Lot 1 « match complet » — un CHOIX en attente ferme la liste : seuls
  // les coups qui le résolvent sont légaux. Avant, `getLegalMoves` ne
  // générait jamais BLOCK_CHOOSE / PUSH_CHOOSE / FOLLOW_UP_CHOOSE /
  // DUMP_OFF_CHOOSE : l'IA ne pouvait pas résoudre un blocage à 2-3 dés
  // (85 % des blocages d'un match IA contre IA restaient en attente et
  // étaient effacés par END_TURN).
  const pendingChoiceMoves = getPendingChoiceMoves(state);
  if (pendingChoiceMoves) return pendingChoiceMoves;

  // Si c'est un turnover, seul END_TURN est possible
  if (state.isTurnover) {
    return moves;
  }

  // Si tous les joueurs de l'équipe ont agi ou ne peuvent plus agir, seul END_TURN est possible
  if (shouldAutoEndTurn(state)) {
    return moves;
  }

  // Lot 1 « match complet » — ACTIVATION CONTIGUË : tant qu'un joueur a
  // une activation ouverte (déplacement ou blitz entamé, PM restants),
  // seuls ses coups sont légaux. Avant, les coups d'une case de plusieurs
  // joueurs s'entremêlaient, ce qu'aucune règle n'autorise et qu'aucun
  // plateau ne peut rejouer.
  const openActivation = findOpenActivation(state);
  // Saison 2025 — « Charge » (10) : seuls les joueurs désignés sont
  // activables pendant le tour de blitz de coup d'envoi.
  const blitzAllowed =
    state.kickoffBlitzTurn && state.kickoffBlitzPlayerIds && state.kickoffBlitzPlayerIds.length > 0
      ? new Set(state.kickoffBlitzPlayerIds)
      : null;
  const candidates = (openActivation
    ? state.players.filter(p => p.id === openActivation.id)
    : state.players.filter(p => p.team === team)
  ).filter(p => !blitzAllowed || blitzAllowed.has(p.id));
  const myPlayers = candidates.filter(
    p => canPlayerMove(state, p.id) || canPlayerContinueMoving(state, p.id)
  );

  // Se relever (Prone) — uniquement hors activation ouverte.
  if (!openActivation) {
    for (const p of candidates) {
      if (canPlayerStandUp(state, p.id)) {
        moves.push({ type: 'STAND_UP', playerId: p.id });
      }
    }
  }
  const occ = new Map<string, Player>();
  state.players.forEach(p => occ.set(`${p.pos.x},${p.pos.y}`, p));

  // Sprint Perf : hoist hors de la boucle des invariants par joueur.
  // `dirs` etait recree 11x/appel, `allOpponents` filtrait 22 joueurs
  // a chaque iteration de blitz (`myPlayers.length * 8 = ~80 scans` au
  // pire), et `activeTeammates` etait re-filtre 4 fois par joueur (PASS,
  // HANDOFF, TTM, etc.). Tous sont independants de `p` (sauf
  // `id !== p.id` ajoute en filtre rapide a l'usage).
  const DIRS = [
    { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
    { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 },
  ];
  const allOpponentsStanding = state.players.filter(
    opp => opp.team !== team && !opp.stunned
  );
  const activeTeammates = state.players.filter(
    t => t.team === team && !t.stunned && t.state === 'active'
  );
  const groundedOpponents = state.players.filter(
    opp => opp.team !== team && opp.stunned
  );

  for (const p of myPlayers) {
    // Grande Gueule : un joueur Croqué ne quitte pas sa case.
    const pinned = isChomped(state, p);
    for (const d of pinned ? [] : DIRS) {
      const to = { x: p.pos.x + d.x, y: p.pos.y + d.y };
      if (!inBounds(state, to)) continue;
      if (occ.has(`${to.x},${to.y}`)) continue; // pas de chevauchement
      moves.push({ type: 'MOVE', playerId: p.id, to });
    }

    // Actions de Saut (LEAP / Pogo Stick) — 2 cases de mouvement, test d'AG,
    // ignore les zones de tacle au depart.
    // MVP: on exige p.pm >= 2 (pas de leap-via-GFI pour l'instant).
    if (!pinned && playerCanLeap(p) && p.pm >= 2) {
      const leapDests = getLegalLeapDestinations(state, p.pos);
      for (const to of leapDests) {
        moves.push({ type: 'LEAP', playerId: p.id, to });
      }
    }

    // Actions de blocage — BB 2025 : un BLOCK ne peut être déclaré qu'en
    // début d'activation du joueur (avant tout mouvement). Si le joueur
    // a déjà bougé ce tour, il faut passer par un BLITZ. Cette contrainte
    // est encodée via `playerAction` : si l'activation a déjà enregistré
    // une action (MOVE typiquement), un BLOCK simple n'est plus légal.
    const playerAction = state.playerActions?.[p.id];
    const adjacentOpponents = getAdjacentOpponents(state, p.pos, p.team);
    // Pendant « Charge », une Action de Blocage simple n'est pas permise
    // (le dispatcher la refuse) : ne pas la proposer.
    if (!playerAction && !state.kickoffBlitzTurn) {
      for (const opponent of adjacentOpponents) {
        if (canBlock(state, p.id, opponent.id)) {
          moves.push({ type: 'BLOCK', playerId: p.id, targetId: opponent.id });
        }
      }
    }

    // Blitz au contact : un joueur qui a commencé à se déplacer peut bloquer
    // un adversaire adjacent si l'équipe peut encore blitzer
    if (playerAction === 'MOVE' && (state.declaredBlitzId === p.id || canTeamBlitz(state, p.team)) &&
        (p.pm > 0 || (state.declaredBlitzId === p.id && (p.gfiUsed ?? 0) < getGfiCap(state, p)))) {
      for (const opponent of adjacentOpponents) {
        // Éviter les doublons si canBlock a déjà ajouté ce BLOCK
        const alreadyHasBlock = moves.some(
          m => m.type === 'BLOCK' && m.playerId === p.id && m.targetId === opponent.id
        );
        if (!alreadyHasBlock && !opponent.stunned && opponent.team !== p.team) {
          moves.push({ type: 'BLOCK', playerId: p.id, targetId: opponent.id });
        }
      }
    }

    // Actions de blitz (mouvement + blocage atomique, pour les joueurs pas encore déplacés)
    if (!playerAction && !pinned) {
      for (const d of DIRS) {
        const to = { x: p.pos.x + d.x, y: p.pos.y + d.y };
        if (!inBounds(state, to)) continue;
        if (occ.has(`${to.x},${to.y}`)) continue;

        for (const opponent of allOpponentsStanding) {
          if (canBlitz(state, p.id, to, opponent.id)) {
            moves.push({ type: 'BLITZ', playerId: p.id, to, targetId: opponent.id });
          }
        }
      }
    }

    // Actions de passe (PASS) - le joueur doit avoir le ballon et pas encore agi
    // Passes interdites pendant le tour de blitz kickoff
    // Instable: prohibition — le joueur ne peut pas declarer d'action de passe
    if (p.hasBall && !hasPlayerActed(state, p.id) && !state.kickoffBlitzTurn && canInstablePerformAction(p, 'PASS')) {
      for (const target of activeTeammates) {
        if (target.id === p.id) continue;
        const range = getPassRange(p.pos, target.pos);
        if (canAttemptPassForRange(p, range)) {
          moves.push({ type: 'PASS', playerId: p.id, targetId: target.id });
        }
      }
    }

    // Actions de remise (HANDOFF) - le joueur doit avoir le ballon, cible adjacente
    // Remises interdites pendant le tour de blitz kickoff
    // Instable: prohibition — le joueur ne peut pas declarer d'action de remise
    if (p.hasBall && !hasPlayerActed(state, p.id) && !state.kickoffBlitzTurn && canInstablePerformAction(p, 'HANDOFF')) {
      for (const target of activeTeammates) {
        if (target.id === p.id) continue;
        if (isAdjacent(p.pos, target.pos)) {
          moves.push({ type: 'HANDOFF', playerId: p.id, targetId: target.id });
        }
      }
    }

    // Actions de faute (FOUL) - sur un joueur au sol, max 1 par tour.
    // Interdit pendant kickoffBlitzTurn (regle BB2020 : blitz kickoff
    // = move + block uniquement). Cf. audit 2026-05-19 bug H1.
    if (
      !hasPlayerActed(state, p.id) &&
      !state.kickoffBlitzTurn &&
      ((state.teamFoulCount && state.teamFoulCount[team]) || 0) === 0
    ) {
      for (const target of groundedOpponents) {
        if (isAdjacent(p.pos, target.pos)) {
          moves.push({ type: 'FOUL', playerId: p.id, targetId: target.id });
        }
      }
    }

    // Actions de Lancer de Coéquipier (THROW_TEAM_MATE)
    // Instable: prohibition — le joueur ne peut pas declarer d'action de lancer de coequipier
    if (!hasPlayerActed(state, p.id) && hasSkill(p, 'throw-team-mate') && canInstablePerformAction(p, 'THROW_TEAM_MATE')) {
      // Chercher les coéquipiers adjacents avec Right Stuff
      const throwableTeammates = state.players.filter(
        t => t.team === team && t.id !== p.id && canThrowTeamMate(state, p, t)
      );
      for (const thrown of throwableTeammates) {
        // Générer les positions cibles dans la portée Long Pass max (distance ≤ 10)
        for (let dx = -10; dx <= 10; dx++) {
          for (let dy = -10; dy <= 10; dy++) {
            const targetPos = { x: p.pos.x + dx, y: p.pos.y + dy };
            if (!inBounds(state, targetPos)) continue;
            if (dx === 0 && dy === 0) continue;
            const range = getThrowRange(p.pos, targetPos);
            if (!range) continue;
            moves.push({
              type: 'THROW_TEAM_MATE',
              playerId: p.id,
              thrownPlayerId: thrown.id,
              targetPos,
            });
          }
        }
      }
    }

    // Actions de Regard Hypnotique (HYPNOTIC_GAZE)
    if (!hasPlayerActed(state, p.id) && hasSkill(p, 'hypnotic-gaze')) {
      const adjacentOpponents = state.players.filter(
        opp => opp.team !== team && canHypnoticGaze(state, p, opp)
      );
      for (const target of adjacentOpponents) {
        moves.push({ type: 'HYPNOTIC_GAZE', playerId: p.id, targetId: target.id });
      }
    }

    // Actions de Vomissement Projectile (PROJECTILE_VOMIT)
    if (!hasPlayerActed(state, p.id) && hasSkill(p, 'projectile-vomit')) {
      const adjacentOpponents = state.players.filter(
        opp => opp.team !== team && canProjectileVomit(state, p, opp)
      );
      for (const target of adjacentOpponents) {
        moves.push({ type: 'PROJECTILE_VOMIT', playerId: p.id, targetId: target.id });
      }
    }

    // Actions de Poignard (STAB)
    if (!hasPlayerActed(state, p.id) && hasSkill(p, 'stab')) {
      const adjacentOpponents = state.players.filter(
        opp => opp.team !== team && canStab(state, p, opp)
      );
      for (const target of adjacentOpponents) {
        moves.push({ type: 'STAB', playerId: p.id, targetId: target.id });
      }
    }

    // Croquement (Grande Gueule) : à l'activation, ou à la place du Blocage
    // d'un Blitz après un Mouvement (mêmes conditions que le blitz au contact).
    if (hasMonstrousMouth(p)) {
      const asBlitzBlock =
        playerAction === 'MOVE' && canTeamBlitz(state, p.team) && p.pm > 0;
      const asActivation = !playerAction && !state.kickoffBlitzTurn;
      if (asBlitzBlock || asActivation) {
        for (const opponent of adjacentOpponents) {
          if (canChomp(state, p, opponent)) {
            moves.push({ type: 'CHOMP', playerId: p.id, targetId: opponent.id });
          }
        }
      }
    }

    // Actions de Tronçonneuse (CHAINSAW)
    if (!hasPlayerActed(state, p.id) && hasSkill(p, 'chainsaw')) {
      const adjacentOpponents = state.players.filter(
        opp => opp.team !== team && canChainsaw(state, p, opp)
      );
      for (const target of adjacentOpponents) {
        moves.push({ type: 'CHAINSAW', playerId: p.id, targetId: target.id });
      }
    }

    // END_PLAYER_TURN : permet d'arrêter l'activation d'un joueur en cours
    const pAction = state.playerActions?.[p.id];
    if (pAction === 'MOVE' || pAction === 'BLITZ') {
      moves.push({ type: 'END_PLAYER_TURN', playerId: p.id });
    }
  }
  if (state.secureBallPlayerId) {
    return moves.filter(m => m.type === 'END_TURN' ||
      ((m.type === 'MOVE' || m.type === 'END_PLAYER_TURN') && m.playerId === state.secureBallPlayerId));
  }
  return moves;
}

/**
 * Lot 1 « match complet » — joueur dont l'activation est OUVERTE : action
 * MOVE ou BLITZ enregistrée et encore des PM (ou GFI) disponibles.
 * `handleEndPlayerTurn` met PM à 0 et gfiUsed à 2 : l'activation est alors
 * close et la main revient aux autres joueurs.
 */
function findOpenActivation(state: GameState): Player | undefined {
  return state.players.find(p => {
    if (p.team !== state.currentPlayer) return false;
    const action = getPlayerAction(state, p.id);
    if (action !== 'MOVE' && action !== 'BLITZ') return false;
    return canPlayerContinueMoving(state, p.id);
  });
}

/**
 * Lot 1 « match complet » — coups de résolution d'un choix en attente.
 * Retourne `null` quand aucun choix n'est en attente.
 */
function getPendingChoiceMoves(state: GameState): Move[] | null {
  if (state.pendingBlock) {
    const { attackerId, targetId, options } = state.pendingBlock;
    const unique = Array.from(new Set(options));
    return unique.map(result => ({
      type: 'BLOCK_CHOOSE' as const,
      playerId: attackerId,
      targetId,
      result,
    }));
  }
  if (state.pendingPushChoice) {
    const { attackerId, targetId, availableDirections } = state.pendingPushChoice;
    return availableDirections.map(direction => ({
      type: 'PUSH_CHOOSE' as const,
      playerId: attackerId,
      targetId,
      direction,
    }));
  }
  if (state.pendingFollowUpChoice) {
    const { attackerId, targetId } = state.pendingFollowUpChoice;
    return [
      { type: 'FOLLOW_UP_CHOOSE', playerId: attackerId, targetId, followUp: true },
      { type: 'FOLLOW_UP_CHOOSE', playerId: attackerId, targetId, followUp: false },
    ];
  }
  if (state.pendingDumpOff) {
    const { targetId, receiverOptions } = state.pendingDumpOff;
    return [
      ...receiverOptions.map(receiverId => ({
        type: 'DUMP_OFF_CHOOSE' as const,
        passerId: targetId,
        receiverId,
      })),
      { type: 'DUMP_OFF_CHOOSE', passerId: targetId, receiverId: null },
    ];
  }
  if (state.pendingOnTheBall) {
    return [{ type: 'ON_THE_BALL_DECLINE' }];
  }
  return null;
}
