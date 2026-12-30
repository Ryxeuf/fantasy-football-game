import { prisma } from "../prisma";
import { featuredBadgesSchema, MAX_FEATURED_BADGES } from "../schemas/featured-badge.schemas";

export interface PublicCoachBadge {
  slug: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  category: string;
  rarity?: string;
  awardedAt: string;
  featuredRank?: number;
}

export function parseFeaturedSlugs(raw: unknown): string[] {
  try {
    const parsed = featuredBadgesSchema.safeParse({ slugs: typeof raw === "string" ? JSON.parse(raw) : [] });
    return parsed.success ? parsed.data.slugs : [];
  } catch { return []; }
}

export function prioritizeFeaturedBadges(badges: PublicCoachBadge[], featured: readonly string[]): PublicCoachBadge[] {
  const ordered = featured.flatMap(slug => {
    const badge = badges.find(b => b.slug === slug);
    return badge ? [badge] : [];
  }).map((badge, index) => ({ ...badge, featuredRank: index + 1 }));
  const selected = new Set(ordered.map(b => b.slug));
  return [...ordered, ...badges.filter(b => !selected.has(b.slug))];
}

export async function listPublicCoachBadges(userId: string, now = new Date()): Promise<PublicCoachBadge[]> {
  const rows = await prisma.userBadge.findMany({
    where: {
      userId,
      revokedAt: null,
      user: { valid: true, privateProfile: false, deletedAt: null },
      badge: { isPublic: true, archived: false },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      AND: [{ OR: [{ source: { not: "kofi" } }, { user: { publicSupporterBadges: true } }] }],
    },
    select: {
      awardedAt: true,
      user: { select: { featuredCoachBadges: true } },
      badge: { select: { slug: true, title: true, description: true, icon: true, color: true, category: true, rarity: true } },
    },
    orderBy: [{ badge: { sortOrder: "asc" } }, { awardedAt: "desc" }, { id: "asc" }],
  }) as Array<{ awardedAt: Date; badge: Omit<PublicCoachBadge, "awardedAt">; user?: { featuredCoachBadges: string } }>;
  return prioritizeFeaturedBadges(rows.map(({ badge, awardedAt }) => ({ ...badge, awardedAt: awardedAt.toISOString() })), parseFeaturedSlugs(rows[0]?.user?.featuredCoachBadges));
}

/** A coach can see their own earned public-catalogue Ko-fi badges even before opting in. */
export async function listOwnKofiBadges(userId: string, now = new Date()): Promise<PublicCoachBadge[]> {
  const rows = await prisma.userBadge.findMany({
    where: { userId, source: "kofi", revokedAt: null, user: { valid: true, deletedAt: null },
      badge: { isPublic: true, archived: false },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { awardedAt: true, badge: { select: { slug: true, title: true, description: true, icon: true, color: true, category: true, rarity: true } } },
    orderBy: [{ badge: { sortOrder: "asc" } }, { awardedAt: "desc" }, { id: "asc" }],
  }) as Array<{ awardedAt: Date; badge: Omit<PublicCoachBadge, "awardedAt"> }>;
  return rows.map(({ badge, awardedAt }) => ({ ...badge, awardedAt: awardedAt.toISOString() }));
}

type OwnBadge = PublicCoachBadge & { canFeature: boolean; requiresConsent: boolean };

/** Visible catalogue only; internal awards, expired and withdrawn awards are not shown. */
export async function getOwnCoachBadges(userId: string, now = new Date()) {
  const user = await prisma.user.findFirst({
    where: { id: userId, valid: true, deletedAt: null },
    select: { featuredCoachBadges: true, privateProfile: true, publicSupporterBadges: true },
  });
  if (!user) return null;
  const rows = await prisma.userBadge.findMany({
    where: { userId, revokedAt: null, badge: { isPublic: true, archived: false },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: { awardedAt: true, source: true,
      badge: { select: { slug: true, title: true, description: true, icon: true, color: true, category: true, rarity: true } } },
    orderBy: [{ badge: { sortOrder: "asc" } }, { awardedAt: "desc" }, { id: "asc" }],
  }) as Array<{ awardedAt: Date; source: string; badge: Omit<PublicCoachBadge, "awardedAt"> }>;
  const badges: OwnBadge[] = rows.map(({ badge, awardedAt, source }) => ({
    ...badge, awardedAt: awardedAt.toISOString(), requiresConsent: source === "kofi",
    canFeature: source !== "kofi" || user.publicSupporterBadges === true,
  }));
  const eligible = new Set(badges.filter(b => b.canFeature).map(b => b.slug));
  const featuredSlugs = parseFeaturedSlugs(user.featuredCoachBadges).filter(slug => eligible.has(slug));
  return { badges, featuredSlugs, maxFeatured: MAX_FEATURED_BADGES, privateProfile: !!user.privateProfile };
}

/** A single atomic preference write avoids exceeding the limit under concurrent requests.
 * Public reads independently recheck the award and privacy state, even if an award changes after validation.
 */
export async function updateFeaturedCoachBadges(userId: string, slugs: string[], now = new Date()): Promise<"ok" | "not_found" | "invalid"> {
  if (!featuredBadgesSchema.safeParse({ slugs }).success) return "invalid";
  const own = await getOwnCoachBadges(userId, now);
  if (!own) return "not_found";
  const eligible = new Set(own.badges.filter(b => b.canFeature).map(b => b.slug));
  if (slugs.some(slug => !eligible.has(slug))) return "invalid";
  const result = await prisma.user.updateMany({
    where: { id: userId, valid: true, deletedAt: null }, data: { featuredCoachBadges: JSON.stringify(slugs) },
  });
  return result.count ? "ok" : "not_found";
}
