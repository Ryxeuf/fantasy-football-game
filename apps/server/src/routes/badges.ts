import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { BADGE_RARITIES } from "../schemas/badge.schemas";
import { serverLog } from "../utils/server-log";

const router = Router();
const querySchema = z.object({
  q: z.string().trim().max(100).default(""),
  rarity: z.enum(BADGE_RARITIES).optional(),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});
router.get("/", async (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: "Filtres invalides." });
  const { q, rarity, offset, limit } = parsed.data;
  const now = new Date();
  const where = {
    isPublic: true, archived: false, discoverable: true,
    ...(rarity ? { rarity } : {}),
    ...(q ? { OR: [{ title: { contains: q } }, { description: { contains: q } }, { category: { contains: q } }, { slug: { contains: q } }] } : {}),
  };
  try {
    const [rows, total] = await Promise.all([
      prisma.badge.findMany({
        where, take: limit, skip: offset, orderBy: [{ sortOrder: "asc" }, { slug: "asc" }],
        select: {
          slug: true, title: true, description: true, icon: true, color: true, category: true, rarity: true,
          _count: { select: { awards: { where: {
            revokedAt: null, user: { valid: true, privateProfile: false, deletedAt: null },
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            AND: [{ OR: [{ source: { not: "kofi" } }, { user: { publicSupporterBadges: true } }] }],
          } } } },
        },
      }),
      prisma.badge.count({ where }),
    ]);
    const badges = rows.map(({ _count, ...badge }: { _count: { awards: number }; slug: string; title: string; description: string; icon: string; color: string; category: string; rarity: string }) => ({ ...badge, visibleHolders: _count.awards }));
    res.setHeader("Cache-Control", "no-store");
    return res.json({ badges, total, offset, limit });
  } catch (e) {
    serverLog.error("[badges-gallery]", e);
    return res.status(500).json({ error: "Galerie indisponible." });
  }
});
export default router;
