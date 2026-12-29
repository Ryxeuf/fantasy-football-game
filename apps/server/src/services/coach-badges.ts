import { prisma } from "../prisma";

export interface PublicCoachBadge {
  slug: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  awardedAt: string;
}

export async function listPublicCoachBadges(userId: string, now = new Date()): Promise<PublicCoachBadge[]> {
  const rows = await prisma.userBadge.findMany({
    where: {
      userId,
      revokedAt: null,
      user: { valid: true, privateProfile: false, deletedAt: null },
      badge: { isPublic: true, archived: false },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: {
      awardedAt: true,
      badge: { select: { slug: true, title: true, description: true, icon: true, color: true, category: true } },
    },
    orderBy: [{ badge: { sortOrder: "asc" } }, { awardedAt: "desc" }, { id: "asc" }],
  }) as Array<{ awardedAt: Date; badge: Omit<PublicCoachBadge, "awardedAt"> }>;
  return rows.map(({ badge, awardedAt }) => ({ ...badge, awardedAt: awardedAt.toISOString() }));
}
