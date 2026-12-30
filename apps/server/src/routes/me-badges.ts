import { Router } from "express";
import { authUser, type AuthenticatedRequest } from "../middleware/authUser";
import { validate } from "../middleware/validate";
import { featuredBadgesSchema, type FeaturedBadgesInput } from "../schemas/featured-badge.schemas";
import { getOwnCoachBadges, updateFeaturedCoachBadges } from "../services/coach-badges";
import { serverLog } from "../utils/server-log";

const router = Router();
router.use(authUser);
router.get("/", async (req: AuthenticatedRequest, res) => {
  try {
    const result = await getOwnCoachBadges(req.user!.id);
    if (!result) return res.status(404).json({ error: "Coach introuvable." });
    res.setHeader("Cache-Control", "no-store");
    return res.json(result);
  } catch (e) { serverLog.error("[me-badges] lecture impossible", e); return res.status(500).json({ error: "Erreur serveur." }); }
});
router.put("/featured", validate(featuredBadgesSchema), async (req: AuthenticatedRequest, res) => {
  try {
    const { slugs }: FeaturedBadgesInput = req.body;
    const result = await updateFeaturedCoachBadges(req.user!.id, slugs);
    if (result === "not_found") return res.status(404).json({ error: "Coach introuvable." });
    if (result === "invalid") return res.status(400).json({ error: "Un badge sélectionné n’est plus disponible." });
    return res.json({ featuredSlugs: slugs });
  } catch (e) { serverLog.error("[me-badges] sauvegarde impossible", e); return res.status(500).json({ error: "Erreur serveur." }); }
});
export default router;
