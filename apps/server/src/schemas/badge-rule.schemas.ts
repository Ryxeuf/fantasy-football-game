import { z } from "zod";

export const BADGE_METRICS = [
  "matchesPlayed", "wins", "draws", "losses", "touchdowns", "casualties",
  "onlineMatches", "leagueMatches", "cupMatches", "rostersPlayed", "accountDays", "elo",
  "cupParticipant", "cupChampion", "leagueSeasonParticipant", "leagueSeasonChampion",
  "kofiDonations", "kofiSubscriptionPayments", "kofiSupportPayments",
] as const;
export type BadgeMetric = typeof BADGE_METRICS[number];
export const COMPETITION_BADGE_METRICS = ["cupParticipant", "cupChampion", "leagueSeasonParticipant", "leagueSeasonChampion"] as const;
export const isCompetitionBadgeMetric = (metric: string): boolean => (COMPETITION_BADGE_METRICS as readonly string[]).includes(metric);
export const conditionSchema = z.object({
  metric: z.enum(BADGE_METRICS),
  operator: z.enum(["gte", "lte", "eq"]),
  value: z.number().int().min(0).max(10000000),
  competitionId: z.string().trim().min(1).max(100).optional(),
}).strict().refine(c => isCompetitionBadgeMetric(c.metric)
  ? !!c.competitionId && c.operator === "eq" && c.value === 1
  : c.competitionId === undefined, "Une compétition est requise et la condition doit être égale à 1.");
export const ruleSchema = z.object({
  mode: z.enum(["all", "any"]),
  conditions: z.array(conditionSchema).min(1).max(10),
}).strict();
export type BadgeRule = z.infer<typeof ruleSchema>;
export const badgeRuleUpdateSchema = z.object({
  enabled: z.boolean(),
  rule: ruleSchema.nullable(),
}).strict().refine(v => !v.enabled || v.rule !== null, "Une règle est requise pour activer l'attribution automatique.");
export const badgeRulePreviewSchema = z.object({
  cursor: z.string().min(1).max(100).optional(),
}).strict();
export const badgeRuleApplySchema = badgeRulePreviewSchema.extend({
  version: z.string().datetime(),
});
