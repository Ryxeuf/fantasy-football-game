import { Router, type Response } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { authUser, type AuthenticatedRequest } from "../middleware/authUser";
import { validate } from "../middleware/validate";
import {
  updatePrivacySchema,
  type UpdatePrivacyInput,
} from "../schemas/auth.schemas";
import { exportUserData } from "../services/gdpr-export";
import { serverLog } from "../utils/server-log";
import { listOwnKofiBadges } from "../services/coach-badges";

/**
 * S26.3j — Toggle "Profil prive" RGPD pour `/coach/{slug}`.
 *
 * Met a jour `User.privateProfile` (true = profil retire de la lookup
 * publique, du sitemap, et 404 sur `GET /coach/:slug`).
 */
export async function handleUpdatePrivacy(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  try {
    const { privateProfile }: UpdatePrivacyInput = req.body;
    const updated = (await (prisma as unknown as {
      user: {
        update: (args: unknown) => Promise<{
          id: string;
          privateProfile: boolean;
        }>;
      };
    }).user.update({
      where: { id: req.user!.id },
      data: { privateProfile },
      select: { id: true, privateProfile: true },
    })) as { id: string; privateProfile: boolean };

    res
      .status(200)
      .json({ success: true, data: { privateProfile: updated.privateProfile } });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Erreur serveur";
    serverLog.error("[PUT /auth/me/privacy] error:", message);
    res.status(500).json({ success: false, error: message });
  }
}

/**
 * Sprint P (Lot P.A.3) — Export RGPD self-service.
 *
 * `GET /auth/me/gdpr-export` retourne le snapshot JSON complet des
 * donnees de l'user (article 15 RGPD : droit d'acces). Auth required.
 *
 * Format : JSON pretty (Content-Type application/json,
 * Content-Disposition attachment) avec nom `gdpr-<userId>-<date>.json`
 * pour faciliter le telechargement.
 */
export async function handleGdprExport(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = req.user!.id;
  try {
    const data = await exportUserData(userId);
    const safeId = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="gdpr-${safeId}-${dateStamp}.json"`,
    );
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(data);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Erreur serveur";
    serverLog.error("[GET /auth/me/gdpr-export] error:", message);
    res.status(500).json({ success: false, error: message });
  }
}

export const supporterBadgePrivacySchema = z.object({ publicSupporterBadges: z.boolean() }).strict();

export async function handleGetSupporterBadgePrivacy(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const user = await prisma.user.findFirst({ where: { id: req.user!.id, valid: true, deletedAt: null },
      select: { publicSupporterBadges: true } });
    if (!user) { res.status(404).json({ error: "Coach introuvable" }); return; }
    const badges = await listOwnKofiBadges(req.user!.id);
    res.setHeader("Cache-Control", "no-store");
    res.json({ publicSupporterBadges: user.publicSupporterBadges, badges });
  } catch {
    serverLog.error("[supporter-badges] lecture impossible");
    res.status(500).json({ error: "Erreur serveur" });
  }
}

export async function handleUpdateSupporterBadgePrivacy(req: AuthenticatedRequest, res: Response): Promise<void> {
  try {
    const { publicSupporterBadges } = req.body as z.infer<typeof supporterBadgePrivacySchema>;
    const updated = await prisma.user.updateMany({
      where: { id: req.user!.id, valid: true, deletedAt: null }, data: { publicSupporterBadges },
    });
    if (!updated.count) { res.status(404).json({ error: "Coach introuvable" }); return; }
    res.json({ publicSupporterBadges });
  } catch {
    serverLog.error("[supporter-badges] enregistrement impossible");
    res.status(500).json({ error: "Erreur serveur" });
  }
}

const router = Router();
router.get("/me/supporter-badges", authUser, handleGetSupporterBadgePrivacy);
router.put("/me/supporter-badges", authUser, validate(supporterBadgePrivacySchema), handleUpdateSupporterBadgePrivacy);
router.put(
  "/me/privacy",
  authUser,
  validate(updatePrivacySchema),
  handleUpdatePrivacy,
);
router.get("/me/gdpr-export", authUser, handleGdprExport);

export default router;
