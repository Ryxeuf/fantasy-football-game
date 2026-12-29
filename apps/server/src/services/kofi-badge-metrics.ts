import type { BadgeMetric, BadgeRule } from "../schemas/badge-rule.schemas";

export const KOFI_BADGE_METRICS = ["kofiDonations", "kofiSubscriptionPayments", "kofiSupportPayments"] as const satisfies readonly BadgeMetric[];
const KOFI_METRIC_SET: ReadonlySet<BadgeMetric> = new Set(KOFI_BADGE_METRICS);

export function isKofiBadgeMetric(metric: BadgeMetric): boolean { return KOFI_METRIC_SET.has(metric); }

// Even a mixed OR rule can disclose support: all awards for such rules require consent.
export function isKofiBadgeRule(rule: BadgeRule): boolean {
  return rule.conditions.some(c => isKofiBadgeMetric(c.metric));
}

export interface KofiBadgePayment {
  type: string;
  isSubscriptionPayment: boolean;
  amountCents: number;
}

/** One row per verified Ko-fi transaction, already linked to the account.
 * Shop orders, commissions, zero amounts and legacy admin gifts are not support.
 * No exchange-rate conversion, and no private message, email or amount is returned.
 */
export function summarizeKofiBadgePayments(rows: readonly KofiBadgePayment[]) {
  let kofiDonations = 0, kofiSubscriptionPayments = 0;
  for (const row of rows) {
    if (!Number.isSafeInteger(row.amountCents) || row.amountCents <= 0) continue;
    if (row.type !== "Donation" && row.type !== "Subscription") continue;
    if (row.type === "Subscription" || row.isSubscriptionPayment) kofiSubscriptionPayments++;
    else kofiDonations++;
  }
  return { kofiDonations, kofiSubscriptionPayments, kofiSupportPayments: kofiDonations + kofiSubscriptionPayments };
}
