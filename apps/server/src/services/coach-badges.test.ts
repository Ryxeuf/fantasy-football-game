import { describe, expect, it, vi, beforeEach } from "vitest";
vi.mock("../prisma", () => ({ prisma: { userBadge: { findMany: vi.fn() }, user: { findFirst: vi.fn(), updateMany: vi.fn() } } }));
import { prisma } from "../prisma";
import { listPublicCoachBadges, listOwnKofiBadges, getOwnCoachBadges, updateFeaturedCoachBadges, parseFeaturedSlugs } from "./coach-badges";

describe("public badges", () => {
  it("filters archived, private and expired awards in DB and returns only public metadata", async () => {
    const now = new Date("2026-12-29T12:00:00Z");
    const badge = { slug: "founder", title: "Founder", description: "", icon: "☕", color: "#C89B3C", category: "community" };
    prisma.userBadge.findMany.mockResolvedValue([{ badge, awardedAt: now, reason: "secret", awardedById: "admin" }]);
    expect(await listPublicCoachBadges("coach-1", now)).toEqual([{ ...badge, awardedAt: now.toISOString() }]);
    expect(prisma.userBadge.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: "coach-1", revokedAt: null, user: { valid: true, privateProfile: false, deletedAt: null },
        badge: { isPublic: true, archived: false },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        AND: [{ OR: [{ source: { not: "kofi" } }, { user: { publicSupporterBadges: true } }] }],
      },
      select: expect.objectContaining({ awardedAt: true }),
    }));
  });
});

it("allows a coach to view own Ko-fi awards without making them public", async () => {
  const now = new Date("2026-12-29");
  prisma.userBadge.findMany.mockResolvedValue([]);
  await listOwnKofiBadges("me", now);
  expect(prisma.userBadge.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
    where: expect.objectContaining({ userId: "me", source: "kofi", revokedAt: null, user: { valid: true, deletedAt: null } }),
  }));
});

describe("featured badges", () => {
  const now = new Date("2026-12-30");
  const row = (slug: string, source = "manual") => ({
    badge: { slug, title: slug, description: "", icon: "🏅", color: "#C89B3C", category: "community" },
    awardedAt: now, source,
  });
  beforeEach(() => {
    vi.resetAllMocks();
    prisma.user.findFirst.mockResolvedValue({ featuredCoachBadges: '["normal","kofi","revoked"]', privateProfile: false, publicSupporterBadges: false });
    prisma.userBadge.findMany.mockResolvedValue([row("normal"), row("kofi", "kofi")]);
    prisma.user.updateMany.mockResolvedValue({ count: 1 });
  });
  it("pins only visible awards and hides gaps in the public rank", async () => {
    prisma.userBadge.findMany.mockResolvedValue([
      { ...row("other"), user: { featuredCoachBadges: '["hidden","normal","other"]' } },
      { ...row("normal"), user: { featuredCoachBadges: '["hidden","normal","other"]' } },
    ]);
    const result = await listPublicCoachBadges("me", now);
    expect(result.map(b => [b.slug, b.featuredRank])).toEqual([["normal", 1], ["other", 2]]);
    expect(result[0]).not.toHaveProperty("user");
    expect(result[0]).not.toHaveProperty("source");
  });
  it("shows earned Ko-fi awards privately but excludes unconsented, expired or revoked favorites", async () => {
    const own = await getOwnCoachBadges("me", now);
    expect(own?.featuredSlugs).toEqual(["normal"]);
    expect(own?.badges.find(b => b.slug === "kofi")?.canFeature).toBe(false);
    expect(prisma.userBadge.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: "me", revokedAt: null, badge: { isPublic: true, archived: false }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }),
    }));
  });
  it("rejects foreign, hidden, duplicate or excessive slugs, permits valid order and clearing", async () => {
    for (const slugs of [["foreign"], ["kofi"], ["normal", "normal"], ["a", "b", "c", "d"]]) {
      expect(await updateFeaturedCoachBadges("me", slugs, now)).toBe("invalid");
    }
    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect(await updateFeaturedCoachBadges("me", ["normal"], now)).toBe("ok");
    expect(prisma.user.updateMany).toHaveBeenCalledWith({ where: { id: "me", valid: true, deletedAt: null }, data: { featuredCoachBadges: '["normal"]' } });
    expect(await updateFeaturedCoachBadges("me", [], now)).toBe("ok");
  });
  it("handles corrupted preferences safely", () => {
    expect(parseFeaturedSlugs("invalid")).toEqual([]);
    expect(parseFeaturedSlugs('["normal","normal"]')).toEqual([]);
  });
});
