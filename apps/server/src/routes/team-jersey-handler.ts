import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";
import type { UpdateTeamJerseyBody } from "../schemas/team.schemas";
import { prisma } from "../prisma";
import { sendError, sendSuccess } from "../utils/api-response";
import { serverLog } from "../utils/server-log";

/** Cosmetic-only mutation. Only the owner of an active human team may change its colors. */
export async function handleUpdateTeamJersey(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body: UpdateTeamJerseyBody = req.body;
  try {
    const { count } = await prisma.team.updateMany({
      where: { id: req.params.id, ownerId: req.user!.id, deletedAt: null, roster: "human" },
      data: { jerseyPrimary: body.primary, jerseySecondary: body.secondary },
    });
    if (count !== 1) {
      sendError(res, "Équipe humaine introuvable", 404);
      return;
    }
    sendSuccess(res, { team: { id: req.params.id, jerseyPrimary: body.primary, jerseySecondary: body.secondary } });
  } catch (error: unknown) {
    serverLog.error("[team-jersey] update failed", error);
    sendError(res, "Erreur serveur", 500);
  }
}
