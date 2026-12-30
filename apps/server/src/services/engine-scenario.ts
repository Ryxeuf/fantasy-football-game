import { SKILLS_DEFINITIONS } from "@bb/game-engine";
import { setup, type Move, type ExtendedGameState } from "@bb/game-engine";
import { z } from "zod";
import { isDeepStrictEqual } from "node:util";
import {
  persisted,
  replayStep,
  verifyJournal,
  type Entry,
  type Snapshot,
} from "./engine-journal";
import { revisionOf } from "./match-command";

const skills = new Set(
  SKILLS_DEFINITIONS.flatMap((s) => [s.slug, s.nameFr, s.nameEn]),
);
const point = z.object({ x: z.number(), y: z.number() });
const sides = z.object({ teamA: z.number(), teamB: z.number() });
const player = z.object({
  team: z.enum(["A", "B"]),
  pos: point,
  ma: z.number(),
  st: z.number(),
  ag: z.number(),
  pa: z.number(),
  av: z.number(),
  pm: z.number(),
  skills: z.array(
    z.string().refine((value) => skills.has(value), "Compétence inconnue"),
  ),
  state: z
    .enum(["active", "stunned", "knocked_out", "casualty", "sent_off"])
    .optional(),
  gfiUsed: z.number().optional(),
  hasBall: z.boolean().optional(),
  stunned: z.boolean().optional(),
  isCaptain: z.boolean().optional(),
  isJourneyman: z.boolean().optional(),
  stunnedThisTurn: z.boolean().optional(),
});
const base = z.object({
  currentPlayer: z.enum(["A", "B"]),
  turn: z.number(),
  half: z.number(),
  width: z.number(),
  height: z.number(),
  ball: point.optional(),
  isTurnover: z.boolean(),
  teamRerolls: sides,
  apothecaryAvailable: sides,
  rerollUsedThisTurn: z.boolean(),
  commandRevision: z.number().optional(),
  teamBlitzCount: z.object({
    A: z.number().optional(),
    B: z.number().optional(),
  }),
  teamFoulCount: z.object({
    A: z.number().optional(),
    B: z.number().optional(),
  }),
});
type DecisionState = ExtendedGameState & {
  asyncDecision?: { id: string; coach: string; options: { id: string }[] };
};
function outcome(state: DecisionState) {
  return persisted({
    ...base.parse(state),
    score: sides.parse(state.score),
    players: state.players.map((p) => player.parse(p)),
    pending: state.asyncDecision && [
      state.asyncDecision.coach,
      state.asyncDecision.options.length,
    ],
  });
}

export function exportScenario(
  initial: Snapshot,
  entries: Entry[],
  ambiance: object = {},
) {
  verifyJournal(initial, entries, ambiance);
  const state = initial.gameState;
  if (
    !entries.length ||
    initial.resolutionReplay ||
    state.preMatch ||
    (state.ruleset ?? "season_3") !== "season_3"
  )
    throw new Error("Choisir un début d’action Saison 3");
  const ids = new Map(state.players.map((p, i) => [p.id, p.team + (i + 1)]));
  const alias = (id: string) => {
    const value = ids.get(id);
    if (!value) throw new Error("Joueur inconnu");
    return value;
  };
  const clean = {
    ...setup(),
    ...base.parse(state),
    ball: state.ball && point.parse(state.ball),
    ruleset: "season_3",
    score: sides.parse(state.score),
    teamNames: { teamA: "A", teamB: "B" },
    players: state.players.map((p, i) => ({
      ...player.parse(p),
      id: alias(p.id),
      name: alias(p.id),
      number: i + 1,
      position: "Lineman",
    })),
  } as ExtendedGameState;
  let previous: DecisionState = state;
  let current: Snapshot = { gameState: persisted(clean) };
  const steps = entries.map((entry) => {
    const { engineVersion, revision, actor, mode, draws } = entry.frame;
    const frame = {
      engineVersion,
      revision,
      actor,
      mode,
      draws,
      ruleset: "season_3",
    };
    const command = entry.move;
    function project(): Move {
      switch (command.type) {
        case "END_TURN":
          return { type: command.type };
        case "DECLARE_MOVE":
          return {
            type: command.type,
            playerId: alias(command.playerId),
            blitz: !!command.blitz,
          };
        case "MOVE":
          return {
            type: command.type,
            playerId: alias(command.playerId),
            to: point.parse(command.to),
          };
        case "BLOCK":
          return {
            type: command.type,
            playerId: alias(command.playerId),
            targetId: alias(command.targetId),
          };
        case "BLITZ":
          return {
            type: command.type,
            playerId: alias(command.playerId),
            targetId: alias(command.targetId),
            to: point.parse(command.to),
          };
        default: {
          const answer = command as unknown as {
            type: string;
            optionId: string;
          };
          const pending = (current.gameState as DecisionState).asyncDecision;
          const index =
            previous.asyncDecision?.options.findIndex(
              (o) => o.id === answer.optionId,
            ) ?? -1;
          if (answer.type !== "ANSWER_DECISION" || !pending?.options[index])
            throw new Error("Commande non exportable");
          return {
            type: "ANSWER_DECISION",
            decisionId: pending.id,
            optionId: pending.options[index].id,
          } as unknown as Move;
        }
      }
    }
    const move = project();
    current = replayStep(current, move, frame);
    if (
      !isDeepStrictEqual(outcome(current.gameState), outcome(entry.gameState))
    )
      throw new Error("Anonymisation incompatible à la révision " + revision);
    previous = entry.gameState;
    return { frame, move, ...current };
  });
  return persisted({ initial: { gameState: clean }, steps });
}

export function segment(
  rows: { payload: unknown }[],
  from: number,
  to: number,
) {
  let initial: Snapshot | undefined;
  const entries: Entry[] = [];
  for (const row of rows) {
    const data = row.payload as Entry | null;
    if (!data?.gameState) continue;
    const gameState =
      typeof data.gameState === "string"
        ? JSON.parse(data.gameState)
        : data.gameState;
    if (!initial) {
      if (revisionOf(gameState) === from)
        initial = { gameState, resolutionReplay: data.resolutionReplay };
      continue;
    }
    if (!data.frame)
      throw new Error("Journal incomplet ou antérieur à ENGINE-01");
    entries.push({ ...data, gameState });
    if (revisionOf(gameState) === to) return { initial, entries };
  }
  throw new Error("Intervalle de révisions absent");
}
