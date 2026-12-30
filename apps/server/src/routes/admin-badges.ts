import { Router, type Response } from "express";
import { prisma } from "../prisma";
import { authUser, type AuthenticatedRequest } from "../middleware/authUser";
import { adminOnly } from "../middleware/adminOnly";
import { validate } from "../middleware/validate";
import { badgeCreateSchema, badgeUpdateSchema, badgeGrantSchema } from "../schemas/badge.schemas";
import { badgeRuleUpdateSchema, badgeRulePreviewSchema, badgeRuleApplySchema } from "../schemas/badge-rule.schemas";
import { parseBadgeRule, processBadgeRulePage } from "../services/badge-rules";
import { notifyCoachBadgeAward } from "../services/badge-notifications";
import { isKofiBadgeRule } from "../services/kofi-badge-metrics";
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
      include: { _count: { select: { awards: { where: { revokedAt: null } } } } },
    }) });
  } catch (e) { return fail(res, e); }
});

// Admin-only picker: private competitions are intentionally not eligible.
router.get("/competitions", async (_req, res) => {
  try {
    const [cups, seasons] = await Promise.all([
      prisma.cup.findMany({ where: { isPublic: true }, select: { id: true, name: true, status: true }, orderBy: { name: "asc" } }),
      prisma.leagueSeason.findMany({ where: { league: { isPublic: true } }, select: { id: true, name: true, status: true, league: { select: { name: true } } }, orderBy: { createdAt: "desc" } }),
    ]);
    return res.json({ cups, seasons });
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

router.put("/:badgeId/rule", validate(badgeRuleUpdateSchema), async (req: AuthenticatedRequest, res) => {
  try {
    const before = await prisma.badge.findUnique({ where: { id: req.params.badgeId } });
    if (!before) return res.status(404).json({ error: "Badge introuvable" });
    if (before.archived && req.body.enabled) return res.status(409).json({ error: "Badge archivé" });
    const badge = await prisma.badge.update({ where: { id: before.id }, data: {
      ruleDefinition: req.body.rule ? JSON.stringify(req.body.rule) : null, ruleEnabled: req.body.enabled,
    } });
    await safeRecordAdminActionFromRequest(prisma, req, {
      action: "badge.rule.update", entity: "Badge", entityId: badge.id, oldValue: before, newValue: badge,
    });
    return res.json({ badge });
  } catch (e) { return fail(res, e); }
});

async function rulePage(req: AuthenticatedRequest, res: Response, apply: boolean) {
  try {
    const badge = await prisma.badge.findUnique({ where: { id: req.params.badgeId } });
    if (!badge) return res.status(404).json({ error: "Badge introuvable" });
    const rule = parseBadgeRule(badge.ruleDefinition);
    if (!rule || badge.archived) return res.status(409).json({ error: "Règle absente, invalide ou badge archivé." });
    const version = badge.updatedAt.toISOString();
    if (apply && req.body.version !== version) return res.status(409).json({ error: "Le badge a changé : lancez un nouvel aperçu." });
    const result = await processBadgeRulePage([{ badge, rule }], req.body.cursor, req.user!.id, apply);
    return res.json({ ...result, version });
  } catch (e) { return fail(res, e); }
}
router.post("/:badgeId/rule/preview", validate(badgeRulePreviewSchema), (req: AuthenticatedRequest, res) => rulePage(req, res, false));
router.post("/:badgeId/rule/apply", validate(badgeRuleApplySchema), (req: AuthenticatedRequest, res) => rulePage(req, res, true));

router.get("/coaches/:userId", async (req, res) => {
  try {
    const user = await prisma.user.findFirst({
      where: { id: req.params.userId, deletedAt: null },
      select: { id: true, coachName: true },
    });
    if (!user) return res.status(404).json({ error: "Coach introuvable" });
    const awards = await prisma.userBadge.findMany({
      where: { userId: user.id, revokedAt: null }, include: { badge: true }, orderBy: { awardedAt: "desc" },
    });
    return res.json({ user, awards });
  } catch (e) { return fail(res, e); }
});

router.post("/coaches/:userId/:badgeId", validate(badgeGrantSchema), async (req: AuthenticatedRequest, res) => {
  try {
    const { userId, badgeId } = req.params;
    const user = await prisma.user.findFirst({ where: { id: userId, valid: true, deletedAt: null }, select: { id: true } });
    const badge = await prisma.badge.findUnique({ where: { id: badgeId }, select: { id: true, archived: true, ruleDefinition: true, title: true, isPublic: true } });
    if (!user || !badge) return res.status(404).json({ error: "Badge ou coach introuvable" });
    if (badge.archived) return res.status(409).json({ error: "Ce badge est archivé." });
    const rule = parseBadgeRule(badge.ruleDefinition);
    const data = { awardedById: req.user!.id, source: rule && isKofiBadgeRule(rule) ? "kofi" : "manual", awardedAt: new Date(),
      reason: req.body.reason || null, expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null, revokedAt: null };
    // A manual grant can explicitly restore a revoked badge, unlike automatic rules.
    const award = await prisma.$transaction(async (tx: any) => {
      const prior = await tx.userBadge.findUnique({ where: { userId_badgeId: { userId, badgeId } }, select: { source: true } });
      const restored = await tx.userBadge.updateMany({ where: { userId, badgeId, revokedAt: { not: null } }, data: { ...data, ...(prior?.source === "kofi" ? { source: "kofi" } : {}) } });
      if (restored.count) return tx.userBadge.findUnique({ where: { userId_badgeId: { userId, badgeId } } });
      return tx.userBadge.create({ data: { userId, badgeId, ...data } });
    });
    await safeRecordAdminActionFromRequest(prisma, req, {
      action: "badge.grant", entity: "UserBadge", entityId: award.id, newValue: award,
    });
    await notifyCoachBadgeAward(userId, badge);
    return res.status(201).json({ award });
  } catch (e) { return fail(res, e); }
});

router.delete("/coaches/:userId/:badgeId", async (req: AuthenticatedRequest, res) => {
  try {
    const { userId, badgeId } = req.params;
    const before = await prisma.userBadge.findUnique({ where: { userId_badgeId: { userId, badgeId } } });
    if (!before || before.revokedAt) return res.status(404).json({ error: "Attribution introuvable" });
    const revoked = await prisma.userBadge.updateMany({ where: { id: before.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!revoked.count) return res.status(404).json({ error: "Attribution introuvable" });
    await safeRecordAdminActionFromRequest(prisma, req, {
      action: "badge.revoke", entity: "UserBadge", entityId: before.id, oldValue: before,
    });
    return res.json({ success: true });
  } catch (e) { return fail(res, e); }
});

export default router;
