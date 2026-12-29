import {
  applyMove,
  PRO_ACTION_VERSION,
  isProActionMove,
  startProActionResolution,
  resumeProActionResolution,
  getLegalMoves,
  startBlockInjuryResolution,
  startDodgeResolution,
  resumeBlockResolution,
  resumeDodgeResolution,
  type Move,
  type ExtendedGameState,
} from "@bb/game-engine";

type Input = Parameters<typeof startDodgeResolution>;
type Answer = { type: string; decisionId?: string; optionId?: string };

export function actingCoach(state: any): "A" | "B" {
  return state.asyncDecision?.coach ?? state.currentPlayer;
}

export function resolveAsync(
  state: ExtendedGameState,
  move: Move,
  actor: Input[1],
  rng: Input[2],
  revision: number,
  expectedRevision: number | undefined,
  replay: any,
) {
  const pending = (state as any).asyncDecision;
  const answer = move as Answer;
  function run() {
    if (pending || replay || answer.type === "ANSWER_DECISION") {
      if (
        !pending ||
        !replay ||
        expectedRevision !== revision ||
        replay.revision !== revision ||
        pending.coach !== actor ||
        answer.type !== "ANSWER_DECISION" ||
        answer.decisionId !== pending.id ||
        typeof answer.optionId !== "string" ||
        !pending.options.some(
          (option: { id: string }) => option.id === answer.optionId,
        )
      ) {
        throw new Error("Décision périmée ou choix invalide.");
      }
      const token = { decisionId: pending.id, expectedRevision };
      if (replay.engineVersion === PRO_ACTION_VERSION || replay.engineVersion === "pro-action-v1" || replay.engineVersion === "pro-action-v2")
        return resumeProActionResolution(replay, actor, { ...token, optionId: answer.optionId }, rng);
      if (replay.command.type === "MOVE") {
        return resumeDodgeResolution(
          replay,
          actor,
          token,
          {
            type: "REROLL_CHOOSE",
            useReroll: answer.optionId === "accept-reroll",
          },
          rng,
        );
      }
      return resumeBlockResolution(
        replay,
        actor,
        { ...token, optionId: answer.optionId },
        rng,
      );
    }
    const start = {
      origin: state,
      originRevision: revision,
      commandId: "action-" + revision,
      format: (state as any).format ?? "bb11",
    };
    if (isProActionMove(move)) {
      const result = startProActionResolution({ ...start, command: move }, actor, rng);
      if (result.status !== "unsupported") return result;
    }
    if (move.type === "BLOCK")
      return startBlockInjuryResolution(
        { ...start, command: move },
        actor,
        rng,
      );
    if (move.type === "MOVE")
      return startDodgeResolution({ ...start, command: move }, actor, rng);
    return null;
  }
  const result = run();
  // Both adapters report unsupported during validation, before drawing dice.
  if (!result || result.status === "unsupported") {
    if (replay) throw new Error("Reprise non prise en charge.");
    return {
      state: applyMove(state, move, rng) as ExtendedGameState,
      metadata: result ? { resolution: "legacy-unsupported" } : {},
    };
  }
  if (result.status === "waiting") {
    return {
      state: {
        ...result.state,
        asyncDecision: result.decision,
      } as unknown as ExtendedGameState,
      metadata: { resolutionReplay: result.replay },
    };
  }
  if (result.status === "completed") {
    return {
      state: result.state as ExtendedGameState,
      metadata: { resolutionJournal: result.journal },
    };
  }
  throw new Error("Résolution refusée : " + result.code);
}

// Commit the handoff in the same revision, after any outstanding decision.
export function finishTurnover(state: ExtendedGameState, rng: Input[2]) {
  if (!state.isTurnover || state.gamePhase === "ended" ||
      ("asyncDecision" in state && state.asyncDecision)) return state;
  const moves = getLegalMoves(state);
  if (moves.length !== 1 || moves[0].type !== "END_TURN") return state;
  return applyMove(state, { type: "END_TURN" }, rng) as ExtendedGameState;
}


