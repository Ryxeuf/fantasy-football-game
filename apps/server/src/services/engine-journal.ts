import {
  applyMove,
  type ExtendedGameState,
  type Move,
  type RNG,
} from "@bb/game-engine";
import { actingCoach, finishTurnover, resolveAsync } from "./async-resolution";
import { revisionOf } from "./match-command";
import { recordDice } from "./roll-sequence";
import { isDeepStrictEqual } from "node:util";

export const engineVersion = "na-turn-v1";
export type Frame = {
  engineVersion: string;
  ruleset: string;
  actor: "A" | "B";
  revision: number;
  mode: "async" | "direct" | "direct-turnover";
  draws: number[];
};
export type Snapshot = {
  gameState: ExtendedGameState;
  resolutionReplay?: unknown;
};
export type Entry = Snapshot & {
  frame: Frame;
  move: Move;
  resolutionJournal?: unknown;
  recordedDice?: unknown;
};

export function persisted<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function replayStep(
  snapshot: Snapshot,
  move: Move,
  frame: Frame,
  ambiance: object = {},
) {
  const { gameState: state, resolutionReplay } = persisted(snapshot);
  const { revision, actor, mode, draws } = frame;
  const fail = (why: string): never => {
    throw new Error("Révision " + revision + " — " + why);
  };
  if (
    frame.engineVersion !== engineVersion ||
    frame.ruleset !== (state.ruleset ?? "season_3")
  )
    fail("version incompatible");
  if (revisionOf(state) !== revision || actingCoach(state) !== actor)
    fail("ordre ou coach invalide");
  if (!["async", "direct", "direct-turnover"].includes(mode))
    fail("mode inconnu");
  let cursor = 0;
  const rng: RNG = () => {
    const value = draws[cursor++];
    if (!Number.isFinite(value) || value < 0 || value >= 1)
      fail("tirage absent ou invalide");
    return value;
  };
  const recordedDice = recordDice(rng);
  const { state: next, metadata } =
    mode === "async"
      ? resolveAsync(
          state,
          persisted(move),
          actor,
          rng,
          revision,
          revision,
          resolutionReplay,
        )
      : {
          state: applyMove(state, persisted(move), rng) as ExtendedGameState,
          metadata: {},
        };
  const result = mode === "direct" ? next : finishTurnover(next, rng);
  if (cursor !== draws.length) fail("tirage inutilisé");
  return persisted({
    ...metadata,
    recordedDice,
    gameState: { ...result, ...ambiance, commandRevision: revision + 1 },
  }) as Snapshot & { recordedDice: unknown; resolutionJournal?: unknown };
}

export function verifyJournal(
  initial: Snapshot,
  entries: Entry[],
  ambiance: object = {},
) {
  let snapshot = persisted(initial);
  for (const entry of entries) {
    const next = replayStep(snapshot, entry.move, entry.frame, ambiance);
    for (const key of [
      "gameState",
      "resolutionReplay",
      "resolutionJournal",
      "recordedDice",
    ] as const) {
      const expected = entry[key] ?? (key === "recordedDice" ? [] : undefined);
      if (!isDeepStrictEqual(next[key], expected))
        throw new Error(
          "Révision " + entry.frame.revision + " — divergence " + key,
        );
    }
    snapshot = next;
  }
  return snapshot;
}
