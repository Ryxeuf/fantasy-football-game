import { z } from "zod";

export const BADGE_METRICS = [
  "matchesPlayed", "wins", "draws", "losses", "touchdowns", "casualties",
  "onlineMatches", "leagueMatches", "cupMatches", "rostersPlayed", "accountDays", "elo",
  "kofiDonations", "kofiSubscriptionPayments", "kofiSupportPayments",
] as const;
export type BadgeMetric = typeof BADGE_METRICS[number];
export const conditionSchema = z.object({
  metric: z.enum(BADGE_METRICS),
  operator: z.enum(["gte", "lte", "eq"]),
  value: z.number().int().min(0).max(10000000),
}).strict();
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
