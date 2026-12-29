import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../prisma", () => ({ prisma: {
  user: { findMany: vi.fn(), findFirst: vi.fn() },
  badge: { findFirst: vi.fn() },
  userBadge: { create: vi.fn() },
  $transaction: vi.fn(),
} }));
vi.mock("./achievements", () => ({ computeCoachMatchStats: vi.fn() }));
vi.mock("./audit-log", () => ({ recordAdminAction: vi.fn() }));
import { prisma } from "../prisma";
import { computeCoachMatchStats } from "./achievements";
import { recordAdminAction } from "./audit-log";
import { matchesBadgeRule } from "./badge-rule-evaluation";
import { parseBadgeRule, scanBadgeRules, awardRuleBadge } from "./badge-rules";
import { badgeRuleUpdateSchema, type BadgeRule } from "../schemas/badge-rule.schemas";

const rule: BadgeRule = { mode: "all", conditions: [{ metric: "accountDays", operator: "gte", value: 10 }] };
const badge = { id: "b", slug: "veteran", archived: false, ruleEnabled: true, ruleDefinition: JSON.stringify(rule), updatedAt: new Date("2026-12-29") };
const config = { badge, rule };
const coach = { id: "u", coachName: "Coach", createdAt: new Date("2026-01-01"), eloRating: 1000, leaderboardStatus: "visible", coachBadges: [] };
beforeEach(() => {
  vi.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: any) => fn(prisma));
  prisma.user.findFirst.mockResolvedValue({ id: "u" });
  prisma.badge.findFirst.mockResolvedValue({ id: "b" });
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
    prisma.userBadge.create.mockRejectedValue({ code: "P2002" });
    expect(await awardRuleBadge(config, "u", null)).toBe(false);
    expect(recordAdminAction).toHaveBeenCalledTimes(1);
  });
  it("does not grant a changed or archived rule", async () => {
    prisma.badge.findFirst.mockResolvedValue(null);
    expect(await awardRuleBadge(config, "u", null)).toBe(false);
    expect(prisma.userBadge.create).not.toHaveBeenCalled();
  });
});
