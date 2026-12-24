import type { Move } from "@bb/game-engine";
import type { MoveAckPayload } from "./useGameSocket";
import { submitMoveHttp } from "./submitMoveHttp";

export interface MoveCommand { requestId: string; expectedRevision: number }

export interface SubmitMoveWithFallbackOptions {
  matchId: string;
  move: Move;
  command?: MoveCommand;
  apiBase: string;
  wsConnected: boolean;
  wsSubmit: (matchId: string, move: Move, command?: MoveCommand) => Promise<MoveAckPayload | null>;
  /** Timeout in ms before falling back to HTTP. Default: 5000. */
  wsTimeout?: number;
}

/**
 * Submit a move via WebSocket with automatic HTTP fallback.
 *
 * Strategy:
 * 1. If WebSocket is not connected, go directly to HTTP.
 * 2. If WebSocket is connected, try WS with a timeout.
 * 3. If WS times out, returns null, or rejects — fall back to HTTP.
 */
export async function submitMoveWithFallback(
  options: SubmitMoveWithFallbackOptions,
): Promise<MoveAckPayload> {
  const { matchId, move, apiBase, wsConnected, wsSubmit, wsTimeout = 5000 } = options;

  const http = () => options.command
    ? submitMoveHttp(apiBase, matchId, move, options.command)
    : submitMoveHttp(apiBase, matchId, move);

  // If WS is not connected, skip straight to HTTP
  if (!wsConnected) {
    return http();
  }

  // Try WS with timeout
  try {
    const result = await Promise.race([
      options.command ? wsSubmit(matchId, move, options.command) : wsSubmit(matchId, move),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), wsTimeout)),
    ]);

    // null means timeout or socket disconnected mid-call
    if (result === null) {
      return http();
    }

    return result;
  } catch {
    // WS rejected — fall back to HTTP
    return http();
  }
}
