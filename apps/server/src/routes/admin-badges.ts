import { Router, type Response } from "express";
import { prisma } from "../prisma";
import { authUser, type AuthenticatedRequest } from "../middleware/authUser";
import { adminOnly } from "../middleware/adminOnly";
import { validate } from "../middleware/validate";
import { badgeCreateSchema, badgeUpdateSchema, badgeGrantSchema } from "../schemas/badge.schemas";
import { safeRecordAdminActionFromRequest } from "../services/audit-log";
import { serverLog } from "../utils/server-log";

const router = Router();
router.use(authUser, adminOnly);
function fail(res: Response, error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  if (code === "P2002") return res.status(409).json({ error: "Ce badge ou cette attribution existe déjà." });
  if (code === "P2025" || code === "P2003") return res.status(404).json({ error: "Badge ou coach introuvable." });
  serverLog.error("[admin-badges]", error);
  return res.status(500).json({ error: "Erreur serveur" });
}

router.get("/", async (_req, res) => {
  try {
    return res.json({ badges: await prisma.badge.findMany({
      orderBy: [{ sortOrder: "asc" }, { slug: "asc" }],
      include: { _count: { select: { awards: true } } },
    }) });
  } catch (e) { return fail(res, e); }
});

router.post("/", validate(badgeCreateSchema), async (req: AuthenticatedRequest, res) => {
  try {
    const badge = await prisma.badge.create({ data: req.body });
    await safeRecordAdminActionFromRequest(prisma, req, {
      action: "badge.create", entity: "Badge", entityId: badge.id, newValue: badge,
    });
    return res.status(201).json({ badge });
  } catch (e) { return fail(res, e); }
});

router.patch("/:badgeId", validate(badgeUpdateSchema), async (req: AuthenticatedRequest, res) => {
  try {
    const before = await prisma.badge.findUnique({ where: { id: req.params.badgeId } });
    if (!before) return res.status(404).json({ error: "Badge introuvable" });
    const badge = await prisma.badge.update({ where: { id: before.id }, data: req.body });
    await safeRecordAdminActionFromRequest(prisma, req, {
      action: "badge.update", entity: "Badge", entityId: badge.id, oldValue: before, newValue: badge,
    });
    return res.json({ badge });
  } catch (e) { return fail(res, e); }
});

router.get("/coaches/:userId", async (req, res) => {
  try {
    const user = await prisma.user.findFirst({
      where: { id: req.params.userId, deletedAt: null },
      select: { id: true, coachName: true },
    });
    if (!user) return res.status(404).json({ error: "Coach introuvable" });
    const awards = await prisma.userBadge.findMany({
      where: { userId: user.id }, include: { badge: true }, orderBy: { awardedAt: "desc" },
    });
    return res.json({ user, awards });
  } catch (e) { return fail(res, e); }
});

router.post("/coaches/:userId/:badgeId", validate(badgeGrantSchema), async (req: AuthenticatedRequest, res) => {
  try {
    const { userId, badgeId } = req.params;
    const user = await prisma.user.findFirst({ where: { id: userId, valid: true, deletedAt: null }, select: { id: true } });
    const badge = await prisma.badge.findUnique({ where: { id: badgeId }, select: { id: true, archived: true } });
    if (!user || !badge) return res.status(404).json({ error: "Badge ou coach introuvable" });
    if (badge.archived) return res.status(409).json({ error: "Ce badge est archivé." });
    const award = await prisma.userBadge.create({
      data: { userId, badgeId, awardedById: req.user!.id, source: "manual",
        reason: req.body.reason || null, expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null },
    });
    await safeRecordAdminActionFromRequest(prisma, req, {
      action: "badge.grant", entity: "UserBadge", entityId: award.id, newValue: award,
    });
    return res.status(201).json({ award });
  } catch (e) { return fail(res, e); }
});

router.delete("/coaches/:userId/:badgeId", async (req: AuthenticatedRequest, res) => {
  try {
    const { userId, badgeId } = req.params;
    const before = await prisma.userBadge.findUnique({ where: { userId_badgeId: { userId, badgeId } } });
    if (!before) return res.status(404).json({ error: "Attribution introuvable" });
    await prisma.userBadge.delete({ where: { id: before.id } });
    await safeRecordAdminActionFromRequest(prisma, req, {
      action: "badge.revoke", entity: "UserBadge", entityId: before.id, oldValue: before,
    });
    return res.json({ success: true });
  } catch (e) { return fail(res, e); }
});

export default router;
