import { onEngineMatchEnded } from "../services/engine-sheet-hook";
import { engineVersion, type Frame } from "./engine-journal";
import { matchAmbiance } from "./match-ambiance";
import { recordDice } from "./roll-sequence";
import { actingCoach, finishTurnover, resolveAsync } from "./async-resolution";
import { prisma } from "../prisma";
import { getLegalMoves, applyMove, makeRNG, isMatchEnded } from "@bb/game-engine";
import type { Move, Position, ExtendedGameState } from "@bb/game-engine";
import { getUserTeamSide } from "./turn-ownership";
import { persistMatchSPP, loadLeagueSPPContext } from "./spp-tracking";
import { persistPlayerDeaths } from "./player-death";
import { persistPermanentInjuries } from "./permanent-injuries";
import { broadcastGameState, broadcastMatchEnd } from "./game-broadcast";
import { updateEloAfterMatch } from "./elo-update";
import { sendTurnPush } from "./push-notifications";
import { isUserConnectedToMatch } from "./connected-users";
import { handleTurnTimerAfterMove } from "./turn-timer-orchestrator";
import { FULL_RULES } from "@bb/game-engine";
import { scheduleAILoop } from "./ai-loop";
import { runAISetupIfNeeded } from "./ai-setup";
import { runAIKickoffIfNeeded } from "./ai-kickoff";
import { isDeepStrictEqual } from "node:util";
import {
  lockActiveMatch,
  revisionOf,
  type CommandMetadata,
} from "./match-command";
import { computeDeadline } from "./async-match";
import { serverLog } from "../utils/server-log";

function mayContinueRoute(
  before: ExtendedGameState, next: ExtendedGameState, id: string, to: Position,
) {
  const player = next.players.find(p => p.id === id);
  return next.currentPlayer === before.currentPlayer && next.turn === before.turn &&
    next.half === before.half && !next.isTurnover && next.gamePhase === "playing" &&
    !next.preMatch && !Object.entries(next).some(([k, v]) =>
      (k === "asyncDecision" || k.startsWith("pending")) && v) &&
    player && !player.stunned && player.pos.x === to.x && player.pos.y === to.y &&
    next.playerActions?.[id] === "MOVE" && !isMatchEnded(next);
}

export interface MoveResult {
  success: true;
  gameState: ExtendedGameState;
  isMyTurn: boolean;
  moveCount: number;
}

export interface MoveError {
  success: false;
  error: string;
  code:
    | "INVALID_COMMAND"
    | "STALE_REVISION"
    | "VERSION_MISMATCH"
    | "REQUEST_CONFLICT"
    | "NOT_FOUND"
    | "INVALID_STATUS"
    | "NOT_PLAYER"
    | "NO_STATE"
    | "NOT_YOUR_TURN"
    | "ENGINE_ERROR";
}

/**
 * Process a game move for a given match and user.
 * Shared by both the REST endpoint and the WebSocket handler.
 */
export async function processMove(
  matchId: string,
  userId: string,
  move: Move,
  command: CommandMetadata = {},
  route?: Position[],
): Promise<MoveResult | MoveError> {
  const { requestId, expectedRevision } = command;
  if (route && (!requestId || expectedRevision === undefined || move.type !== "MOVE" ||
      route.length < 2 || route.length > 16 || !isDeepStrictEqual(move.to, route[0]))) {
    return { success: false, code: "INVALID_COMMAND", error: "Trajet invalide." };
  }
  if (
    (requestId !== undefined || expectedRevision !== undefined) &&
    (typeof requestId !== "string" ||
      !requestId.trim() ||
      requestId.length > 128 ||
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0)
  ) {
    return {
      success: false,
      code: "INVALID_COMMAND",
      error: "Identifiant ou révision invalide.",
    };
  }
  type AfterCommit = () => Promise<MoveResult>;
  const result = await prisma.$transaction(
    async (tx: any): Promise<MoveResult | MoveError | AfterCommit> => {
      await lockActiveMatch(tx, matchId);
      // Load the match with turns
      const match = await tx.match.findUnique({
        where: { id: matchId },
        include: { turns: { orderBy: { number: "asc" } } },
      });

      if (!match) {
        return {
          success: false,
          error: "Partie introuvable",
          code: "NOT_FOUND",
        };
      }

      // Determine player's team side (A or B)
      const userTeamSide = await getUserTeamSide(tx, matchId, userId);
      if (!userTeamSide) {
        return {
          success: false,
          error: "Vous n'etes pas un joueur de cette partie",
          code: "NOT_PLAYER",
        };
      }

      if (requestId !== undefined) {
        const receipt = match.turns.find(
          (t: any) =>
            t.payload?.requestId === requestId && t.payload.userId === userId,
        )?.payload;
        if (receipt) {
          if (
            receipt.expectedRevision !== expectedRevision ||
            !isDeepStrictEqual(receipt.route, route) ||
            !isDeepStrictEqual(receipt.route ? receipt.originalMove : receipt.move, move)
          ) {
            return {
              success: false,
              code: "REQUEST_CONFLICT",
              error: "Identifiant déjà utilisé pour un autre coup.",
            };
          }
          return {
            success: true,
            gameState: receipt.gameState,
            isMyTurn: actingCoach(receipt.gameState) === userTeamSide,
            moveCount: receipt.moveCount,
          };
        }
      }
      if (match.status !== "active") {
        return {
          success: false,
          error: `Statut invalide: ${match.status}. Le match doit etre actif.`,
          code: "INVALID_STATUS",
        };
      }

      // Get the last game state from turns
      const lastTurnWithState = [...match.turns]
        .reverse()
        .find((t: any) => t.payload?.gameState);
      if (!lastTurnWithState) {
        return {
          success: false,
          error: "Etat de jeu introuvable",
          code: "NO_STATE",
        };
      }

      let gameState = (lastTurnWithState as any).payload.gameState;
      if (typeof gameState === "string") {
        gameState = JSON.parse(gameState);
      }

      const revision = revisionOf(gameState);
      if (expectedRevision !== undefined && expectedRevision !== revision) {
        return {
          success: false,
          code: "STALE_REVISION",
          error: "La partie a évolué. Actualisez le plateau.",
        };
      }

      if (match.mode === "async" && gameState.preMatch) {
        return {
          success: false,
          code: "INVALID_STATUS",
          error: "Terminez le placement et le coup d’envoi avant de jouer.",
        };
      }

      // Verify it's this player's turn
      if (actingCoach(gameState) !== userTeamSide) {
        return {
          success: false,
          error: `Ce n'est pas votre tour. C'est au tour de l'equipe ${actingCoach(gameState)}.`,
          code: "NOT_YOUR_TURN",
        };
      }

      // Track previous player for turn timer logic
      const prevPlayer = gameState.currentPlayer;

      // Deterministic RNG seeded by move count
      const initialCount = match.turns.filter(
        (t: any) => t.payload?.type === "gameplay-move",
      ).length;
      const ambiance = matchAmbiance(match.turns);
      const turnNumber = (match.turns.at(-1)?.number ?? 0) + 1;
      const rows = [];
      let newState: ExtendedGameState = gameState;
      let step: Move = move;
      for (let index = 0; index < (route?.length ?? 1); index++) {
        const revision = revisionOf(gameState);
        if (route && move.type === "MOVE") {
          const to = route[index];
          if (!getLegalMoves(gameState).some(m => m.type === "MOVE" &&
              m.playerId === move.playerId && m.to.x === to.x && m.to.y === to.y)) {
            if (index) break;
            return { success: false, code: "ENGINE_ERROR", error: "Trajet illégal." };
          }
          step = { type: "MOVE", playerId: move.playerId, to };
        }
        const source = makeRNG(`${match.seed}-move-${initialCount + index}`);

        const frame: Frame = {
          engineVersion, revision, actor: userTeamSide,
          ruleset: gameState.ruleset ?? "season_3",
          mode: match.mode !== "async" ? "direct"
            : match.aiOpponent || gameState.preMatch ? "direct-turnover" : "async",
          draws: [],
        };
        const rng: typeof source = () => {
          const value = source();
          frame.draws.push(value);
          return value;
        };
        const recordedDice = recordDice(rng);
        // Apply the move
        let metadata: object = {};

        try {
          if (frame.mode === "async") {
            const resolved = resolveAsync(gameState, step, userTeamSide, rng, revision,
              index ? revision : expectedRevision, index ? undefined : (lastTurnWithState as any).payload.resolutionReplay);
            newState = resolved.state;
            metadata = resolved.metadata;
          } else {
            newState = applyMove(gameState, step, rng) as ExtendedGameState;
          }
          if (match.mode === "async") newState = finishTurnover(newState, rng);
        } catch (e: unknown) {
          if (!index && e instanceof Error && e.name === "ResolutionIntegrityError" &&
              "code" in e && e.code === "version-mismatch") {
            return { success: false, code: "VERSION_MISMATCH",
              error: "Version du moteur incompatible avec la décision en attente. Partie conservée, contactez un administrateur." };
          }
          const message = e instanceof Error ? e.message : "Erreur moteur de jeu";
          if (!index) return { success: false, error: message, code: "ENGINE_ERROR" };
          throw e;
        }

        newState = {
          ...newState,
          ...ambiance,
          commandRevision: revision + 1,
        } as ExtendedGameState;
        rows.push({
          matchId,
          number: turnNumber + index,
          payload: {
            type: "gameplay-move",
            userId,
            move: step,
            frame,
            ...metadata,
            ...(recordedDice.length ? { recordedDice } : {}),
            gameState: newState,
            timestamp: new Date().toISOString(),
          },
        });
        if (!route || index === route.length - 1 || step.type !== "MOVE" ||
            !mayContinueRoute(gameState, newState, step.playerId, step.to)) break;
        gameState = newState;
      }
      // Only the last committed square carries the receipt for the entire intent.
      const last = rows[rows.length - 1];
      if (requestId) Object.assign(last.payload, {
        requestId, expectedRevision, moveCount: initialCount + rows.length,
        ...(route ? { route, originalMove: move } : {}),
      });
      const moveCount = initialCount + rows.length - 1;
      step = last.payload.move;
      // Pause the original coach's budget across all nested decisions. The
      // receipt stays server-side and survives restarts and coach changes.
      const now = new Date();
      const prior = (lastTurnWithState as any).payload;
      const paused = match.mode !== "async" ? undefined :
        prior.pausedTurn ?? (match.currentTurnDeadline && match.currentTurnUserId ? {
          userId: match.currentTurnUserId,
          remainingMs: Math.max(0, new Date(match.currentTurnDeadline).getTime() - now.getTime()),
        } : undefined);
      if (paused && (newState as any).asyncDecision) Object.assign(last.payload, { pausedTurn: paused });
      if (route) await tx.turn.createMany({ data: rows });
      else await tx.turn.create({ data: last });

      // Determine next player
      const nextTeamSide = actingCoach(newState);
      const selections = await tx.teamSelection.findMany({
        where: { matchId },
        orderBy: { createdAt: "asc" },
        select: { userId: true },
      });
      const nextUserId =
        nextTeamSide === "A" ? selections[0]?.userId : selections[1]?.userId;

      // N.2 — Check if match ended (honors rulesConfig.turnsPerHalf: 8 in full, 6 in simplified)
      const matchEnded = !(newState as any).asyncDecision && isMatchEnded(newState);
      await tx.match.update({
        where: { id: matchId },
        data: {
          ...(matchEnded ? { status: "ended" } : {}),
          currentTurnUserId: matchEnded ? null : nextUserId || null,
          ...(match.mode === "async"
            ? {
                currentTurnDeadline: matchEnded || newState.preMatch || (newState as any).asyncDecision
                  ? null
                  : match.currentTurnUserId === nextUserId && match.currentTurnDeadline
                    ? match.currentTurnDeadline
                    : paused && paused.userId === nextUserId
                      ? new Date(now.getTime() + paused.remainingMs)
                      : computeDeadline(now, match.turnDeadlineHours),
              }
            : {}),
          lastMoveAt: new Date(),
        },
      });

      return () =>
        afterCommit({
          matchId,
          userId,
          move: step,
          match,
          newState,
          matchEnded,
          selections,
          nextUserId,
          prevPlayer,
          userTeamSide,
          moveCount,
        });
    },
  );
  return typeof result === "function" ? result() : result;
}

async function afterCommit({
  matchId,
  userId,
  move,
  match,
  newState,
  matchEnded,
  selections,
  nextUserId,
  prevPlayer,
  userTeamSide,
  moveCount,
}: {
  matchId: string;
  userId: string;
  move: Move;
  match: { mode: string; leagueSeasonId?: string | null; leaguePairingId?: string | null; aiOpponent: boolean; aiTeamSide: string | null };
  newState: ExtendedGameState;
  matchEnded: boolean;
  selections: { userId: string }[];
  nextUserId: string | undefined;
  prevPlayer: ExtendedGameState["currentPlayer"];
  userTeamSide: "A" | "B";
  moveCount: number;
}): Promise<MoveResult> {
  if (matchEnded && !match.aiOpponent) await onEngineMatchEnded(matchId);
  // Finishing a game and settling a competition roster are distinct.
  // Never apply rewards, injuries or ratings to an AI practice or friendly.
  // Pairings settle via commissioner validation, never both here and there.
  const leagueGame = !match.aiOpponent && !!match.leagueSeasonId && !match.leaguePairingId;
  if (matchEnded && !match.aiOpponent && !match.leagueSeasonId && !match.leaguePairingId &&
      match.mode === "realtime" && newState.score && selections[0] && selections[1]) {
    // Matchmaking is distinct from an invitation. Preserve ratings only
    // when the queue confirms the origin, without touching either roster.
    try {
      const queued = await prisma.matchQueue.findFirst({
        where: { matchId, status: "matched", userId: { in: selections.map((s) => s.userId) } },
        select: { id: true },
      });
      if (queued) {
        await updateEloAfterMatch(prisma as any, selections[0].userId, selections[1].userId,
          newState.score.teamA, newState.score.teamB, matchId);
      }
    } catch (error) {
      serverLog.error("[move-processor] matchmaking rating failed", error);
    }
  }
  if (matchEnded && newState.players && leagueGame) {
    const teamSelections = await prisma.teamSelection.findMany({
      where: { matchId },
      orderBy: { createdAt: "asc" },
      select: { teamId: true, userId: true },
    });
    const teamAId = teamSelections[0]?.teamId;
    const teamBId = teamSelections[1]?.teamId;

    if (teamAId && teamBId) {
      try {
        if (newState.matchStats) {
          // L2.B.8 — charge le contexte ligue (rosters + regles speciales)
          // pour appliquer l'override "Bagarreurs Brutaux" sur le calcul
          // de SPP de la ligue.
          let leagueContext;
          try {
            const matchInfo = await prisma.match.findUnique({
              where: { id: matchId },
              select: { leagueSeasonId: true },
            });
            const teams = await prisma.team.findMany({
              where: { id: { in: [teamAId, teamBId] } },
              select: { id: true, roster: true },
            });
            const rosterA =
              teams.find((t: { id: string }) => t.id === teamAId)?.roster ?? "";
            const rosterB =
              teams.find((t: { id: string }) => t.id === teamBId)?.roster ?? "";
            leagueContext = await loadLeagueSPPContext(prisma as any, {
              isLeagueMatch: !!matchInfo?.leagueSeasonId,
              teamARoster: rosterA,
              teamBRoster: rosterB,
            });
          } catch (e) {
            serverLog.error("[move-processor] league context load failed", e);
            leagueContext = undefined;
          }
          await persistMatchSPP(
            prisma as any,
            newState,
            teamAId,
            teamBId,
            leagueContext,
          );
        }
      } catch (e) {
        // BUG fix audit round 5 : avant, `catch {}` muet. Maintenant
        // on log structurellement pour que les erreurs SPP ne soient
        // pas perdues. Le persist reste best-effort (non-blocking) car
        // une erreur ne doit pas bloquer la fin du match cote UI.
        serverLog.error("[move-processor] persistMatchSPP failed", e);
      }

      // BUG fix audit round 5 (HIGH) : avant, l'ordre etait
      // persistPlayerDeaths PUIS persistPermanentInjuries → un joueur
      // marque `dead=true` pouvait quand meme recevoir un increment
      // niggling/stat. La regle BB est : apothecary → regen → death.
      // Inverter pour appliquer les blessures permanentes AVANT les
      // morts. Egalement, swap les silent catch en log structure.
      try {
        if (newState.lastingInjuryDetails) {
          await persistPermanentInjuries(
            prisma as any,
            newState,
            teamAId,
            teamBId,
          );
        }
      } catch (e) {
        serverLog.error("[move-processor] persistPermanentInjuries failed", e);
      }

      try {
        if (newState.casualtyResults) {
          // `matchId` = provenance : permet de ressusciter les joueurs si le
          // match est annule/supprime par un admin.
          await persistPlayerDeaths(
            prisma as any,
            newState,
            teamAId,
            teamBId,
            matchId,
          );
        }
      } catch (e) {
        serverLog.error("[move-processor] persistPlayerDeaths failed", e);
      }

      // Update ELO ratings based on match result
      const userAId = teamSelections[0]?.userId;
      const userBId = teamSelections[1]?.userId;
      if (userAId && userBId && newState.score) {
        try {
          await updateEloAfterMatch(
            prisma as any,
            userAId,
            userBId,
            newState.score.teamA,
            newState.score.teamB,
          );
        } catch (e) {
          serverLog.error("[move-processor] updateEloAfterMatch failed", e);
        }
      }

      // Persist winnings (treasury) and dedicated fans changes
      if (newState.matchResult) {
        const { winnings, dedicatedFansChange } = newState.matchResult;

        // BUG fix audit round 5 (HIGH) : avant, 2 updates `team.update`
        // (treasury teamA puis teamB) sequentiels hors transaction.
        // Si le 2e fail, team A est paye mais team B non → money loss
        // / unfair standings. Fix : $transaction([...]). Idem pour
        // dedicatedFansChange ci-dessous.
        try {
          if (winnings) {
            await prisma.$transaction([
              prisma.team.update({
                where: { id: teamAId },
                data: { treasury: { increment: winnings.teamA } },
              }),
              prisma.team.update({
                where: { id: teamBId },
                data: { treasury: { increment: winnings.teamB } },
              }),
            ]);
          }
        } catch (e) {
          serverLog.error("[move-processor] winnings update failed", e);
        }

        try {
          if (dedicatedFansChange) {
            const ops = [];
            if (dedicatedFansChange.teamA !== 0) {
              ops.push(
                prisma.team.update({
                  where: { id: teamAId },
                  data: {
                    dedicatedFans: { increment: dedicatedFansChange.teamA },
                  },
                }),
              );
            }
            if (dedicatedFansChange.teamB !== 0) {
              ops.push(
                prisma.team.update({
                  where: { id: teamBId },
                  data: {
                    dedicatedFans: { increment: dedicatedFansChange.teamB },
                  },
                }),
              );
            }
            if (ops.length > 0) {
              await prisma.$transaction(ops);
            }
          }
        } catch (e) {
          serverLog.error("[move-processor] dedicatedFans update failed", e);
        }
      }

      // Note: les matchs en ligne n'écrivent plus jamais le classement
      // de ligue. La gestion de ligue est désormais 100% physique
      // (saisie manuelle via LeagueMatchSheet + validation commissaire).
    }
  }

  // Broadcast to all connected players
  broadcastGameState(matchId, newState, move, userId);

  // Send push notification when it becomes another player's turn,
  // but only if they are NOT already connected via WebSocket (G.3)
  if (!matchEnded && nextUserId && nextUserId !== userId) {
    if (!isUserConnectedToMatch(matchId, nextUserId)) {
      sendTurnPush(nextUserId, matchId);
    }
  }

  if (matchEnded) {
    broadcastMatchEnd(matchId, newState);
  }

  // Manage turn timer: start/reset on turn change, cancel on match end
  const turnTimerSecs =
    newState.turnTimerSeconds ?? FULL_RULES.turnTimerSeconds;
  if (match.mode !== "async" && !(newState as any).asyncDecision) handleTurnTimerAfterMove(
    matchId,
    prevPlayer,
    newState.currentPlayer,
    turnTimerSecs,
    matchEnded ? "ended" : newState.gamePhase,
    nextUserId ?? undefined,
  );

  // Practice vs AI — route to the right handler depending on the phase.
  // After a touchdown, `handlePostTouchdown` brings the state back into
  // `preMatch.phase === 'setup'` so the next drive can be staged. In that
  // shape `scheduleAILoop` would call `computeAIMove`, which has no setup
  // logic and returns null → forced END_TURN, leaving `currentCoach` and
  // `currentPlayer` desynchronised and the match unrecoverable. We dispatch
  // to the dedicated AI helpers (setup → kickoff ball placement) and only
  // fall back to the gameplay loop once we are out of those phases.
  if (!matchEnded && match.aiOpponent && match.aiTeamSide) {
    let postState = newState;
    if (
      postState.preMatch?.phase === "setup" &&
      postState.preMatch.currentCoach === match.aiTeamSide
    ) {
      const setupReport = await runAISetupIfNeeded(matchId, prisma as any);
      if (setupReport.ran && setupReport.gameState) {
        postState = setupReport.gameState as ExtendedGameState;
      }
    }
    if (
      postState.preMatch?.phase === "kickoff-sequence" &&
      postState.preMatch.kickoffStep === "place-ball" &&
      postState.preMatch.kickingTeam === match.aiTeamSide
    ) {
      const kickoffReport = await runAIKickoffIfNeeded(matchId, prisma as any);
      if (kickoffReport.ran && kickoffReport.gameState) {
        postState = kickoffReport.gameState as ExtendedGameState;
      }
    }
    if (!postState.preMatch && postState.currentPlayer === match.aiTeamSide) {
      scheduleAILoop(matchId);
    }

    // After AI setup/kickoff helpers, the active coach (or the gameplay
    // currentPlayer) may now be the human. Keep currentTurnUserId in sync
    // so the human client is unblocked.
    if (postState !== newState) {
      const activeTeam =
        postState.preMatch?.currentCoach ?? postState.currentPlayer;
      const updatedUserId =
        activeTeam === "A" ? selections[0]?.userId : selections[1]?.userId;
      if (updatedUserId && updatedUserId !== nextUserId) {
        await prisma.match.update({
          where: { id: matchId },
          data: { currentTurnUserId: updatedUserId, lastMoveAt: new Date() },
        });
      }
    }
  }

  const isMyTurn = actingCoach(newState) === userTeamSide;

  return {
    success: true,
    gameState: newState,
    isMyTurn,
    moveCount: moveCount + 1,
  };
}
