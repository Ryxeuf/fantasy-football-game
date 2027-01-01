import type { MoveCommand } from "./submitMoveWithFallback";
import type { Move, Position } from "@bb/game-engine";
import type { MoveAckPayload } from "./useGameSocket";

/**
 * Submit a game move via HTTP POST as a fallback when WebSocket is unavailable.
 * Calls POST /match/:matchId/move with Bearer JWT auth.
 *
 * S25.5m — the server now returns the standard `ApiResponse<T>` envelope :
 *   succès : `{ success: true, data: { gameState, isMyTurn, moveCount } }`
 *   erreur : `{ success: false, error }`
 *
 * Le client adapte l'enveloppe vers `MoveAckPayload` (le contrat WS reste
 * inchange). Le format pre-S25.5m (`{ success, gameState, ... }` sans `data`)
 * reste accepte pour ne pas casser un deploy progressif.
 */
export async function submitMoveHttp(
  apiBase: string,
  matchId: string,
  move: Move,
  command?: MoveCommand,
  route?: Position[],
): Promise<MoveAckPayload> {
  const authToken = localStorage.getItem("auth_token");
  if (!authToken) {
    return {
      success: false,
      error: "Authentication required",
      code: "AUTH_REQUIRED",
    };
  }

  const batch = route && route.length > 1 && move.type === "MOVE";
  const payload =
    batch && move.type === "MOVE"
      ? { playerId: move.playerId, steps: route, ...command }
      : { move, ...command };
  // Freeze the wire payload before the first attempt. Only a command with
  // a durable receipt can be retried after a lost response.
  const bodyText = JSON.stringify(payload);
  const url = apiBase + "/match/" + matchId + (batch ? "/route" : "/move");
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timeout = command ? setTimeout(() => controller.abort(), 12000) : undefined;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + authToken,
        },
        body: bodyText,
        ...(command ? { signal: controller.signal } : {}),
      });
      if (command && attempt === 0 && (res.status >= 500 || res.status === 408))
        continue;
      const body = res.ok
        ? await res.json()
        : await res.json().catch(() => ({}));
      if (!res.ok) {
        const errorMsg =
          (body as { error?: string })?.error ?? `HTTP ${res.status}`;
        return {
          success: false,
          error: errorMsg,
          code:
            (body as { code?: string })?.code ??
            (res.status >= 500 || res.status === 408
              ? "SERVER_ERROR"
              : undefined),
        };
      }

      return mapMoveResponse(body);
    } catch (err: unknown) {
      if (command && attempt === 0) continue;
      const message = err instanceof Error ? err.message : "Network error";
      return {
        success: false,
        error: message,
        code: "NETWORK_ERROR",
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

interface MoveSuccessData {
  gameState?: unknown;
  isMyTurn?: boolean;
  moveCount?: number;
}

function mapMoveResponse(body: unknown): MoveAckPayload {
  if (!body || typeof body !== "object") {
    return { success: false, error: "Invalid server response" };
  }
  const obj = body as Record<string, unknown>;

  // ApiResponse<T> : succes => { success: true, data: {...} }
  if (obj.success === true && obj.data && typeof obj.data === "object") {
    const data = obj.data as MoveSuccessData;
    return {
      success: true,
      gameState: data.gameState as MoveAckPayload["gameState"],
      isMyTurn: data.isMyTurn,
      moveCount: data.moveCount,
    };
  }

  // ApiResponse<T> : erreur => { success: false, error }
  if (obj.success === false) {
    return {
      success: false,
      error: (obj.error as string | undefined) ?? "Unknown error",
      code: obj.code as string | undefined,
    };
  }

  // Fallback legacy (pre-S25.5m) : { success: true, gameState, isMyTurn, moveCount }
  return obj as unknown as MoveAckPayload;
}
