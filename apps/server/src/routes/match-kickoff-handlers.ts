/** Persist each kickoff transition under the same match-row lock as gameplay. */
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";
import { prisma } from "../prisma";
import { scheduleAILoop } from "../services/ai-loop";
import { broadcastGameState } from "../services/game-broadcast";
import { computeDeadline } from "../services/async-match";
import { revisionOf } from "../services/match-command";
import { recordDice } from "../services/roll-sequence";
import { serverLog } from "../utils/server-log";
import {
  calculateKickDeviation, makeRNG, placeKickoffBall, resolveKickoffEvent,
  startMatchFromKickoff, type ExtendedGameState,
} from "@bb/game-engine";

type Step = "place-ball" | "kick-deviation" | "kickoff-event";
const types = {
  "place-ball": "place-kickoff-ball",
  "kick-deviation": "calculate-kick-deviation",
  "kickoff-event": "resolve-kickoff-event",
} as const;

async function transition(req: AuthenticatedRequest, res: Response, step: Step) {
  const matchId = req.params.id;
  const userId = req.user!.id;
  try {
    const result = await prisma.$transaction(async (tx: any) => {
      // Conditional same-value writes serialize both kickoff and gameplay.
      const lock = await tx.match.updateMany({ where: { id: matchId, status: "prematch-setup" }, data: { status: "prematch-setup" } });
      if (!lock.count) await tx.match.updateMany({ where: { id: matchId, status: "active" }, data: { status: "active" } });
      const match = await tx.match.findUnique({
        where: { id: matchId },
        include: { turns: { orderBy: [{ number: "asc" }, { id: "asc" }] } },
      });
      if (!match) return { error: "Partie introuvable", status: 404 } as const;
      const last = [...match.turns].reverse().find((t: any) => t.payload?.gameState);
      const raw = last?.payload?.gameState;
      const state: ExtendedGameState | undefined = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (!["prematch-setup", "active"].includes(match.status) || !state) {
        return { error: "Cette étape du coup d’envoi n’est plus disponible.", status: 400 } as const;
      }
      if (state.preMatch?.phase !== "kickoff-sequence" || state.preMatch.kickoffStep !== step) {
        // Retry after a lost response: the immediately committed step is the
        // receipt. Never re-run RNG or broadcast the same event twice.
        const samePlacement = step !== "place-ball" ||
          (last.payload.position?.x === req.body.position?.x && last.payload.position?.y === req.body.position?.y);
        if (last.payload.type === types[step] && last.payload.userId === userId && samePlacement) {
          return { next: state, startAI: false, replay: true } as const;
        }
        return { error: "Cette étape du coup d’envoi n’est plus disponible.", status: 400 } as const;
      }
      const selections = await tx.teamSelection.findMany({
        where: { matchId }, orderBy: { createdAt: "asc" }, select: { userId: true },
      });
      const side = selections[0]?.userId === userId ? "A" : selections[1]?.userId === userId ? "B" : null;
      const kicking = state.preMatch.kickingTeam;
      if (!side || (side !== kicking && !(match.aiOpponent && match.aiTeamSide === kicking && step !== "place-ball"))) {
        return { error: "Ce n’est pas à vous de jouer cette étape.", status: 403 } as const;
      }
      let next = state;
      let extra: Record<string, unknown> = {};
      let startAI = false;
      const suffix = state.half === 0 ? "" : `-${state.half}-${state.turn}-${last.id}`;
      if (step === "place-ball") {
        next = placeKickoffBall(state, req.body.position);
        if (next === state) return { error: "Choisissez une case valide dans la moitié adverse.", status: 400 } as const;
        next = { ...next, ball: next.preMatch.ballPosition! };
        extra = { position: req.body.position };
      } else if (step === "kick-deviation") {
        next = calculateKickDeviation(state, makeRNG(`${match.seed}-kick-deviation${suffix}`));
        extra = { deviation: next.preMatch.kickDeviation };
      } else {
        const rng = makeRNG(`${match.seed}-kickoff-event${suffix}`);
        const recorded = recordDice(rng);
        const resolved = resolveKickoffEvent(state, rng);
        // Only the first two dice determine the event; its detailed rolls
        // are persisted in the engine's structured log. Record landing separately.
        const kickoffFaces = recorded.slice(0, 2).map(d => d.value);
        const kickoffRolls = resolved.gameLog.slice(state.gameLog.length)
          .flatMap(log => Array.isArray(log.details?.kickoffRolls) ? log.details.kickoffRolls : []);
        const landingStart = recorded.length;
        next = startMatchFromKickoff(resolved, rng) as ExtendedGameState;
        extra = { kickoffEvent: resolved.preMatch.kickoffEvent, kickoffFaces, kickoffRolls,
          recordedDice: recorded.slice(landingStart) };
        const firstUserId = selections[next.currentPlayer === "A" ? 0 : 1]?.userId;
        const now = new Date();
        await tx.match.update({
          where: { id: matchId },
          data: {
            status: "active", currentTurnUserId: firstUserId ?? null, lastMoveAt: now,
            ...(match.mode === "async" ? { currentTurnDeadline: computeDeadline(now, match.turnDeadlineHours) } : {}),
          },
        });
        startAI = Boolean(match.aiOpponent && match.aiUserId && firstUserId === match.aiUserId);
      }
      next = { ...next, commandRevision: revisionOf(state) + 1 } as ExtendedGameState;
      await tx.turn.create({
        data: {
          matchId, number: (match.turns.at(-1)?.number ?? 0) + 1,
          payload: { type: types[step], userId, ...extra, gameState: next, timestamp: new Date().toISOString() },
        },
      });
      return { next, startAI, replay: false } as const;
    });
    if ("error" in result) return res.status(result.status!).json({ error: result.error });
    if (!result.replay) broadcastGameState(matchId, result.next, { type: types[step] }, userId);
    if (result.startAI) scheduleAILoop(matchId);
    return res.json({ success: true, gameState: result.next });
  } catch (error) {
    serverLog.error("Erreur lors du coup d’envoi", error);
    return res.status(500).json({ error: "Erreur serveur lors du coup d’envoi" });
  }
}

export const handlePlaceKickoffBall = (req: AuthenticatedRequest, res: Response) => transition(req, res, "place-ball");
export const handleCalculateKickDeviation = (req: AuthenticatedRequest, res: Response) => transition(req, res, "kick-deviation");
export const handleResolveKickoffEvent = (req: AuthenticatedRequest, res: Response) => transition(req, res, "kickoff-event");
