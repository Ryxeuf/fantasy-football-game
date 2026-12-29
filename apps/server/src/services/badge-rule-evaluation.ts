import type { BadgeMetric, BadgeRule } from "../schemas/badge-rule.schemas";

export type BadgeMetrics = Partial<Record<BadgeMetric, number>>;

export function matchesBadgeRule(rule: BadgeRule, metrics: BadgeMetrics): boolean {
  if (!rule.conditions.length) return false;
  const results = rule.conditions.map(({ metric, operator, value }) => {
    const actual = metrics[metric];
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
