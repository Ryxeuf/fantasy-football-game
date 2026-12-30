import { Router } from "express";
import { z } from "zod";
import { authUser, type AuthenticatedRequest } from "../middleware/authUser";
import { FriendlyError, invite, join, history } from "../services/friendly";
import { prisma } from "../prisma";

const router = Router();
router.use(authUser);
router.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
    res.json({ fixtures: await history(req.user!.id) });
  } catch (error) {
    next(error);
  }
});
const request = z
  .object({
    teamId: z.string().min(1).max(128),
    token: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();
router.post("/", async (req: AuthenticatedRequest, res, next) => {
  const parsed = request.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: "Invitation invalide." });
  const { teamId, token } = parsed.data;
  try {
    res.set("Cache-Control", "no-store");
    return res
      .status(201)
      .json(
        token
          ? await join(req.user!.id, teamId, token)
          : await invite(req.user!.id, teamId),
      );
  } catch (error) {
    if (error instanceof FriendlyError)
      return res.status(409).json({ error: error.message });
    next(error);
  }
});
router.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
  try {
    const { count } = await prisma.friendlyFixture.deleteMany({
      where: {
        id: req.params.id,
        homeTeam: { ownerId: req.user!.id },
        awayTeamId: null,
      },
    });
    res.status(count ? 200 : 409).json({ cancelled: !!count });
  } catch (error) {
    next(error);
  }
});
export default router;
