import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../prisma", () => ({ prisma: {
  user: { findMany: vi.fn(), findFirst: vi.fn() },
  badge: { findFirst: vi.fn(), findMany: vi.fn() },
  cupParticipant: { findMany: vi.fn() },
  leagueSeasonAward: { findFirst: vi.fn() },
  kofiTransaction: { findMany: vi.fn() },
  userBadge: { create: vi.fn() },
  $transaction: vi.fn(),
} }));
vi.mock("./achievements", () => ({ computeCoachMatchStats: vi.fn() }));
vi.mock("./audit-log", () => ({ recordAdminAction: vi.fn() }));
vi.mock("./badge-notifications", () => ({ notifyCoachBadgeAward: vi.fn() }));
import { notifyCoachBadgeAward } from "./badge-notifications";
import { prisma } from "../prisma";
import { computeCoachMatchStats } from "./achievements";
import { recordAdminAction } from "./audit-log";
import { matchesBadgeRule } from "./badge-rule-evaluation";
import { parseBadgeRule, scanBadgeRules, awardRuleBadge, evaluateKofiBadgesForCoach, safelyEvaluateKofiBadges } from "./badge-rules";
import { badgeRuleUpdateSchema, type BadgeRule } from "../schemas/badge-rule.schemas";

const rule: BadgeRule = { mode: "all", conditions: [{ metric: "accountDays", operator: "gte", value: 10 }] };
const badge = { id: "b", slug: "veteran", archived: false, ruleEnabled: true, ruleDefinition: JSON.stringify(rule), updatedAt: new Date("2026-12-29") };
const config = { badge, rule };
const coach = { id: "u", coachName: "Coach", createdAt: new Date("2026-01-01"), eloRating: 1000, leaderboardStatus: "visible", coachBadges: [] };
beforeEach(() => {
  vi.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: any) => fn(prisma));
  prisma.user.findFirst.mockResolvedValue({ id: "u" });
  prisma.badge.findFirst.mockResolvedValue({ id: "b", title: "Veteran", isPublic: true });
  prisma.userBadge.create.mockResolvedValue({ id: "a" });
});
describe("badge rule conditions", () => {
  it("supports AND and OR and never matches unavailable data", () => {
    const combined: BadgeRule = { mode: "all", conditions: [{ metric: "wins", operator: "gte", value: 10 }, { metric: "losses", operator: "lte", value: 5 }] };
    expect(matchesBadgeRule(combined, { wins: 10, losses: 5 })).toBe(true);
    expect(matchesBadgeRule(combined, { wins: 10 })).toBe(false);
    expect(matchesBadgeRule({ ...combined, mode: "any" }, { wins: 10 })).toBe(true);
    expect(matchesBadgeRule({ ...combined, mode: "any" }, {})).toBe(false);
  });
  it("rejects empty or arbitrary rules", () => {
    expect(parseBadgeRule('{"mode":"all","conditions":[]}')).toBeNull();
    expect(parseBadgeRule("not JSON")).toBeNull();
    expect(badgeRuleUpdateSchema.safeParse({ enabled: true, rule: null }).success).toBe(false);
    expect(badgeRuleUpdateSchema.safeParse({ enabled: true, rule: { ...rule, conditions: [{ metric: "eval", operator: "gte", value: 1 }] } }).success).toBe(false);
  });
});
describe("badge rule persistence", () => {
  it("preview is read-only and excludes all previous awards, including revocations", async () => {
    prisma.user.findMany.mockResolvedValue([coach, { ...coach, id: "revoked", coachBadges: [{ badgeId: "b" }] }]);
    const preview = await scanBadgeRules([config], undefined, new Date("2026-12-29"));
    expect(preview.eligible).toEqual([{ userId: "u", coachName: "Coach", badgeId: "b" }]);
    expect(prisma.userBadge.create).not.toHaveBeenCalled();
    expect(computeCoachMatchStats).not.toHaveBeenCalled();
    expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { valid: true, deletedAt: null }, take: 51 }));
  });
  it("does not award ELO badges to unranked coaches", async () => {
    prisma.user.findMany.mockResolvedValue([{ ...coach, leaderboardStatus: "hidden_admin" }]);
    const result = await scanBadgeRules([{ badge, rule: { mode: "all", conditions: [{ metric: "elo", operator: "lte", value: 1500 }] } }]);
    expect(result.eligible).toEqual([]);
  });
  it("uses strict match stats and fails closed on a DB error", async () => {
    prisma.user.findMany.mockResolvedValue([coach]);
    vi.mocked(computeCoachMatchStats).mockRejectedValue(new Error("db"));
    await expect(scanBadgeRules([{ badge, rule: { mode: "all", conditions: [{ metric: "wins", operator: "lte", value: 1 }] } }])).rejects.toThrow("db");
    expect(computeCoachMatchStats).toHaveBeenCalledWith("u", true);
    expect(prisma.userBadge.create).not.toHaveBeenCalled();
  });
  it("awards and audits in one transaction, duplicate races are harmless", async () => {
    expect(await awardRuleBadge(config, "u", null)).toBe(true);
    expect(prisma.userBadge.create).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "u", badgeId: "b", source: "rule" }) });
    expect(recordAdminAction).toHaveBeenCalledTimes(1);
    expect(notifyCoachBadgeAward).toHaveBeenCalledWith("u", { id: "b", title: "Veteran", isPublic: true });
    expect(vi.mocked(notifyCoachBadgeAward).mock.invocationCallOrder[0]).toBeGreaterThan(vi.mocked(recordAdminAction).mock.invocationCallOrder[0]);
    prisma.userBadge.create.mockRejectedValue({ code: "P2002" });
    expect(await awardRuleBadge(config, "u", null)).toBe(false);
    expect(recordAdminAction).toHaveBeenCalledTimes(1);
    expect(notifyCoachBadgeAward).toHaveBeenCalledTimes(1);
  });
  it("does not grant a changed or archived rule", async () => {
    prisma.badge.findFirst.mockResolvedValue(null);
    expect(await awardRuleBadge(config, "u", null)).toBe(false);
    expect(prisma.userBadge.create).not.toHaveBeenCalled();
  });
});

describe("Ko-fi badge recognition", () => {
  const supportRule: BadgeRule = { mode: "all", conditions: [{ metric: "kofiSupportPayments", operator: "gte", value: 1 }] };
  const supportBadge = { ...badge, ruleDefinition: JSON.stringify(supportRule) };
  const payment = { type: "Donation", isSubscriptionPayment: false, amountCents: 500 };

  it("historical linked one-off donations qualify without subscription, preview remains read-only", async () => {
    prisma.user.findMany.mockResolvedValue([coach]);
    prisma.kofiTransaction.findMany.mockResolvedValue([payment]);
    const preview = await scanBadgeRules([{ badge: supportBadge, rule: supportRule }]);
    expect(preview.eligible).toEqual([{ userId: "u", coachName: "Coach", badgeId: "b" }]);
    expect(prisma.kofiTransaction.findMany).toHaveBeenCalledWith({
      where: { userId: "u", type: { in: ["Donation", "Subscription"] }, amountCents: { gt: 0 } },
      select: { type: true, isSubscriptionPayment: true, amountCents: true },
    });
    expect(prisma.userBadge.create).not.toHaveBeenCalled();
    expect(computeCoachMatchStats).not.toHaveBeenCalled();
  });

  it("requires actual positive support even for a zero threshold or an OR rule", async () => {
    prisma.user.findMany.mockResolvedValue([coach]);
    prisma.kofiTransaction.findMany.mockResolvedValue([{ type: "Shop Order", amountCents: 500, isSubscriptionPayment: false }]);
    const zero: BadgeRule = { mode: "any", conditions: [{ metric: "kofiSupportPayments", operator: "gte", value: 0 }, { metric: "elo", operator: "gte", value: 0 }] };
    expect((await scanBadgeRules([{ badge: supportBadge, rule: zero }])).eligible).toEqual([]);
  });

  it("webhook evaluation awards with privacy-sensitive provenance, skips existing and revoked awards", async () => {
    prisma.badge.findMany.mockResolvedValue([supportBadge, badge]);
    prisma.user.findFirst.mockResolvedValue(coach);
    prisma.kofiTransaction.findMany.mockResolvedValue([payment]);
    await evaluateKofiBadgesForCoach("u");
    expect(prisma.userBadge.create).toHaveBeenCalledWith({ data: expect.objectContaining({ source: "kofi", userId: "u", badgeId: "b" }) });
    prisma.user.findFirst.mockResolvedValue({ ...coach, coachBadges: [{ badgeId: "b" }] });
    await evaluateKofiBadgesForCoach("u");
    expect(prisma.userBadge.create).toHaveBeenCalledTimes(1);
  });

  it("does not propagate post-payment badge failures", async () => {
    prisma.badge.findMany.mockRejectedValue(new Error("db"));
    await expect(safelyEvaluateKofiBadges("u")).resolves.toBeUndefined();
  });
});

describe("competition badge rules", () => {
  const event: BadgeRule = { mode: "all", conditions: [{ metric: "cupParticipant", operator: "eq", value: 1, competitionId: "kraken" }] };
  it("requires a specific competition and positive membership", () => {
    expect(parseBadgeRule(JSON.stringify(event))).toEqual(event);
    expect(parseBadgeRule(JSON.stringify({ ...event, conditions: [{ metric: "cupParticipant", operator: "eq", value: 1 }] }))).toBeNull();
    expect(parseBadgeRule(JSON.stringify({ ...event, conditions: [{ ...event.conditions[0], value: 0 }] }))).toBeNull();
    expect(matchesBadgeRule(event, { competitions: { "cupParticipant:other": 1 } })).toBe(false);
    expect(matchesBadgeRule(event, { competitions: { "cupParticipant:kraken": 1 } })).toBe(true);
  });
  it("uses only public closed events and caches membership per scan", async () => {
    prisma.user.findMany.mockResolvedValue([coach, { ...coach, id: "other" }]);
    prisma.cupParticipant.findMany.mockResolvedValue([{ team: { ownerId: "u" } }]);
    const preview = await scanBadgeRules([{ badge, rule: event }]);
    expect(preview.eligible.map(row => row.userId)).toEqual(["u"]);
    expect(prisma.cupParticipant.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.cupParticipant.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { cupId: "kraken", cup: { id: "kraken", isPublic: true, status: { in: ["terminee", "archivee"] } } } }));
    expect(computeCoachMatchStats).not.toHaveBeenCalled();
  });
});
