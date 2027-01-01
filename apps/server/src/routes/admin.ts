import { onEngineMatchEnded } from "../services/engine-sheet-hook";
import { matchHistory, matchAmbiance, ambianceSchema } from "../services/match-ambiance";
import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../prisma";
import { authUser } from "../middleware/authUser";
import { adminOnly } from "../middleware/adminOnly";
import { sessionOnly } from "../middleware/sessionOnly";
import { normalizeRoles } from "../utils/roles";
import { validate, validateQuery } from "../middleware/validate";
import { generateTempPassword } from "../services/temp-password";
import {
  signImpersonationToken,
  IMPERSONATION_TOKEN_TTL_SECONDS,
} from "../services/auth-tokens";
import { getRefreshTokenStore } from "./auth";
import {
  adminUsersQuerySchema,
  adminMatchesQuerySchema,
  adminTeamsQuerySchema,
  updateUserRoleSchema,
  updateUserPatreonSchema,
  updateUserValidSchema,
  updateUserLeaderboardStatusSchema,
  updateMatchStatusSchema,
  adminMatchForfeitSchema,
  adminMatchCancelSchema,
  adminUserBanSchema,
} from "../schemas/admin.schemas";
import { buildPlayerCareerTotals } from "../services/player-career-loader";
import { serverLog } from "../utils/server-log";
import {
  safeRecordAdminActionFromRequest,
  type RecordAdminActionInput,
} from "../services/audit-log";
import type { AuthenticatedRequest } from "../middleware/authUser";
import { revertPlayerStatusesBySource } from "../services/player-status";
import {
  enrichTeamStarPlayers,
  listOwnerTeams,
  listTeamCompetitions,
} from "../services/admin-team-detail";
import {
  buildAdminTeamsWhere,
  type AdminTeamsDeletedScope,
} from "../services/admin-teams-list";
import {
  adminSoftDeleteTeam,
  restoreTeam,
  TeamDeleteError,
} from "../services/team-delete";
import { updateTeamValues } from "../utils/team-values";
import { ENGINE_VER as GAME_ENGINE_VER, type Ruleset } from "@bb/game-engine";
import { ENGINE_VER as SIM_ENGINE_VER } from "@bb/sim-engine";

const router = Router();

router.use(authUser, adminOnly);

/**
 * S27.6.4 — Helper local : on delegue au wrapper partage
 * `safeRecordAdminActionFromRequest` afin de partager le meme
 * comportement "log + swallow" avec `admin-data.ts`.
 */
async function safeAudit(
  req: AuthenticatedRequest,
  partial: Omit<RecordAdminActionInput, "userId" | "ipAddress" | "userAgent">,
): Promise<void> {
  await safeRecordAdminActionFromRequest(prisma, req, partial);
}

/**
 * Versions actives des moteurs de simulation (game-engine = règles de match,
 * sim-engine = orchestrateur de saisons). Exposées séparément de `/stats`
 * pour permettre un affichage permanent (sidebar admin) sans tirer toutes
 * les agrégations Prisma à chaque render.
 */
router.get("/engine-versions", (_req, res) => {
  res.json({
    gameEngine: GAME_ENGINE_VER,
    simEngine: SIM_ENGINE_VER,
  });
});

// Route améliorée pour lister les utilisateurs avec statistiques
router.get("/users", validateQuery(adminUsersQuerySchema), async (req, res) => {
  try {
    const {
      search = "",
      role = "",
      sortBy = "createdAt",
      sortOrder = "desc",
      page = "1",
      limit = "50",
    } = req.query;

    const pageNum = parseInt(page as string, 10) || 1;
    const limitNum = parseInt(limit as string, 10) || 50;
    const skip = (pageNum - 1) * limitNum;

    // Construire les filtres
    const where: any = {};
    if (search) {
      // Adapter selon le type de base de données
      const isPostgres = process.env.TEST_SQLITE !== "1";
      const searchMode = isPostgres ? { mode: "insensitive" as const } : {};
      where.OR = [
        { email: { contains: search as string, ...searchMode } },
        { name: { contains: search as string, ...searchMode } },
      ];
    }
    if (role) {
      // Compat : filtrer sur le rôle principal ET la liste des rôles
      where.OR = [
        ...(where.OR ?? []),
        { role },
        { roles: { has: role } },
      ];
    }

    // Compter le total
    const total = await prisma.user.count({ where });

    // Récupérer les utilisateurs avec leurs statistiques
    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        roles: true,
        patreon: true,
        valid: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            teams: true,
            matches: true,
            createdMatches: true,
            teamSelections: true,
            createdLocalMatches: true,
          },
        },
      },
      orderBy: { [sortBy as string]: sortOrder as "asc" | "desc" },
      skip,
      take: limitNum,
    });

    const usersWithRoles = users.map((u: typeof users[number]) => ({
      ...u,
      roles: normalizeRoles((u as any).roles ?? u.role),
    }));

    res.json({
      users: usersWithRoles,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (e) {
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la récupération des utilisateurs" });
  }
});

// Route pour obtenir les détails complets d'un utilisateur
router.get("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        roles: true,
        patreon: true,
        valid: true,
        bannedAt: true,
        bannedUntil: true,
        banReason: true,
        deletedAt: true,
        deletionReason: true,
        leaderboardStatus: true,
        leaderboardStatusReason: true,
        leaderboardStatusUpdatedAt: true,
        leaderboardStatusUpdatedBy: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        teams: {
          select: {
            id: true,
            name: true,
            roster: true,
            createdAt: true,
            _count: { select: { players: true } },
          },
          orderBy: { createdAt: "desc" },
        },
        matches: {
          select: {
            id: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 10,
        },
        createdMatches: {
          select: {
            id: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 10,
        },
        _count: {
          select: {
            teams: true,
            matches: true,
            createdMatches: true,
            teamSelections: true,
            createdLocalMatches: true,
          },
        },
      },
    });

    if (!user) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }

    const userWithRoles = {
      ...user,
      roles: normalizeRoles((user as any).roles ?? user.role),
    };

    res.json({ user: userWithRoles });
  } catch (e) {
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la récupération de l'utilisateur" });
  }
});

// Route pour modifier le rôle d'un utilisateur.
// Refusée à une clé API (`sessionOnly`) : promouvoir un compte jetable
// donnerait un accès admin qui survit à la révocation de la clé.
router.patch("/users/:id/role", sessionOnly, validate(updateUserRoleSchema), async (req, res) => {
  try {
    const { id } = req.params;
    const { role, roles } = req.body;

    const rolesArray: string[] = Array.isArray(roles)
      ? roles
      : role
        ? [role]
        : [];

    const allowedRoles = ["user", "admin", "moderator"];

    if (
      rolesArray.length === 0 ||
      !rolesArray.every((r) => allowedRoles.includes(r))
    ) {
      return res.status(400).json({ error: "Rôle invalide" });
    }

    // Empêcher de modifier son propre rôle
    if ((req as any).user?.id === id) {
      return res.status(400).json({ error: "Vous ne pouvez pas modifier votre propre rôle" });
    }

    const primaryRole = rolesArray.includes("admin") ? "admin" : "user";

    const previous = await prisma.user.findUnique({
      where: { id },
      select: { role: true, roles: true },
    });

    const user = await prisma.user.update({
      where: { id },
      data: { role: primaryRole, roles: rolesArray },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        roles: true,
        patreon: true,
        valid: true,
      },
    });

    const userWithRoles = {
      ...user,
      roles: normalizeRoles(user.roles ?? user.role),
    };

    await safeAudit(req, {
      action: "user.role.update",
      entity: "User",
      entityId: id,
      oldValue: previous,
      newValue: { role: user.role, roles: user.roles },
    });

    res.json({ user: userWithRoles });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la modification du rôle" });
  }
});

// Route pour modifier le statut Patreon d'un utilisateur
router.patch("/users/:id/patreon", validate(updateUserPatreonSchema), async (req, res) => {
  try {
    const { id } = req.params;
    const { patreon } = req.body;

    const previous = await prisma.user.findUnique({
      where: { id },
      select: { patreon: true },
    });

    const user = await prisma.user.update({
      where: { id },
      data: { patreon },
      select: { id: true, email: true, name: true, role: true, patreon: true, valid: true },
    });

    await safeAudit(req, {
      action: "user.patreon.update",
      entity: "User",
      entityId: id,
      oldValue: previous,
      newValue: { patreon: user.patreon },
    });

    res.json({ user });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la modification du statut Patreon" });
  }
});

// Route pour modifier le statut de validation d'un utilisateur.
// Refusée à une clé API (`sessionOnly`) : une clé fuitée pourrait sinon
// désactiver son propre propriétaire et l'exclure.
router.patch("/users/:id/valid", sessionOnly, validate(updateUserValidSchema), async (req, res) => {
  try {
    const { id } = req.params;
    const { valid } = req.body;

    const previous = await prisma.user.findUnique({
      where: { id },
      select: { valid: true },
    });

    const user = await prisma.user.update({
      where: { id },
      data: { valid },
      select: { id: true, email: true, name: true, role: true, patreon: true, valid: true },
    });

    await safeAudit(req, {
      action: "user.valid.update",
      entity: "User",
      entityId: id,
      oldValue: previous,
      newValue: { valid: user.valid },
    });

    res.json({ user });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la modification du statut de validation" });
  }
});

/**
 * Modifie le statut de visibilite ELO d'un utilisateur.
 *
 * `visible` (defaut) = le joueur apparait dans le leaderboard et sa
 * section ELO est visible sur son profil public.
 * `hidden_admin` = retire du leaderboard ELO + ELO et historique ELO
 * masques sur `/coach/{slug}` ; un badge "Non classe" s'affiche en
 * remplacement. Le profil reste visible (succes, equipes, etc.).
 *
 * Reason optionnelle, stockee en clair pour audit interne. L'audit log
 * trace systematiquement le changement (oldValue / newValue).
 */
router.patch(
  "/users/:id/leaderboard-status",
  validate(updateUserLeaderboardStatusSchema),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { status, reason }: {
        status: "visible" | "hidden_admin";
        reason?: string;
      } = req.body;
      const adminId = (req as AuthenticatedRequest).user?.id ?? null;

      const previous = await prisma.user.findUnique({
        where: { id },
        select: {
          leaderboardStatus: true,
          leaderboardStatusReason: true,
          leaderboardStatusUpdatedAt: true,
          leaderboardStatusUpdatedBy: true,
        },
      });

      if (!previous) {
        return res.status(404).json({ error: "Utilisateur non trouvé" });
      }

      const user = await prisma.user.update({
        where: { id },
        data: {
          leaderboardStatus: status,
          // Pour "visible" on efface la raison (elle n'a de sens que pour un masquage).
          leaderboardStatusReason: status === "visible" ? null : (reason ?? null),
          leaderboardStatusUpdatedAt: new Date(),
          leaderboardStatusUpdatedBy: adminId,
        },
        select: {
          id: true,
          email: true,
          coachName: true,
          leaderboardStatus: true,
          leaderboardStatusReason: true,
          leaderboardStatusUpdatedAt: true,
          leaderboardStatusUpdatedBy: true,
        },
      });

      await safeAudit(req, {
        action: "user.leaderboardStatus.update",
        entity: "User",
        entityId: id,
        oldValue: previous,
        newValue: {
          leaderboardStatus: user.leaderboardStatus,
          leaderboardStatusReason: user.leaderboardStatusReason,
        },
      });

      res.json({ user });
    } catch (e: unknown) {
      const err = e as { code?: string };
      if (err.code === "P2025") {
        return res.status(404).json({ error: "Utilisateur non trouvé" });
      }
      serverLog.error(e);
      res
        .status(500)
        .json({ error: "Erreur lors de la modification du statut de classement" });
    }
  },
);

/**
 * Lot P.B.4 — Bannir un utilisateur (temporaire ou permanent).
 *
 * Un ban temporaire est exprime en `durationDays` (>= 1). Un ban permanent
 * passe une duree absente ou nulle, et est materialise par une date tres
 * lointaine (year 9999) pour unifier la verification au login (compare a now()).
 *
 * Refuse de se bannir soi-meme pour eviter le lock-out admin. Idempotent :
 * appeler /ban sur un user deja banni etend (ne remet pas a zero) la duree
 * tout en mettant a jour `banReason`.
 */
router.post("/users/:id/ban", validate(adminUserBanSchema), async (req, res) => {
  try {
    const { id } = req.params;
    const { reason, durationDays }: { reason: string; durationDays?: number } = req.body;

    if ((req as AuthenticatedRequest).user?.id === id) {
      return res.status(400).json({ error: "Vous ne pouvez pas vous bannir vous-meme" });
    }

    const previous = await prisma.user.findUnique({
      where: { id },
      select: { bannedAt: true, bannedUntil: true, banReason: true, role: true, roles: true },
    });

    if (!previous) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }

    const now = new Date();
    const PERMANENT_BAN_END = new Date("9999-12-31T23:59:59.999Z");
    const newBannedUntil =
      !durationDays || durationDays === 0
        ? PERMANENT_BAN_END
        : new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

    // Si deja banni avec une fin > newBannedUntil, garde la plus longue.
    const effectiveUntil =
      previous.bannedUntil && previous.bannedUntil.getTime() > newBannedUntil.getTime()
        ? previous.bannedUntil
        : newBannedUntil;

    // BUG fix audit round 8 (HIGH/race) : avant, `update` inconditionnel
    // sur les champs ban. Deux admins simultanes pouvaient computer
    // `effectiveUntil` contre le meme `previous.bannedUntil` et le 2e
    // ecraser le 1er. Ex: admin A applique 30j, admin B applique 7j en
    // simultane → si B finit apres, le ban est 7j au lieu de la plus
    // longue (30j) car B a lu previous.bannedUntil AVANT le write de A.
    // Fix : `updateMany` avec WHERE optimistic-lock sur les valeurs
    // courantes de `bannedUntil` / `bannedAt`. Si count===0, le row a
    // change entre read et write → retry une fois (idempotent — au pire
    // les 2 admins applicent leur ban et la 2e iteration prend en
    // compte la fin du 1er).
    const updateResult = await prisma.user.updateMany({
      where: {
        id,
        // Optimistic-lock : assert que personne d'autre n'a touche
        // bannedUntil entre le read et le write.
        bannedUntil: previous.bannedUntil,
      },
      data: {
        bannedAt: previous.bannedAt ?? now,
        bannedUntil: effectiveUntil,
        banReason: reason,
      },
    });
    if (updateResult.count === 0) {
      // Un autre admin a deja modifie le ban. Renvoie 409 pour que
      // l'admin retry avec la version fraiche.
      return res.status(409).json({
        error:
          "Le ban a ete modifie par un autre admin pendant cette operation. Recharge la page et reessaye.",
      });
    }
    // Re-fetch pour la response (updateMany ne renvoie pas la row).
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        coachName: true,
        bannedAt: true,
        bannedUntil: true,
        banReason: true,
      },
    });
    if (!user) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }

    await safeAudit(req, {
      action: "user.ban",
      entity: "User",
      entityId: id,
      oldValue: previous,
      newValue: {
        bannedAt: user.bannedAt,
        bannedUntil: user.bannedUntil,
        banReason: user.banReason,
        durationDays: durationDays ?? 0,
      },
    });

    res.json({ user });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors du bannissement" });
  }
});

/**
 * Lot P.B.4 — Lever le bannissement d'un utilisateur.
 *
 * Idempotent : si le user n'est pas banni, no-op (200 ok). Audit log
 * trace l'etat precedent pour pouvoir tracer un debannissement abusif.
 */
router.post("/users/:id/unban", async (req, res) => {
  try {
    const { id } = req.params;

    const previous = await prisma.user.findUnique({
      where: { id },
      select: { bannedAt: true, bannedUntil: true, banReason: true },
    });

    if (!previous) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }

    const user = await prisma.user.update({
      where: { id },
      data: { bannedAt: null, bannedUntil: null, banReason: null },
      select: {
        id: true,
        email: true,
        coachName: true,
        bannedAt: true,
        bannedUntil: true,
        banReason: true,
      },
    });

    await safeAudit(req, {
      action: "user.unban",
      entity: "User",
      entityId: id,
      oldValue: previous,
      newValue: { bannedAt: null, bannedUntil: null, banReason: null },
    });

    res.json({ user });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors du debannissement" });
  }
});

/**
 * Lot P.C.2 — Admin password reset override.
 *
 * Genere un mot de passe temporaire cryptographiquement sur (16 chars,
 * politique de complexite garantie), update le passwordHash bcrypt,
 * marque `mustChangePassword=true`, revoque toutes les sessions actives
 * du user (refresh tokens) et retourne le password en clair UNE FOIS
 * dans la reponse pour transmission out-of-band (chat support, e-mail
 * manuel).
 *
 * Refuse de reset son propre password via cette voie : un admin doit
 * passer par /auth/change-password.
 *
 * Audit log strict : trace l'identite admin via safeAudit. Le password
 * temporaire n'est jamais persiste en clair.
 *
 * Refuse a une cle API (`sessionOnly`) : le mot de passe rendu en clair
 * ouvrirait un compte (possiblement admin) qui survit a la revocation.
 */
router.post("/users/:id/password-reset", sessionOnly, async (req, res) => {
  try {
    const { id } = req.params;

    if ((req as AuthenticatedRequest).user?.id === id) {
      return res.status(400).json({
        error: "Utilisez /auth/change-password pour votre propre compte",
      });
    }

    const user = await prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true, coachName: true },
    });

    if (!user) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }

    const tempPassword = generateTempPassword(16);
    const passwordHash = await bcrypt.hash(tempPassword, 10);

    await prisma.user.update({
      where: { id },
      data: { passwordHash, mustChangePassword: true },
    });

    // Revoque toutes les sessions actives — force re-login avec le temp
    // password. Le change-password handler resettera mustChangePassword.
    try {
      await getRefreshTokenStore().revokeAllForUser(id);
    } catch (revokeErr) {
      // Pas bloquant : si la revocation echoue, le password est deja
      // change, donc les tokens existants seront refuses au prochain
      // refresh par le check de validite du compte.
      serverLog.error("[admin.password-reset] revoke tokens failed:", revokeErr);
    }

    await safeAudit(req, {
      action: "user.password.reset",
      entity: "User",
      entityId: id,
      // Ne JAMAIS logger le password en clair. On trace uniquement
      // l'execution de l'action.
      newValue: { mustChangePassword: true, sessionsRevoked: true },
    });

    res.json({
      user: { id: user.id, email: user.email, coachName: user.coachName },
      tempPassword,
    });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors du reset du mot de passe" });
  }
});

/**
 * « Se connecter en tant que » — impersonation admin.
 *
 * Un admin obtient un access token court (1h, cf.
 * IMPERSONATION_TOKEN_TTL_SECONDS) signe pour l'utilisateur cible. Le token
 * porte le claim `act` = id de l'admin (tracabilite) et `imp: true`. AUCUN
 * refresh token n'est emis : la session usurpee expire d'elle-meme et ne peut
 * pas etre prolongee silencieusement. Le token herite des roles de la CIBLE
 * (l'admin n'a que les droits de l'utilisateur pendant l'impersonation).
 *
 * Gardes : on refuse de s'impersonner soi-meme, un compte soft-delete ou un
 * compte banni (memes regles que /auth/login qui rejetterait ces comptes).
 * L'action est tracee dans l'audit log (jamais le token en clair).
 *
 * Refusee a une cle API (`sessionOnly`) : le JWT emis survivrait a la
 * revocation de la cle (change OpenSpec `admin-api-keys`).
 */
router.post("/users/:id/impersonate", sessionOnly, async (req, res) => {
  try {
    const { id } = req.params;
    const adminId = (req as AuthenticatedRequest).user?.id;

    if (adminId === id) {
      return res.status(400).json({
        error: "Vous ne pouvez pas vous connecter en tant que vous-même",
      });
    }

    const target = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        coachName: true,
        role: true,
        roles: true,
        deletedAt: true,
        bannedUntil: true,
      },
    });

    if (!target) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    if (target.deletedAt) {
      return res.status(400).json({
        error: "Impossible de se connecter en tant qu'un compte supprimé",
      });
    }
    if (target.bannedUntil && target.bannedUntil.getTime() > Date.now()) {
      return res.status(400).json({
        error: "Impossible de se connecter en tant qu'un compte banni",
      });
    }

    const roles = normalizeRoles(
      (target as { roles?: string[] | null }).roles ?? target.role,
    );
    const token = signImpersonationToken({
      sub: target.id,
      role: roles[0] ?? "user",
      roles,
      act: adminId!,
    });

    await safeAudit(req, {
      action: "user.impersonate",
      entity: "User",
      entityId: id,
      // Ne JAMAIS logger le token. On trace l'admin et la cible.
      newValue: { impersonatorId: adminId },
    });

    res.json({
      token,
      expiresIn: IMPERSONATION_TOKEN_TTL_SECONDS,
      impersonatedUser: {
        id: target.id,
        email: target.email,
        coachName: target.coachName,
        roles,
      },
    });
  } catch (e) {
    serverLog.error("[admin.impersonate]", e);
    res.status(500).json({ error: "Erreur lors de la connexion en tant que cet utilisateur" });
  }
});

// Route pour supprimer un utilisateur
/**
 * Lot P.A.2 — Soft-delete d'un utilisateur.
 *
 * Au lieu d'un hard delete (qui casse les FK audit log, replays, ELO
 * snapshots), on flag `User.deletedAt = now()` + `deletionReason`. Le
 * compte ne peut plus se logger (cf. /auth/login), n'apparait plus dans
 * les recherches publiques (coach search, friend search), mais les
 * references historiques restent intactes.
 *
 * Pour annuler une suppression, /admin/users/:id/restore. Pour purger
 * definitivement (anonymisation), lot RGPD dedie a venir.
 *
 * La raison est optionnelle (suffit a tracer ce qu'a fait l'admin via
 * l'audit log). On accepte aussi le body vide pour back-compat avec les
 * clients qui n'envoient rien.
 */
router.delete("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 500) : null;

    // Empêcher de supprimer son propre compte
    if ((req as any).user?.id === id) {
      return res.status(400).json({ error: "Vous ne pouvez pas supprimer votre propre compte" });
    }

    const previous = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        roles: true,
        patreon: true,
        valid: true,
        deletedAt: true,
        deletionReason: true,
      },
    });

    if (!previous) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    if (previous.deletedAt) {
      return res
        .status(409)
        .json({ error: "Compte deja supprime" });
    }

    const now = new Date();
    await prisma.user.update({
      where: { id },
      data: {
        deletedAt: now,
        deletionReason: reason,
      },
    });

    await safeAudit(req, {
      action: "user.delete",
      entity: "User",
      entityId: id,
      oldValue: previous,
      newValue: { deletedAt: now, deletionReason: reason },
    });

    res.json({ ok: true, deletedAt: now.toISOString() });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la suppression de l'utilisateur" });
  }
});

/**
 * Lot P.A.2 — Restaure un compte soft-deleted.
 *
 * Idempotent strict : 409 si le compte n'a jamais ete supprime (pour
 * eviter qu'un click accidentel modifie un compte actif). 404 si user
 * inexistant.
 */
router.post("/users/:id/restore", async (req, res) => {
  try {
    const { id } = req.params;

    const previous = await prisma.user.findUnique({
      where: { id },
      select: { deletedAt: true, deletionReason: true },
    });

    if (!previous) {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    if (!previous.deletedAt) {
      return res
        .status(409)
        .json({ error: "Compte deja actif, rien a restaurer" });
    }

    await prisma.user.update({
      where: { id },
      data: { deletedAt: null, deletionReason: null },
    });

    await safeAudit(req, {
      action: "user.restore",
      entity: "User",
      entityId: id,
      oldValue: previous,
      newValue: { deletedAt: null, deletionReason: null },
    });

    res.json({ ok: true });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Utilisateur non trouvé" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la restauration" });
  }
});

router.get("/matches", validateQuery(adminMatchesQuerySchema), async (req, res) => {
  try {
    const {
      limit,
      status,
      search = "",
      sortBy = "createdAt",
      sortOrder = "desc",
      page = "1",
    } = req.query;
    const limitNum = limit ? parseInt(limit as string, 10) : 50;
    const pageNum = parseInt(page as string, 10) || 1;
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (status) {
      where.status = status as string;
    }
    if (search) {
      const searchStr = search as string;
      where.OR = [
        { id: { contains: searchStr } },
        { seed: { contains: searchStr } },
        { status: { contains: searchStr } },
        { creator: { coachName: { contains: searchStr, mode: "insensitive" } } },
        { creator: { email: { contains: searchStr, mode: "insensitive" } } },
        {
          teamSelections: {
            some: {
              OR: [
                { user: { coachName: { contains: searchStr, mode: "insensitive" } } },
                { teamRef: { name: { contains: searchStr, mode: "insensitive" } } },
              ],
            },
          },
        },
      ];
    }

    const total = await prisma.match.count({ where });

    const matches = await prisma.match.findMany({
      where,
      select: {
        id: true,
        status: true,
        seed: true,
        createdAt: true,
        lastMoveAt: true,
        currentTurnUserId: true,
        forfeitedAt: true,
        forfeitWinnerSide: true,
        forfeitReason: true,
        cancelledAt: true,
        cancelReason: true,
        creator: {
          select: { id: true, email: true, coachName: true },
        },
        teamSelections: {
          orderBy: { createdAt: "asc" },
          include: {
            user: { select: { id: true, coachName: true, email: true } },
            teamRef: { select: { id: true, name: true, roster: true } },
          },
        },
        _count: {
          select: { turns: true, players: true },
        },
      },
      orderBy: { [sortBy as string]: sortOrder as "asc" | "desc" },
      skip,
      take: limitNum,
    });

    // Count by status
    const [pendingCount, prematchCount, prematchSetupCount, activeCount, endedCount, cancelledCount] =
      await Promise.all([
        prisma.match.count({ where: { status: "pending" } }),
        prisma.match.count({ where: { status: "prematch" } }),
        prisma.match.count({ where: { status: "prematch-setup" } }),
        prisma.match.count({ where: { status: "active" } }),
        prisma.match.count({ where: { status: "ended" } }),
        prisma.match.count({ where: { status: "cancelled" } }),
      ]);

    res.json({
      matches,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
      statusCounts: {
        pending: pendingCount,
        prematch: prematchCount,
        "prematch-setup": prematchSetupCount,
        active: activeCount,
        ended: endedCount,
        cancelled: cancelledCount,
      },
    });
  } catch (e: any) {
    serverLog.error("Erreur lors de la récupération des parties:", e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// Détails d'un match spécifique
router.get("/matches/:id/history", async (req, res) => {
  const matchId = req.params.id;
  const offset = Number(req.query.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) return res.status(400).json({error:"Page invalide"});
  try {
    const match = await prisma.match.findUnique({where:{id:matchId}, select:{id:true}});
    if (!match) return res.status(404).json({error:"Partie introuvable"});
    const options = await prisma.turn.findMany({ where:{matchId,number:{lte:0}}, orderBy:{number:"asc"} });
    const skip = Math.max(0, offset - 1);
    const rows = await prisma.turn.findMany({ where:{matchId}, orderBy:[{number:"asc"},{id:"asc"}],
      skip, take: 26 + offset - skip });
    const history = matchHistory(rows).slice(offset - skip);
    return res.json({settings:{terrainSkin:"grass",soundPack:"classic",musicEnabled:true,...matchAmbiance(options)},
      history:history.slice(0,25), next:history.length > 25 ? offset + 25 : null });
  } catch (error) {
    serverLog.error(error);
    return res.status(500).json({error:"Lecture du journal impossible"});
  }
});

router.patch("/matches/:id/ambiance", async (req, res) => {
  const matchId = req.params.id;
  const parsed = ambianceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Options de match invalides"});
  try {
    const updated = await prisma.$transaction(async (tx: typeof prisma) => {
      if (!await tx.match.findUnique({where:{id:matchId}, select:{id:true}})) return false;
      const rows = await tx.turn.findMany({where:{matchId,number:{lte:0}},orderBy:{number:"asc"}});
      const row = rows.find((t: {payload:unknown}) => (t.payload as any)?.type === "match-options");
      const payload = { ...(row?.payload as any), type:"match-options", ...parsed.data,
        ambianceVersion:new Date().toISOString() };
      if (row) await tx.turn.update({where:{id:row.id},data:{payload}});
      else await tx.turn.create({data:{matchId,number:-1,payload}});
      return true;
    }, {isolationLevel:"Serializable"});
    if (!updated) return res.status(404).json({error:"Partie introuvable"});
    await safeAudit(req, {action:"match.ambiance.update", entity:"Match", entityId:matchId, newValue:parsed.data});
    return res.json({settings:parsed.data});
  } catch (error) {
    serverLog.error(error);
    return res.status(500).json({error:"Enregistrement impossible"});
  }
});

router.get("/matches/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const match = await prisma.match.findUnique({
      where: { id },
      include: {
        creator: {
          select: { id: true, email: true, coachName: true },
        },
        players: {
          select: { id: true, email: true, coachName: true },
        },
        teamSelections: {
          orderBy: { createdAt: "asc" },
          include: {
            user: { select: { id: true, coachName: true, email: true } },
            teamRef: { select: { id: true, name: true, roster: true } },
          },
        },
        turns: {
          orderBy: { number: "desc" },
          take: 10,
          select: {
            id: true,
            number: true,
            createdAt: true,
            payload: true,
          },
        },
        _count: {
          select: { turns: true, players: true, teamSelections: true },
        },
      },
    });

    if (!match) {
      return res.status(404).json({ error: "Partie non trouvée" });
    }

    res.json({ match });
  } catch (e) {
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la récupération de la partie" });
  }
});

// Modifier le statut d'un match
router.patch("/matches/:id/status", validate(updateMatchStatusSchema), async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const previous = await prisma.match.findUnique({
      where: { id },
      select: { status: true },
    });

    const match = await prisma.match.update({
      where: { id },
      data: { status },
      select: { id: true, status: true },
    });

    await safeAudit(req, {
      action: "match.status.update",
      entity: "Match",
      entityId: id,
      oldValue: previous,
      newValue: { status: match.status },
    });

    res.json({ match });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Partie non trouvée" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la modification du statut" });
  }
});

/**
 * Lot P.B.4 — Forfait force par un admin (no-show, comportement toxique...).
 *
 * Passe le match a `status="ended"` et trace le forfait dans
 * `forfeitedAt` / `forfeitWinnerSide` / `forfeitReason`. La raison est
 * obligatoire pour la tracabilite audit log. Le winner cote ne fait pas
 * de change directe sur le score (Turn payload) : c'est une decision
 * administrative qui prime, exposee en UI admin via les nouveaux champs.
 *
 * Refuse si le match est deja `cancelled` ou deja `forfeitedAt != null`.
 */
router.post(
  "/matches/:id/forfeit",
  validate(adminMatchForfeitSchema),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { winnerSide, reason }: {
        winnerSide: "A" | "B";
        reason: string;
      } = req.body;

      const previous = await prisma.match.findUnique({
        where: { id },
        select: {
          status: true,
          forfeitedAt: true,
          forfeitWinnerSide: true,
          forfeitReason: true,
          cancelledAt: true,
        },
      });

      if (!previous) {
        return res.status(404).json({ error: "Partie non trouvée" });
      }
      if (previous.cancelledAt) {
        return res
          .status(409)
          .json({ error: "Le match est deja annule, impossible de forfaiter" });
      }
      if (previous.forfeitedAt) {
        return res
          .status(409)
          .json({ error: "Le match a deja ete forfeite" });
      }

      const now = new Date();
      const match = await prisma.match.update({
        where: { id },
        data: {
          status: "ended",
          forfeitedAt: now,
          forfeitWinnerSide: winnerSide,
          forfeitReason: reason,
        },
        select: {
          id: true,
          status: true,
          forfeitedAt: true,
          forfeitWinnerSide: true,
          forfeitReason: true,
        },
      });

      await onEngineMatchEnded(id);
      await safeAudit(req, {
        action: "match.forfeit",
        entity: "Match",
        entityId: id,
        oldValue: previous,
        newValue: {
          status: match.status,
          forfeitedAt: match.forfeitedAt,
          forfeitWinnerSide: match.forfeitWinnerSide,
          forfeitReason: match.forfeitReason,
        },
      });

      res.json({ match });
    } catch (e: any) {
      if (e.code === "P2025") {
        return res.status(404).json({ error: "Partie non trouvée" });
      }
      serverLog.error(e);
      res.status(500).json({ error: "Erreur lors du forfait" });
    }
  },
);

/**
 * Ressuscite les joueurs tues par un match en ligne qu'on annule/supprime.
 *
 * La reversion est VERIFIEE : seuls les joueurs dont le statut courant a ete
 * pose par CE match sont ressuscites (cf. `services/player-status.ts`). La
 * valeur d'equipe est recalculee pour les equipes touchees. Best-effort : un
 * echec ne doit pas empecher l'annulation elle-meme.
 */
async function revertMatchDeaths(
  matchId: string,
  actorUserId?: string,
): Promise<string[]> {
  try {
    const { revertedIds, teamIds } = await revertPlayerStatusesBySource({
      source: "online_match",
      sourceId: matchId,
      kind: "death",
      actorUserId,
    });
    for (const teamId of teamIds) {
      await updateTeamValues(prisma, teamId);
    }
    return revertedIds;
  } catch (e) {
    serverLog.error(
      `[admin] reversion des morts impossible pour le match ${matchId}`,
      e,
    );
    return [];
  }
}


/**
 * Filtre « la liste `roles` contient admin », portable entre les deux
 * schémas.
 *
 * `User.roles` est un `String[]` en Postgres (filtre `has`) mais une CHAÎNE
 * JSON dans le miroir SQLite des tests, où `has` n'existe pas : la requête y
 * levait un `PrismaClientValidationError` et `/admin/stats` renvoyait 500.
 * On choisit le filtre d'après le client effectivement chargé (même signal
 * que `prisma.ts`), ce qui laisse le chemin Postgres strictement inchangé et
 * évite de charger tous les utilisateurs en mémoire pour les compter.
 */
function adminRolesFilter(): Record<string, unknown> {
  return process.env.TEST_SQLITE === "1"
    ? { roles: { contains: "admin" } }
    : { roles: { has: "admin" } };
}

/**
 * Lot P.B.4 — Annulation administrative d'un match (bug, exploit, etc.).
 *
 * Passe le match a `status="cancelled"` + trace metadata. La raison est
 * obligatoire pour la tracabilite audit log. Distinct du forfait : un
 * cancel implique qu'il n'y a pas de vainqueur. Refuse si deja forfeite
 * ou deja cancelled (idempotence stricte).
 */
router.post(
  "/matches/:id/cancel",
  validate(adminMatchCancelSchema),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { reason }: { reason: string } = req.body;

      const previous = await prisma.match.findUnique({
        where: { id },
        select: {
          status: true,
          forfeitedAt: true,
          cancelledAt: true,
          cancelReason: true,
        },
      });

      if (!previous) {
        return res.status(404).json({ error: "Partie non trouvée" });
      }
      if (previous.forfeitedAt) {
        return res
          .status(409)
          .json({ error: "Le match est deja forfeite, impossible d'annuler" });
      }
      if (previous.cancelledAt) {
        return res
          .status(409)
          .json({ error: "Le match a deja ete annule" });
      }

      const now = new Date();
      const match = await prisma.match.update({
        where: { id },
        data: {
          status: "cancelled",
          cancelledAt: now,
          cancelReason: reason,
        },
        select: {
          id: true,
          status: true,
          cancelledAt: true,
          cancelReason: true,
        },
      });

      // Le match n'a plus eu lieu : on ressuscite les joueurs qu'il a tues.
      // La reversion est verifiee (provenance `online_match` + matchId), donc
      // un joueur re-tue depuis par un autre match reste mort.
      const revertedDeaths = await revertMatchDeaths(
        id,
        (req as AuthenticatedRequest).user?.id,
      );

      await safeAudit(req, {
        action: "match.cancel",
        entity: "Match",
        entityId: id,
        oldValue: previous,
        newValue: {
          status: match.status,
          cancelledAt: match.cancelledAt,
          cancelReason: match.cancelReason,
          revertedDeaths,
        },
      });

      res.json({ match, revertedDeaths });
    } catch (e: any) {
      if (e.code === "P2025") {
        return res.status(404).json({ error: "Partie non trouvée" });
      }
      serverLog.error(e);
      res.status(500).json({ error: "Erreur lors de l'annulation" });
    }
  },
);

// Supprimer un match et ses données associées
router.delete("/matches/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const match = await prisma.match.findUnique({
      where: { id },
      select: { id: true, status: true, seed: true, createdAt: true },
    });

    if (!match) {
      return res.status(404).json({ error: "Partie non trouvée" });
    }

    // Le match disparait : ses morts aussi (reversion verifiee AVANT la
    // suppression, tant que la provenance est encore lisible).
    const revertedDeaths = await revertMatchDeaths(
        id,
        (req as AuthenticatedRequest).user?.id,
      );

    // Supprimer dans l'ordre: turns, selections, relation joueurs, puis match
    await prisma.turn.deleteMany({ where: { matchId: id } });
    await prisma.teamSelection.deleteMany({ where: { matchId: id } });
    await (prisma as any).$executeRawUnsafe(
      `DELETE FROM "_MatchToUser" WHERE "A" = $1 OR "B" = $1`,
      id,
    );
    await prisma.match.delete({ where: { id } });

    await safeAudit(req, {
      action: "match.delete",
      entity: "Match",
      entityId: id,
      oldValue: match,
      newValue: revertedDeaths.length > 0 ? { revertedDeaths } : null,
    });

    res.json({ ok: true, revertedDeaths });
  } catch (e: any) {
    if (e.code === "P2025") {
      return res.status(404).json({ error: "Partie non trouvée" });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la suppression de la partie" });
  }
});

// Purge toutes les parties (matches, turns, selections et liens joueurs)
router.post("/matches/purge", async (req, res) => {
  try {
    const matchCount = await prisma.match.count();
    await prisma.turn.deleteMany({});
    await prisma.teamSelection.deleteMany({});
    // Supprimer les relations dans la table de jonction _MatchToUser
    await (prisma as any).$executeRawUnsafe('DELETE FROM "_MatchToUser"');
    await prisma.match.deleteMany({});

    await safeAudit(req, {
      action: "match.purge",
      entity: "Match",
      oldValue: { matchCount },
    });

    res.json({ ok: true });
  } catch (e) {
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la purge des parties" });
  }
});

// Endpoint de reset complet pour les tests (uniquement si TEST_SQLITE=1)
router.post("/test/reset", async (_req, res) => {
  try {
    if (process.env.TEST_SQLITE !== "1")
      return res.status(403).json({ error: "Reset tests interdit en prod" });
    await prisma.turn.deleteMany({});
    await prisma.teamSelection.deleteMany({});
    await (prisma as any).$executeRawUnsafe('DELETE FROM "_MatchToUser"');
    await prisma.match.deleteMany({});
    await prisma.teamPlayer.deleteMany({});
    await prisma.team.deleteMany({});
    await prisma.user.deleteMany({});
    res.json({ ok: true });
  } catch (e) {
    serverLog.error(e);
    res.status(500).json({ error: "Erreur reset tests" });
  }
});

router.get("/stats", async (_req, res) => {
  try {
    const [
      totalUsers,
      validUsers,
      adminUsers,
      totalMatches,
      totalTeams,
      totalCups,
      openCups,
      closedCups,
      archivedCups,
      recentUsers,
      recentMatches,
      totalLocalMatches,
      pendingLocalMatches,
      inProgressLocalMatches,
      completedLocalMatches,
      cancelledLocalMatches,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { valid: true } }),
      prisma.user.count({
        where: {
          OR: [{ role: "admin" }, adminRolesFilter()],
        },
      }),
      prisma.match.count(),
      prisma.team.count(),
      prisma.cup.count(),
      prisma.cup.count({ where: { status: "ouverte" } }),
      prisma.cup.count({ where: { status: { in: ["en_cours", "terminee"] } } }),
      prisma.cup.count({ where: { status: "archivee" } }),
      prisma.user.findMany({
        take: 5,
        orderBy: { createdAt: "desc" },
        select: { id: true, email: true, coachName: true, createdAt: true },
      }),
      prisma.match.findMany({
        take: 5,
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, createdAt: true },
      }),
      prisma.localMatch.count(),
      // En attente = pending + waiting_for_player
      prisma.localMatch.count({
        where: { status: { in: ["pending", "waiting_for_player"] } },
      }),
      prisma.localMatch.count({ where: { status: "in_progress" } }),
      prisma.localMatch.count({ where: { status: "completed" } }),
      prisma.localMatch.count({ where: { status: "cancelled" } }),
    ]);

    res.json({
      users: {
        total: totalUsers,
        valid: validUsers,
        admins: adminUsers,
        pending: totalUsers - validUsers,
      },
      matches: {
        total: totalMatches,
      },
      teams: {
        total: totalTeams,
      },
      cups: {
        total: totalCups,
        open: openCups,
        closed: closedCups,
        archived: archivedCups,
      },
      localMatches: {
        total: totalLocalMatches,
        pending: pendingLocalMatches,
        inProgress: inProgressLocalMatches,
        completed: completedLocalMatches,
        cancelled: cancelledLocalMatches,
      },
      recent: {
        users: recentUsers,
        matches: recentMatches,
      },
      engines: {
        gameEngine: GAME_ENGINE_VER,
        simEngine: SIM_ENGINE_VER,
      },
      health: "ok",
      time: new Date().toISOString(),
    });
  } catch (e: any) {
    serverLog.error("Erreur lors de la récupération des statistiques:", e);
    res.status(500).json({ error: "Erreur serveur" });
  }
});

// =============================================================================
// ROUTES ADMIN POUR LES ÉQUIPES
// =============================================================================

// Route pour lister toutes les équipes avec filtres et pagination
router.get("/teams", validateQuery(adminTeamsQuerySchema), async (req, res) => {
  try {
    const {
      search = "",
      roster = "",
      ownerId = "",
      ruleset,
      deleted = "active",
      sortBy = "createdAt",
      sortOrder = "desc",
      page = "1",
      limit = "50",
    } = req.query;

    const pageNum = parseInt(page as string, 10) || 1;
    const limitNum = parseInt(limit as string, 10) || 50;
    const skip = (pageNum - 1) * limitNum;

    // `mode: "insensitive"` n'existe pas sur le miroir SQLite des tests.
    const caseInsensitiveSearch = process.env.TEST_SQLITE !== "1";
    const where = buildAdminTeamsWhere(
      {
        search: search as string,
        roster: roster as string,
        ownerId: ownerId as string,
        ruleset: typeof ruleset === "string" ? ruleset : undefined,
        deleted: deleted as AdminTeamsDeletedScope,
      },
      caseInsensitiveSearch,
    );

    // Compter le total
    const total = await prisma.team.count({ where });

    // Récupérer les équipes avec leurs statistiques
    const teams = await prisma.team.findMany({
      where,
      select: {
        id: true,
        name: true,
        roster: true,
        ruleset: true,
        initialBudget: true,
        treasury: true,
        currentValue: true,
        teamValue: true,
        rerolls: true,
        cheerleaders: true,
        assistants: true,
        apothecary: true,
        dedicatedFans: true,
        leagueFreeFan: true,
        createdAt: true,
        // Sans ce champ l'UI ne peut pas distinguer une équipe supprimée
        // d'une équipe vivante quand le filtre remonte les deux.
        deletedAt: true,
        owner: {
          select: {
            id: true,
            email: true,
            name: true,
            coachName: true,
          },
        },
        _count: {
          select: {
            players: true,
            starPlayers: true,
          },
        },
      },
      orderBy: { [sortBy as string]: sortOrder as "asc" | "desc" },
      skip,
      take: limitNum,
    });

    res.json({
      teams,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (e) {
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la récupération des équipes" });
  }
});

// Route pour obtenir les détails complets d'une équipe
//
// La fiche admin rend les mêmes informations que la fiche coach : on renvoie
// donc les Star Players ENRICHIS par le catalogue (nom affichable, carac,
// compétences) plutôt que leur seul slug, ainsi que les autres équipes du
// propriétaire pour la navigation latérale.
router.get("/teams/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const team = await prisma.team.findUnique({
      where: { id },
      include: {
        owner: {
          select: {
            id: true,
            email: true,
            name: true,
            coachName: true,
          },
        },
        players: {
          orderBy: { number: "asc" },
        },
        starPlayers: true,
      },
    });

    if (!team) {
      return res.status(404).json({ error: "Équipe non trouvée" });
    }

    const [starPlayers, ownerTeams, competitions, careers] = await Promise.all([
      enrichTeamStarPlayers(team.starPlayers, team.ruleset as Ruleset),
      listOwnerTeams(team.ownerId),
      // Optionnel : un échec ne doit pas masquer la fiche (liens seulement).
      listTeamCompetitions(team.id).catch((e: unknown) => {
        serverLog.error("[admin] team competitions failed:", e);
        return { leagues: [], cups: [] };
      }),
      // Carrière TOUTES compétitions (coupe et matchs de ligue sans évènement
      // compris), la même que la fiche coach. Best-effort.
      buildPlayerCareerTotals([team.id], team.players, (e: unknown) =>
        serverLog.error("[admin] team player careers failed:", e),
      ),
    ]);

    res.json({
      team: {
        ...team,
        starPlayers,
        playerCareers: Object.fromEntries(careers),
      },
      ownerTeams,
      competitions,
    });
  } catch (e) {
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la récupération de l'équipe" });
  }
});

/**
 * Suppression d'une équipe par un admin — SOFT delete.
 *
 * L'ancienne implémentation hard-deletait joueurs, Star Players puis l'équipe,
 * en se protégeant derrière un refus quand `selections > 0`. Deux problèmes :
 * l'équipe reste référencée par `LeagueParticipant` / `CupParticipant`, donc
 * le `DELETE` échouait en violation de clé étrangère dès qu'elle avait été
 * engagée ; et la suppression était irréversible alors que le coach, lui, ne
 * fait qu'un soft delete. On aligne donc l'admin sur `deletedAt`, ce qui rend
 * l'opération réversible (`POST /teams/:id/restore`).
 */
router.delete("/teams/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const result = await adminSoftDeleteTeam({ teamId: id });

    await safeAudit(req, {
      action: "team.delete",
      entity: "Team",
      entityId: id,
      oldValue: { id, name: result.teamName, ownerId: result.ownerId },
      newValue: { deletedAt: result.deletedAt, warnings: result.warnings },
    });

    res.json({
      ok: true,
      deletedAt: result.deletedAt.toISOString(),
      warnings: result.warnings,
    });
  } catch (e: unknown) {
    if (e instanceof TeamDeleteError) {
      return res
        .status(e.code === "not_found" ? 404 : 409)
        .json({ error: e.message });
    }
    serverLog.error(e);
    res.status(500).json({ error: "Erreur lors de la suppression de l'équipe" });
  }
});

/**
 * Restauration d'une équipe soft-deletée. Le soft delete n'ayant rien détruit
 * (joueurs, Star Players et rattachements sont intacts), il suffit d'effacer
 * `deletedAt` pour que l'équipe redevienne visible du coach comme des listes.
 */
router.post("/teams/:id/restore", async (req, res) => {
  try {
    const { id } = req.params;
    const result = await restoreTeam({ teamId: id });

    await safeAudit(req, {
      action: "team.restore",
      entity: "Team",
      entityId: id,
      oldValue: { deletedAt: result.previousDeletedAt },
      newValue: { deletedAt: null, name: result.teamName },
    });

    res.json({ ok: true });
  } catch (e: unknown) {
    if (e instanceof TeamDeleteError) {
      return res
        .status(e.code === "not_found" ? 404 : 409)
        .json({ error: e.message });
    }
    serverLog.error(e);
    res
      .status(500)
      .json({ error: "Erreur lors de la restauration de l'équipe" });
  }
});

/**
 * S27.6.3 — Pure helper qui parse les query params de `/audit-log` en
 * un `where` Prisma + pagination clamped (max 200 par page). Extrait
 * pour pouvoir etre teste sans Prisma.
 */
export function parseAuditLogQuery(query: {
  limit?: unknown;
  page?: unknown;
  userId?: unknown;
  action?: unknown;
  entity?: unknown;
}): {
  limit: number;
  page: number;
  skip: number;
  where: { userId?: string; action?: string; entity?: string };
} {
  const limitRaw = parseInt(
    typeof query.limit === "string" ? query.limit : "50",
    10,
  );
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(200, limitRaw))
    : 50;
  const pageRaw = parseInt(
    typeof query.page === "string" ? query.page : "1",
    10,
  );
  const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
  const skip = (page - 1) * limit;

  const where: { userId?: string; action?: string; entity?: string } = {};
  if (typeof query.userId === "string" && query.userId.length > 0) {
    where.userId = query.userId;
  }
  if (typeof query.action === "string" && query.action.length > 0) {
    where.action = query.action;
  }
  if (typeof query.entity === "string" && query.entity.length > 0) {
    where.entity = query.entity;
  }
  return { limit, page, skip, where };
}

/**
 * S27.6.3 — Lecture du journal d'audit admin.
 *
 * Retourne les entrees `AuditLog` les plus recentes, paginated +
 * filtrables par `userId`, `action`, `entity`. Tri par `createdAt`
 * DESC (plus recent en haut), borne a 200 entrees max par page pour
 * eviter de saturer le payload.
 */
router.get("/audit-log", async (req, res) => {
  try {
    const { limit, page, skip, where } = parseAuditLogQuery(req.query);
    const total = await prisma.auditLog.count({ where });
    const entries = await prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip,
    });

    res.json({ entries, total, page, limit });
  } catch (e) {
    serverLog.error(e);
    res
      .status(500)
      .json({ error: "Erreur lors de la lecture du journal d'audit" });
  }
});

export default router;
