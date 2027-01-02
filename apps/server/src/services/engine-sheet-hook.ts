import { serverLog } from "../utils/server-log";
export async function onEngineMatchEnded(matchId: string) {
  try {
    const { finishEngineSheet } = await import("./league-match-sheet");
    return await finishEngineSheet(matchId);
  } catch (error) {
    serverLog.error("[FDM-07] Import à reprendre pour " + matchId, error);
  }
}
