import { z } from "zod";

export const joinMatchSchema = z.object({
  matchId: z.string().min(1, "matchId requis"),
});

export const acceptMatchSchema = z.object({
  matchId: z.string().min(1, "matchId requis"),
});

export const routeSchema = z.object({
  requestId: z.string().trim().min(1).max(128),
  expectedRevision: z.number().int().nonnegative(),
  playerId: z.string().min(1).max(128),
  steps: z.array(z.object({
    x: z.number().int().nonnegative(),
    y: z.number().int().nonnegative(),
  }).strict()).min(2).max(16),
}).strict();

export const moveSchema = z.object({
  requestId: z.string().min(1).max(128).optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  move: z
    .object({
      type: z.string().min(1, "move requis avec un type valide"),
    })
    .passthrough(),
});

export const chooseTeamSchema = z.object({
  matchId: z.string().min(1, "matchId requis"),
  teamId: z.string().min(1, "teamId requis"),
});

export const createMatchSchema = z.object({
  mode: z.enum(["realtime", "async"]).optional(),
  turnDeadlineHours: z.union([z.literal(24), z.literal(48), z.literal(72)]).optional(),
  terrainSkin: z.enum(["grass","ruins","snow","goat"]).optional(),
  turnTimerEnabled: z.boolean().optional(),
  // N.2 — Mode simplifie pour debutants : leverager SIMPLIFIED_RULES.
  rulesMode: z.enum(['full', 'simplified']).optional(),
});

const positionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

const playerPositionSchema = z.object({
  playerId: z.string(),
  x: z.number(),
  y: z.number(),
});

export const validateSetupSchema = z.object({
  placedPlayers: z.array(z.any()),
  playerPositions: z.array(playerPositionSchema),
});

export const placeKickoffBallSchema = z.object({
  position: positionSchema,
});

// Practice vs AI — online match variant.
const aiDifficultyValues = ["easy", "medium", "hard"] as const;

export const createPracticeOnlineMatchSchema = z.object({
  terrainSkin: z.enum(["grass","ruins","snow","goat"]).optional(),
  userTeamId: z.string().min(1, "userTeamId est requis"),
  difficulty: z.enum(aiDifficultyValues, {
    message: "difficulty doit etre easy, medium ou hard",
  }),
  aiRosterSlug: z.string().optional(),
  userSide: z.enum(["A", "B"]).optional(),
  seed: z.string().max(200).optional(),
});
