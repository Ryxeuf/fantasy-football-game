import { describe, expect, it } from "vitest";
import { summarizeKofiBadgePayments } from "./kofi-badge-metrics";

describe("Ko-fi support metrics", () => {
  it("counts one-off donations and subscription payments but never shop orders, commissions, or zero amounts", () => {
    expect(summarizeKofiBadgePayments([
      { type: "Donation", isSubscriptionPayment: false, amountCents: 100 },
      { type: "Donation", isSubscriptionPayment: true, amountCents: 200 },
      { type: "Subscription", isSubscriptionPayment: true, amountCents: 500 },
      { type: "Shop Order", isSubscriptionPayment: false, amountCents: 500 },
      { type: "Commission", isSubscriptionPayment: true, amountCents: 100 },
      { type: "Donation", isSubscriptionPayment: false, amountCents: 0 },
      { type: "Donation", isSubscriptionPayment: false, amountCents: -1 },
    ])).toEqual({ kofiDonations: 1, kofiSubscriptionPayments: 2, kofiSupportPayments: 3 });
  });
  it("does not infer a payment from an admin gift or empty history", () => {
    expect(summarizeKofiBadgePayments([])).toEqual({ kofiDonations: 0, kofiSubscriptionPayments: 0, kofiSupportPayments: 0 });
  });
});
