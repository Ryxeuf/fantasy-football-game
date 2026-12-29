import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";
import type { RenameTeamBody } from "../schemas/team.schemas";
import { duplicateTeam, TeamDuplicateError } from "../services/team-duplicate";
import { sendError, sendSuccess } from "../utils/api-response";
import { serverLog } from "../utils/server-log";

export async function handleDuplicateTeam(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const body: RenameTeamBody = req.body;
  try {
    const team = await duplicateTeam({
      teamId: req.params.id,
      ownerId: req.user!.id,
      name: body.name,
    });
    sendSuccess(res, { team }, 201);
  } catch (error: unknown) {
    if (error instanceof TeamDuplicateError) {
      sendError(res, error.message, 404);
      return;
    }
    serverLog.error("[team-duplicate] duplication failed", error);
    sendError(res, "Erreur serveur", 500);
  }
}
