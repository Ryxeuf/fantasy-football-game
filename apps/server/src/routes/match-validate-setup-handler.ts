/** Validate a coach's formation against the last committed match snapshot.
 * Initial setup, halftime and post-touchdown use the same transaction.
 * Broadcast and AI work run only after the transaction commits.
 */
import type { Response } from 'express';
import { prisma } from '../prisma';
import { AuthenticatedRequest } from '../middleware/authUser';
import { ensureSetupPhasePersisted } from '../services/prematch-setup';
import { runAISetupIfNeeded } from '../services/ai-setup';
import { runAIKickoffIfNeeded } from '../services/ai-kickoff';
import { scheduleAILoop } from '../services/ai-loop';
import { getUserTeamSide } from '../services/turn-ownership';
import { serverLog } from '../utils/server-log';

/**
 * S27.8.29 — `POST /match/:id/validate-setup`
 *
 * Valide le placement des joueurs en phase prematch-setup. Voir
 * doc du module pour le flux complet.
 */
export async function handleValidateSetup(
  req: AuthenticatedRequest,
  res: Response,
): Promise<Response | void> {
  try {
    const matchId = req.params.id;
    const { playerPositions } = req.body;

    // Verifier que le match existe et est en phase setup
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      include: { turns: { orderBy: { number: 'asc' } } },
    });

    if (!match) {
      return res.status(404).json({ error: 'Partie introuvable' });
    }

    if (match.status !== 'prematch-setup' && match.status !== 'active') {
      return res
        .status(400)
        .json({ error: "La partie n'est pas en phase de setup" });
    }

    // Verifier que l'utilisateur est bien un des joueurs de la partie
    const selections = await prisma.teamSelection.findMany({
      where: { matchId },
      select: { userId: true },
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userIds = selections.map((s: any) => s.userId);
    if (!userIds.includes(req.user!.id)) {
      return res
        .status(403)
        .json({ error: "Vous n'êtes pas un joueur de cette partie" });
    }

    // Idempotently persist the idle -> setup transition before doing anything
    // else. The returned `gameState` is the canonical post-bypass state
    // (preferring `setup-init`/`validate-setup` over a stale
    // `pre-match-sequence` written by the parallel automation).
    const ensured = await ensureSetupPhasePersisted(
      matchId,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      prisma as any,
    );

    // Setup is a match transition too. Serialize against gameplay and kickoff
    // and reload the latest snapshot AFTER acquiring the match-row lock.
    const transition = await prisma.$transaction(async (tx: any) => {
      let locked = await tx.match.updateMany({
        where: { id: matchId, status: 'prematch-setup' }, data: { status: 'prematch-setup' },
      });
      if (!locked.count) locked = await tx.match.updateMany({
        where: { id: matchId, status: 'active' }, data: { status: 'active' },
      });
      if (!locked.count) return { error: "La partie n'est pas en phase de setup", status: 400 } as const;

      const refreshedTurns = await tx.turn.findMany({
        where: { matchId },
        orderBy: [{ number: 'asc' }, { id: 'asc' }],
      });
      const latest = [...refreshedTurns].reverse().find((t: any) => t.payload?.gameState);
      let gameState = latest?.payload.gameState ?? ensured?.gameState;
      if (typeof gameState === 'string') gameState = JSON.parse(gameState);

      if (gameState?.preMatch?.phase !== 'setup') {
        return { error: "La partie n'est pas en phase de setup", status: 400 } as const;
      }
      const userTeamSide = await getUserTeamSide(tx, matchId, req.user!.id);
      if (!userTeamSide || userTeamSide !== gameState.preMatch.currentCoach) {
        return { error: "Ce n'est pas votre tour de placer", status: 403 } as const;
      }

      const { validatePlayerPlacement, startKickoffSequence, placePlayerInSetup } = await import('@bb/game-engine');
      const ownPlayers = gameState.players.filter((p: any) => p.team === userTeamSide);
      const ownIds = new Set(ownPlayers.map((p: any) => p.id));
      const ownPositions = playerPositions.filter((p: any) => ownIds.has(p.playerId));
      // Older clients send both sides. The opponent's positions are never
      // applied, even if a stale or malicious client includes them.
      const expected = Math.min(11, ownPlayers.filter((p: any) => !p.state || p.state === 'active').length);
      if (ownPositions.length !== expected || new Set(ownPositions.map((p: any) => p.playerId)).size !== expected) {
        return { error: "Placement incomplet ou dupliqué", status: 400 } as const;
      }

      // Rebuild only this coach's formation using the same engine constraints
      // as the UI. Do not copy client-computed positions into the snapshot.
      gameState = {
        ...gameState,
        players: gameState.players.map((p: any) => ownIds.has(p.id) ? { ...p, pos: { x: -1, y: -1 } } : p),
        preMatch: { ...gameState.preMatch, placedPlayers: [] },
      };
      for (const p of ownPositions) {
        const placed = placePlayerInSetup(gameState, p.playerId, { x: p.x, y: p.y });
        if (!placed.success) return { error: "Placement illégal", status: 400 } as const;
        gameState = placed.state;
      }
      const validated = validatePlayerPlacement(gameState);
      if (validated.preMatch.phase === 'setup' && validated.preMatch.currentCoach === userTeamSide) {
        return { error: "Placement non valide", status: 400 } as const;
      }
      gameState = validated.preMatch.phase === 'kickoff' ? startKickoffSequence(validated) : validated;
      gameState = { ...gameState, commandRevision: (gameState.commandRevision ?? 0) + 1 };
      await tx.turn.create({
        data: {
          matchId,
          number: (refreshedTurns.at(-1)?.number ?? 0) + 1,
          payload: {
            type: 'validate-setup', userId: req.user!.id, placedPlayers: ownPositions.map((p: any) => p.playerId),
            playerPositions: ownPositions, gameState, timestamp: new Date().toISOString(),
          },
        },
      });
      if (match.mode === 'async') {
        const coaches = await tx.teamSelection.findMany({
          where: { matchId }, orderBy: { createdAt: 'asc' }, select: { userId: true },
        });
        const kickoff = gameState.preMatch.phase === 'kickoff-sequence';
        const side = kickoff ? gameState.preMatch.kickingTeam : gameState.preMatch.currentCoach;
        const owner = side === 'A' ? coaches[0] : side === 'B' ? coaches[1] : null;
        if (!owner) throw new Error('Coach de reprise introuvable');
        await tx.match.update({
          where: { id: matchId },
          data: {
            ...(kickoff ? { status: 'active' } : {}),
            currentTurnUserId: owner.userId,
            currentTurnDeadline: null,
            lastMoveAt: new Date(),
          },
        });
      } else if (gameState.preMatch.phase === 'kickoff-sequence') {
        await tx.match.update({ where: { id: matchId }, data: { status: 'active' } });
      }
      return { gameState, userTeamSide, playersOnField: expected } as const;
    });
    if ('error' in transition) return res.status(transition.status!).json({ error: transition.error });
    let { gameState } = transition;
    const { userTeamSide, playersOnField } = transition;

    // Notifier l'adversaire via WebSocket
    try {
      const { broadcastGameState } = await import(
        '../services/game-broadcast'
      );
      broadcastGameState(
        matchId,
        gameState,
        { type: 'validate-setup' },
        req.user!.id,
      );
    } catch {}

    // Si apres validation l'IA doit placer ses joueurs, on le fait cote serveur.
    // Sans ceci, le match reste bloque en phase setup pour les matchs pratique online.
    const aiMatchForSetup = await prisma.match.findUnique({
      where: { id: matchId },
      select: { aiOpponent: true, aiTeamSide: true },
    });
    if (
      aiMatchForSetup?.aiOpponent &&
      aiMatchForSetup.aiTeamSide &&
      gameState.preMatch?.phase === 'setup' &&
      gameState.preMatch?.currentCoach === aiMatchForSetup.aiTeamSide
    ) {
      const report = await runAISetupIfNeeded(
        matchId,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        prisma as any,
      );
      if (report.ran && report.gameState) {
        gameState = report.gameState;
      }
    }

    // Mettre a jour le statut du match si kickoff atteint
    if (
      gameState.preMatch?.phase === 'kickoff' ||
      gameState.preMatch?.phase === 'kickoff-sequence'
    ) {
      // If the active player is the AI, kick off the loop.
      const postMatch = await prisma.match.findUnique({
        where: { id: matchId },
        select: { aiOpponent: true, aiTeamSide: true },
      });
      if (
        postMatch?.aiOpponent &&
        postMatch.aiTeamSide &&
        gameState.currentPlayer === postMatch.aiTeamSide
      ) {
        scheduleAILoop(matchId);
      }
      // Si l'IA est l'equipe qui frappe, placer immediatement le ballon pour
      // eviter que le match reste bloque sur l'etape `place-ball` du kickoff.
      if (
        postMatch?.aiOpponent &&
        postMatch.aiTeamSide &&
        gameState.preMatch?.phase === 'kickoff-sequence' &&
        gameState.preMatch?.kickoffStep === 'place-ball' &&
        gameState.preMatch?.kickingTeam === postMatch.aiTeamSide
      ) {
        const kickoffReport = await runAIKickoffIfNeeded(
          matchId,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          prisma as any,
        );
        if (kickoffReport.ran && kickoffReport.gameState) {
          gameState = kickoffReport.gameState;
        }
      }
    }

    // Determiner le message approprie
    let message = 'Placement validé et sauvegardé';
    if (playersOnField === 11) {
      if (
        gameState.preMatch?.phase === 'kickoff' ||
        gameState.preMatch?.phase === 'kickoff-sequence'
      ) {
        message = 'Placement validé - Le match commence !';
      } else {
        message = 'Placement validé - Passage au coach suivant';
      }
    }

    return res.json({
      success: true,
      gameState,
      message,
      isMyTurn: gameState.preMatch?.currentCoach === userTeamSide,
      myTeamSide: userTeamSide,
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } catch (e: any) {
    serverLog.error('Erreur lors de la validation du setup:', e);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
}
