import type { BadgeMetric, BadgeRule } from "../schemas/badge-rule.schemas";

export type BadgeMetrics = Partial<Record<BadgeMetric, number>> & { competitions?: Record<string, number> };

export function competitionMetricKey(metric: string, id: string) { return metric + ":" + id; }

export function matchesBadgeRule(rule: BadgeRule, metrics: BadgeMetrics): boolean {
  if (!rule.conditions.length) return false;
  const results = rule.conditions.map(({ metric, operator, value, competitionId }) => {
    const actual = competitionId ? metrics.competitions?.[competitionMetricKey(metric, competitionId)] : metrics[metric];
    // Une donnée inconnue ne satisfait jamais une condition, y compris <=.
    if (actual === undefined || !Number.isFinite(actual) || actual < 0) return false;
    switch (operator) {
      case "gte": return actual >= value;
      case "lte": return actual <= value;
      case "eq": return actual === value;
    }
  });
  return rule.mode === "all" ? results.every(Boolean) : results.some(Boolean);
}
