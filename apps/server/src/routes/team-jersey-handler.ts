import { TABLETOP_MINIATURE_ROSTERS } from "@bb/game-engine";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";
import type { UpdateTeamJerseyBody } from "../schemas/team.schemas";
import { prisma } from "../prisma";
import { sendError, sendSuccess } from "../utils/api-response";
import { serverLog } from "../utils/server-log";
import { captureTeamState, safeRecordTeamAudit, type TeamAuditPrismaLike } from "../services/team-audit";

/** Cosmetic-only mutation. Only the owner of an active team with a tabletop pack may change its colors. */
export async function handleUpdateTeamJersey(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body: UpdateTeamJerseyBody = req.body;
  try {
    const teamId = req.params.id;
    const where = { id: teamId, ownerId: req.user!.id, deletedAt: null, roster: { in: [...TABLETOP_MINIATURE_ROSTERS] } };
    const previous = await prisma.team.findFirst({
      where,
      select: { jerseyPrimary: true, jerseySecondary: true },
    });
    if (!previous) {
      sendError(res, "Équipe compatible introuvable", 404);
      return;
    }
    const next = { jerseyPrimary: body.primary, jerseySecondary: body.secondary };
    if (previous.jerseyPrimary === next.jerseyPrimary && previous.jerseySecondary === next.jerseySecondary) {
      sendSuccess(res, { team: { id: teamId, ...next } });
      return;
    }
    const auditDb = prisma as unknown as TeamAuditPrismaLike;
    const before = await captureTeamState(auditDb, teamId);
    const { count } = await prisma.team.updateMany({
      where: { ...where, ...previous },
      data: next,
    });
    if (count !== 1) {
      // The team or palette changed since the read; never log a mutation that did not happen.
      const current = await prisma.team.findFirst({ where, select: { id: true } });
      if (!current) {
        sendError(res, "Équipe compatible introuvable", 404);
      } else {
        sendError(res, "Le maillot a été modifié. Rechargez la page avant de réessayer.", 409);
      }
      return;
    }
    await safeRecordTeamAudit(auditDb, {
      teamId,
      action: "team.jersey.update",
      entity: "Team",
      entityId: teamId,
      before,
      details: { from: previous, to: next },
    });
    sendSuccess(res, { team: { id: teamId, ...next } });
  } catch (error: unknown) {
    serverLog.error("[team-jersey] update failed", error);
    sendError(res, "Erreur serveur", 500);
  }
}
