import { randomUUID } from "node:crypto";
import { recordDice, type RecordedDie } from "./roll-sequence";
/**
 * Server-side AI move loop for online practice matches.
 *
 * Safeguards:
 *  - hard iteration cap (`MAX_MOVES_PER_TURN`)
 *  - wall-clock timeout (`MAX_MS_PER_TURN`)
 *  - in-memory per-match lock (`Map<matchId, Promise>`) to serialise loops
 *  - anti-stagnation hash on the subset of state that the AI mutates
 *  - no move: leave the persisted state untouched
 *  - fire-and-forget via `scheduleAILoop` (no await from the HTTP handler)
 */

import {
  applyMove,
  autoSetupAITeam,
  validatePlayerPlacement,
  makeRNG,
  isMatchEnded,
  type ExtendedGameState,
  type GameState,
  type Move,
  type TeamId,
  type AIDifficulty,
} from "@bb/game-engine";
import { lockActiveMatch, revisionOf } from "./match-command";
import { computeDeadline } from "./async-match";
import { prisma } from "../prisma";
import { computeAIMove, isAITurnToAct } from "./ai-turn";
import { broadcastGameState, broadcastMatchEnd } from "./game-broadcast";
import { serverLog } from "../utils/server-log";

export const MAX_MOVES_PER_TURN = 64;
export const MAX_MS_PER_TURN = 15_000;

const locks = new Map<string, Promise<void>>();

export interface RunAILoopOptions {
  readonly matchId: string;
  readonly maxMoves?: number;
  readonly maxMs?: number;
  /** Override clock & rng for deterministic tests. */
  readonly now?: () => number;
  readonly seedPrefix?: string;
}

export interface AILoopReport {
  readonly movesApplied: number;
  readonly durationMs: number;
  readonly abortReason:
    | "turn-over"
    | "match-ended"
    | "no-ai-turn"
    | "max-moves"
    | "timeout"
    | "stagnation"
    | "no-legal-move"
    | "engine-error"
    | "not-configured";
}

interface PrismaLike {
  $transaction<T>(run: (tx: PrismaLike) => Promise<T>): Promise<T>;
  match: {
    findUnique: (args: any) => Promise<any>;
    update: (args: any) => Promise<any>;
  };
  turn: {
    findMany: (args: any) => Promise<any[]>;
    create: (args: any) => Promise<any>;
  };
  teamSelection: {
    findMany: (args: any) => Promise<any[]>;
  };
}

/** Cheap progress hash — enough to detect "AI is stuck on the same state". */
function hashProgress(state: GameState): string {
  const players = (state.players ?? [])
    .map((p: any) => `${p.id}:${p.pos?.x ?? -1},${p.pos?.y ?? -1}:${p.pm}:${p.state}:${p.hasBall}`)
    .join("|");
  return [
    state.currentPlayer,
    state.turn,
    state.half,
    state.score?.teamA ?? 0,
    state.score?.teamB ?? 0,
    state.selectedPlayerId,
    JSON.stringify(state.playerActions),
    JSON.stringify(state.ball),
    JSON.stringify(state.pendingBlock),
    JSON.stringify(state.pendingPushChoice),
    JSON.stringify(state.pendingFollowUpChoice),
    JSON.stringify(state.pendingReroll),
    players,
  ].join("#");
}

/** Fire-and-forget entrypoint used by `processMove`. */
export function scheduleAILoop(matchId: string): void {
  void runAILoop({ matchId }).catch((err) => {
    serverLog.error(`[ai-loop] ${matchId} failed:`, err);
  });
}

/**
 * Idempotent AI loop. Exits cleanly when:
 *   - the match is not configured for AI, or
 *   - it is no longer the AI's turn, or
 *   - one of the safeguards triggers.
 */
export async function runAILoop(
  options: RunAILoopOptions,
  db: PrismaLike = prisma as any,
): Promise<AILoopReport> {
  const { matchId } = options;
  // Coalesce concurrent runs for the same match.
  const existing = locks.get(matchId);
  if (existing) {
    await existing;
    return {
      movesApplied: 0,
      durationMs: 0,
      abortReason: "turn-over",
    };
  }
  let resolveLock!: () => void;
  const lock = new Promise<void>((r) => {
    resolveLock = r;
  });
  locks.set(matchId, lock);
  try {
    return await executeAILoop(options, db);
  } finally {
    locks.delete(matchId);
    resolveLock();
  }
}

async function executeAILoop(
  options: RunAILoopOptions,
  db: PrismaLike,
): Promise<AILoopReport> {
  const {
    matchId,
    maxMoves = MAX_MOVES_PER_TURN,
    maxMs = MAX_MS_PER_TURN,
    now = () => Date.now(),
    seedPrefix,
  } = options;

  const start = now();
  const match = await db.match.findUnique({ where: { id: matchId } });
  if (!match || !match.aiOpponent || !match.aiTeamSide || !match.aiUserId || !match.aiDifficulty) {
    return { movesApplied: 0, durationMs: 0, abortReason: "not-configured" };
  }
  if (match.status !== "active") {
    return {
      movesApplied: 0,
      durationMs: now() - start,
      abortReason: "not-configured",
    };
  }

  const aiTeam = match.aiTeamSide as TeamId;
  const difficulty = match.aiDifficulty as AIDifficulty;
  const aiUserId = match.aiUserId as string;

  let state = await loadLatestGameState(db, matchId);
  if (!state) {
    return { movesApplied: 0, durationMs: now() - start, abortReason: "not-configured" };
  }

  let movesApplied = 0;
  let prevHash = hashProgress(state);
  let stagnantCount = 0;

  while (true) {
    if (movesApplied >= maxMoves) {
      return report("max-moves", start, now, movesApplied);
    }
    if (now() - start > maxMs) {
      return report("timeout", start, now, movesApplied);
    }
    if (isMatchEnded(state as ExtendedGameState)) {
      return report("match-ended", start, now, movesApplied);
    }
    if (!isAITurnToAct(state, aiTeam)) {
      return report(state.currentPlayer === aiTeam ? "no-ai-turn" : "turn-over", start, now, movesApplied);
    }

    const expectedRevision = revisionOf(state);
    const seed = `${seedPrefix ?? matchId}:choice:${expectedRevision}`;
    const { move, isAITurn } = computeAIMove({
      state,
      aiTeam,
      difficulty,
      seed,
    });
    if (!isAITurn) {
      return report("turn-over", start, now, movesApplied);
    }

    if (!move) return report("no-legal-move", start, now, movesApplied);
    const chosen = move;
    // Production dice are generated only after selection. Recorded dice drive replay.
    const actionRng = makeRNG(seedPrefix === undefined
      ? randomUUID()
      : `${seedPrefix}:dice:${expectedRevision}`);
    const recordedDice = recordDice(actionRng);
    let nextState: ExtendedGameState;
    try {
      nextState = applyMove(state, chosen, actionRng) as ExtendedGameState;
    } catch (err) {
      serverLog.error(`[ai-loop] ${matchId} applyMove failed`, err);
      return report("engine-error", start, now, movesApplied);
    }

    nextState = { ...nextState, commandRevision: expectedRevision + 1 } as ExtendedGameState;
    const matchEnded = isMatchEnded(nextState);
    // When the AI ends a half as kicker, it receives first on the next
    // drive. No human HTTP move will trigger the normal setup helper.
    const pre = nextState.preMatch;
    let placed: ExtendedGameState | undefined;
    if (!matchEnded && pre?.phase === "setup" &&
        pre.currentCoach === aiTeam && pre.receivingTeam === aiTeam) {
      const draft = validatePlayerPlacement(autoSetupAITeam(nextState, aiTeam));
      if (draft.preMatch.phase !== "setup" || draft.preMatch.currentCoach === aiTeam) {
        return report("engine-error", start, now, movesApplied);
      }
      placed = { ...draft, commandRevision: expectedRevision + 2 } as ExtendedGameState;
    }
    const finalState = placed ?? nextState;
    const owner = finalState.preMatch?.currentCoach ?? finalState.currentPlayer;
    const committed = await db.$transaction(async (tx) => {
      if (!(await lockActiveMatch(tx, matchId))) return false;
      const latest = await loadLatestGameState(tx, matchId);
      if (!latest || revisionOf(latest) !== expectedRevision || latest.currentPlayer !== aiTeam || !isAITurnToAct(latest, aiTeam)) return false;
      await persistAITurn(tx, matchId, aiUserId, chosen, nextState, recordedDice);
      if (placed) {
        await persistAITurn(tx, matchId, aiUserId, null, placed, []);
      }
      const selections = await tx.teamSelection.findMany({
        where: { matchId }, orderBy: { createdAt: "asc" }, select: { userId: true },
      });
      const now = new Date();
      await tx.match.update({
        where: { id: matchId },
        data: {
          ...(matchEnded ? { status: "ended" } : {}),
          currentTurnUserId: matchEnded ? null : selections[owner === "A" ? 0 : 1]?.userId ?? null,
          lastMoveAt: now,
          ...(match.mode === "async" ? {
            currentTurnDeadline: matchEnded ? null : computeDeadline(now, match.turnDeadlineHours),
          } : {}),
        },
      });
      return true;
    });
    if (!committed) return report("turn-over", start, now, movesApplied);
    broadcastGameState(matchId, nextState, chosen, aiUserId);
    if (placed) broadcastGameState(matchId, placed, { type: "validate-setup" }, aiUserId);
    state = finalState;
    movesApplied += 1;
    if (matchEnded) {
      broadcastMatchEnd(matchId, nextState);
      return report("match-ended", start, now, movesApplied);
    }
    if (finalState.preMatch?.phase === "setup") {
      return report("turn-over", start, now, movesApplied);
    }
    if (nextState.currentPlayer !== aiTeam) return report("turn-over", start, now, movesApplied);

    const nextHash = hashProgress(state);
    if (nextHash === prevHash) {
      stagnantCount += 1;
      if (stagnantCount >= 2) {
        return report("stagnation", start, now, movesApplied);
      }
    } else {
      stagnantCount = 0;
      prevHash = nextHash;
    }
  }
}

function report(
  abortReason: AILoopReport["abortReason"],
  start: number,
  now: () => number,
  movesApplied: number,
): AILoopReport {
  return { movesApplied, durationMs: now() - start, abortReason };
}

async function loadLatestGameState(
  db: PrismaLike,
  matchId: string,
): Promise<ExtendedGameState | null> {
  const turns = await db.turn.findMany({
    where: { matchId },
    orderBy: { number: "asc" },
  });
  const latest = [...turns].reverse().find((t: any) => t.payload?.gameState);
  if (!latest) return null;
  const raw = (latest as any).payload.gameState;
  return typeof raw === "string" ? JSON.parse(raw) : raw;
}

async function persistAITurn(
  db: PrismaLike,
  matchId: string,
  aiUserId: string,
  move: Move | null,
  gameState: ExtendedGameState,
  recordedDice: RecordedDie[],
): Promise<void> {
  const existing = await db.turn.findMany({
    where: { matchId },
    orderBy: { number: "asc" },
    select: { number: true },
  });
  const nextNumber = (existing[existing.length - 1]?.number ?? 0) + 1;
  await db.turn.create({
    data: {
      matchId,
      number: nextNumber,
      payload: {
        ...(move ? { type: "gameplay-move", move } : { type: "validate-setup" }),
        userId: aiUserId,
        gameState,
        ...(recordedDice.length ? {recordedDice} : {}),
        ai: true,
        timestamp: new Date().toISOString(),
      } as any,
    },
  });
}
