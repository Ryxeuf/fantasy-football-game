import { describe, expect, it, vi } from "vitest";
vi.mock("../prisma", () => ({ prisma: { userBadge: { findMany: vi.fn() } } }));
import { prisma } from "../prisma";
import { listPublicCoachBadges } from "./coach-badges";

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
      },
      select: expect.objectContaining({ awardedAt: true }),
    }));
  });
});
