import { manageRoster } from "../services/commissioner-management";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";
import { sendError, sendSuccess } from "../utils/api-response";
import { serverLog } from "../utils/server-log";
import {
  commissionerRoster,
  CorrectionError,
} from "../services/commissioner-roster";

export function rosterHandler(kind: "league" | "cup") {
  return async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user?.id) return void sendError(res, "Non authentifié", 401);
    const { leagueId, id, teamId, playerId } = req.params;
    try {
      const handle = playerId ? commissionerRoster : manageRoster;
      const result = await handle(
        {
          kind,
          competitionId: kind === "cup" ? id : leagueId,
          teamId,
          playerId,
          userId: req.user.id,
        },
        req.method === "PATCH" ? (req.body ?? null) : undefined,
      );
      sendSuccess(res, result);
    } catch (e) {
      if (e instanceof CorrectionError)
        return void sendError(res, e.message, e.status);
      serverLog.error("[roster] Correction impossible", e);
      sendError(res, "Erreur serveur", 500);
    }
  };
}
