import { requireFeatureFlag } from "../middleware/requireFeatureFlag";
import { clockCommand } from "../services/sheet-clock";
import { sheetClock } from "../services/league-match-sheet";
/**
 * L.3 — Routes API ligue (Sprint 17).
 *
 * Expose les operations create / list / detail / join / schedule /
 * standings / withdraw au-dessus du service `services/league.ts`.
 * La logique metier (bornes, unicite, etats autorises) reste dans le
 * service — les handlers s'occupent de l'auth, du parse et du format.
 */

import { rosterHandler } from "./commissioner-roster";
import { Router } from "express";
import type { Response } from "express";
import {
  authUser,
  optionalAuthUser,
  type AuthenticatedRequest,
} from "../middleware/authUser";
import { rejectDeletedTeamWrite } from "../middleware/rejectDeletedTeamWrite";
import { validate, validateQuery } from "../middleware/validate";
import { prisma } from "../prisma";
import {
  createLeague,
  updateLeague,
  setLeagueStandingsOrder,
  hasLeagueScoredMatch,
  createSeason,
  addParticipant,
  createRound,
  listLeagues,
  getLeagueById,
  getSeasonById,
  computeSeasonStandings,
  computeSeasonStandingsByPool,
  withdrawParticipant,
  listThemedSeasons,
  parseAllowedRosters,
  isLeagueParticipant,
  LeagueWithdrawError,
} from "../services/league";
import { loadRosterViewMeta } from "../services/team-roster-view";
import {
  startSeason,
  regenerateSchedule,
  openSeasonForRegistration,
  closeSeason,
  requireLeagueCreator,
} from "../services/league-scheduler";
import { recordForfeit } from "../services/league-forfeit";
import { updateTeamValues } from "../utils/team-values";
import { buildPlayerCareerTotals } from "../services/player-career-loader";
import { serverLog } from "../utils/server-log";
import {
  recordOfflineLeagueResult,
  parseOfflineSnapshot,
  OFFLINE_MATCH_MODE,
} from "../services/league-offline-result";
import { editOfflineLeagueResult } from "../services/league-offline-edit";
import {
  computeSeasonRecap,
  getPersistedSeasonAward,
} from "../services/league-scoring";
import {
  startPlayoffs,
  type StartPlayoffsSkippedReason,
  overridePlayoffParticipants,
  setPlayoffsPublished,
  isPlayoffBracketVisible,
  PlayoffOverrideError,
} from "../services/league-playoffs";
// Importé du moteur PARTAGÉ (et non via `league-playoffs`, mocké en bloc par
// les tests de route) : même résumé des quotas que le bracket de coupe.
import {
  summarizePoolQualification,
  type PoolQuotaRow,
} from "../services/bracket-seeding";
import {
  createManualRound,
  createManualPairing,
  deleteManualPairing,
  updateManualPairing,
  LeagueManualPairingError,
} from "../services/league-manual-pairing";
import {
  createManualRoundSchema,
  createManualPairingSchema,
  updateManualPairingSchema,
  type CreateManualRoundBody,
  type CreateManualPairingBody,
  type UpdateManualPairingBody,
} from "../schemas/league-manual-pairing.schemas";
import {
  createPool,
  updatePool,
  bracketRoundsWhere,
  deletePool,
  listPoolsForSeason,
  assignParticipantsToPools,
  autoAssignBySnakeDraft,
  LeaguePoolError,
} from "../services/league-pool";
import {
  computeLeaderboards,
  computeLeaderboardsByTeam,
  LEADERBOARD_CATEGORIES,
} from "../services/league-player-stats";
import {
  computeTeamLeaderboards,
  TEAM_LEADERBOARD_CATEGORIES,
} from "../services/league-team-stats";
import {
  adjustPlayerSpp,
  addPlayerSkill,
  removePlayerSkill,
  adjustCharacteristic,
  updatePlayerIdentity,
  adjustTreasury,
  listAuditLog,
  getTeamForEdit,
  CommissionerEditError,
} from "../services/commissioner-team-edit";
import {
  getTeamSettings,
  updateTeamStaff,
  updateTeamRegionalLeague,
  CommissionerSettingsError,
} from "../services/commissioner-team-settings";
import {
  removeTeamFromLeague,
  removePlayerFromTeam,
  removeCoachFromSeason,
  CommissionerRemovalError,
} from "../services/commissioner-team-removal";
import {
  adjustSppSchema,
  addSkillSchema,
  removeSkillSchema,
  adjustCharacteristicSchema,
  updatePlayerIdentitySchema,
  adjustTreasurySchema,
  commissionerRemovalSchema,
  updateStaffSchema,
  updateRegionalLeagueSchema,
  type AdjustSppBody,
  type AddSkillBody,
  type RemoveSkillBody,
  type AdjustCharacteristicBody,
  type UpdatePlayerIdentityBody,
  type AdjustTreasuryBody,
  type CommissionerRemovalBody,
  type UpdateStaffBody,
  type UpdateRegionalLeagueBody,
} from "../schemas/commissioner-team-edit.schemas";
import {
  createPoolSchema,
  updatePoolSchema,
  assignPoolsSchema,
  type CreatePoolBody,
  type UpdatePoolBody,
  type AssignPoolsBody,
} from "../schemas/league-pool.schemas";
import {
  connectEngineSheet,
  createMatchSheet,
  refreshMatchSheetSnapshots,
  addEvent as addMatchSheetEvent,
  removeEvent as removeMatchSheetEvent,
  updatePreMatch,
  updateRaisedDead,
  updateHateChoices,
  updatePostMatch,
  submitByCoach,
  unsubmitByCoach,
  validateByCommissioner,
  invalidateMatchSheet,
  canInvalidateMatchSheet,
  getMatchSheet,
  listPendingValidationsForCommissioner,
  rollJourneymanRandomPrimary,
  setInducementsDone,
  MatchSheetError,
} from "../services/league-match-sheet";
import {
  addEventSchema,
  preMatchSchema,
  raiseDeadSchema,
  hateChoicesSchema,
  type RaiseDeadBody,
  type HateChoicesBody,
  postMatchSchema,
  invalidateSheetSchema,
  createMatchSheetSchema,
  type CreateMatchSheetBody,
  type AddEventBody,
  type PreMatchBody,
  type PostMatchBody,
  type InvalidateSheetBody,
  inducementsDoneSchema,
  type InducementsDoneBody,
  sheetSideSchema,
  type SheetSideBody,
  validateMatchSheetSchema,
  type ValidateMatchSheetBody,
  sheetViewQuerySchema,
  type SheetViewQuery,
} from "../schemas/league-match-sheet.schemas";
import {
  rollRandomPrimarySchema,
  type RollRandomPrimaryBody,
} from "../schemas/advancement.schemas";
import { playMecene, LeaguePatronError } from "../services/league-patron";
import {
  schedulePairing,
  LeaguePairingScheduleError,
} from "../services/league-pairing-schedule";
import {
  schedulePairingSchema,
  type SchedulePairingBody,
} from "../schemas/league-pairing-schedule.schemas";
import {
  sendRoundFollowups,
  LeagueRoundFollowupError,
} from "../services/league-round-followup-notify";
import { resolveWebOrigin } from "../config";
import { leagueCalendarAdminRouter } from "./league-calendar-admin";
import { listLeagueThemes } from "../services/league-themes";
import {
  createLeagueSchema,
  updateLeagueSchema,
  createSeasonSchema,
  joinSeasonSchema,
  createRoundSchema,
  listLeaguesQuerySchema,
  listSeasonsByThemeQuerySchema,
  startSeasonSchema,
  updateSeasonConfigSchema,
  startPlayoffsSchema,
  forfeitPairingSchema,
  recordOfflineResultSchema,
  type CreateLeagueBody,
  type UpdateLeagueBody,
  type CreateSeasonBody,
  type JoinSeasonBody,
  type CreateRoundBody,
  type ListLeaguesQuery,
  type ListSeasonsByThemeQuery,
  type StartSeasonBody,
  type UpdateSeasonConfigBody,
  type StartPlayoffsBody,
  type ForfeitPairingBody,
  type RecordOfflineResultBody,
  leagueStandingsOrderSchema,
  type LeagueStandingsOrderBody,
} from "../schemas/league.schemas";
import {
  normalizeLeagueTieBreakRules,
  parseLeagueTieBreakRules,
  readStoredLeagueTieBreakRules,
} from "../services/league-standings-order";
import { apiError, sendError, sendSuccess } from "../utils/api-response";
import { hasRole } from "../utils/roles";
import { loadLeagueViewerRoles } from "../services/competition-viewer-roles";
import {
  canViewLeagueRow,
  findVisibleLeague,
  findVisibleSeasonLeague,
  isLeaguePairingHiddenFrom,
  listingPublicOnlyFor,
  type LeagueViewer,
  type LeagueVisibilityRow,
} from "../services/league-access";
import { isCupPairingHiddenFrom } from "../services/competition-access";

function requireUserId(
  req: AuthenticatedRequest,
  res: Response,
): string | null {
  const id = req.user?.id;
  if (!id) {
    sendError(res, "Non authentifie", 401);
    return null;
  }
  return id;
}

const LEAGUE_NOT_FOUND = "Ligue introuvable";
const SEASON_NOT_FOUND = "Saison introuvable";
const PAIRING_NOT_FOUND = "Pairing introuvable";

/** Lecteur courant ; `req.user` est absent derrière `optionalAuthUser`. */
function leagueViewerOf(req: AuthenticatedRequest): LeagueViewer {
  return {
    userId: req.user?.id ?? null,
    isAdmin: hasRole(req.user?.roles ?? [], "admin"),
  };
}

/**
 * Garde de LECTURE d'une ligue : 404 « Ligue introuvable » si elle n'existe
 * pas OU si elle est privée et que le lecteur n'en fait pas partie
 * (commissaire, admin, coach inscrit, coach invité — cf.
 * `services/league-access`). Même message dans les deux cas : un 403
 * révélerait l'existence de la ligue à qui devine un id.
 */
async function ensureVisibleLeague(
  req: AuthenticatedRequest,
  res: Response,
  leagueId: string,
): Promise<LeagueVisibilityRow | null> {
  const league = await findVisibleLeague(leagueId, leagueViewerOf(req));
  if (!league) {
    sendError(res, LEAGUE_NOT_FOUND, 404);
    return null;
  }
  return league;
}

/** Même garde, adressée par la saison (calendrier, classement, poules…). */
async function ensureVisibleSeason(
  req: AuthenticatedRequest,
  res: Response,
  seasonId: string,
): Promise<LeagueVisibilityRow | null> {
  const found = await findVisibleSeasonLeague(seasonId, leagueViewerOf(req));
  if (!found) {
    sendError(res, SEASON_NOT_FOUND, 404);
    return null;
  }
  return found.league;
}

/**
 * Feuille de match : 404 quand la rencontre appartient à une ligue OU à une
 * coupe cachée au lecteur (la feuille est polymorphe, et ces handlers sont
 * montés des deux côtés). Un id inconnu passe (le service tranche avec ses
 * propres erreurs typées).
 */
async function ensureVisiblePairingLeague(
  req: AuthenticatedRequest,
  res: Response,
  pairingId: string,
): Promise<boolean> {
  const viewer = leagueViewerOf(req);
  if (
    (await isLeaguePairingHiddenFrom(pairingId, viewer)) ||
    (await isCupPairingHiddenFrom(pairingId, viewer))
  ) {
    sendError(res, PAIRING_NOT_FOUND, 404);
    return false;
  }
  return true;
}

function serializeLeague(
  league: Record<string, unknown> & {
    allowedRosters?: string | null;
    allowedInducements?: string | null;
    tieBreakRules?: string | null;
  },
) {
  // `tieBreakRules` reste la valeur BRUTE (null = « rien de configuré »),
  // c'est elle que le formulaire d'édition re-poste. `effectiveTieBreakRules`
  // porte l'ordre RÉELLEMENT appliqué, défaut compris, pour que l'écran
  // puisse l'afficher sans redériver la règle.
  const raw = (league.tieBreakRules as string | null) ?? null;
  const normalized = normalizeLeagueTieBreakRules(
    readStoredLeagueTieBreakRules(raw),
  );
  return {
    ...league,
    allowedRosters: parseAllowedRosters(
      (league.allowedRosters as string | null) ?? null,
    ),
    // FR17 — réutilise le parser générique (string[] | null).
    allowedInducements: parseAllowedRosters(
      (league.allowedInducements as string | null) ?? null,
    ),
    tieBreakRules: normalized,
    effectiveTieBreakRules: parseLeagueTieBreakRules(raw),
  };
}

function domainError(res: Response, e: unknown): void {
  // Lot B — map les erreurs typees vers les bons status HTTP.
  if (e instanceof LeagueWithdrawError) {
    const status =
      e.code === "season_not_found" || e.code === "not_registered"
        ? 404
        : e.code === "season_started" || e.code === "season_completed"
          ? 409
          : 400;
    sendError(res, e.message, status);
    return;
  }
  // Lot G — match sheet errors.
  if (e instanceof MatchSheetError) {
    const status =
      e.code === "pairing_not_found" ||
      e.code === "sheet_not_found" ||
      e.code === "event_not_found" ||
      e.code === "journeyman_not_found"
        ? 404
        : e.code === "forbidden" ||
            e.code === "not_a_participant" ||
            e.code === "raise_dead_wrong_side" ||
            e.code === "hate_wrong_side"
          ? 403
          : e.code === "already_validated" ||
              e.code === "not_validated" ||
              e.code === "invalid_status" ||
              e.code === "sheet_conflict" ||
              e.code === "sheet_reload_required" ||
              e.code === "sheet_content_changed" ||
              e.code === "sheet_event_duplicate" ||
              e.code === "sheet_validation_failed" ||
              e.code === "invalidation_window_closed" ||
              e.code === "invalidation_failed" ||
              e.code === "raise_dead_not_allowed" ||
              e.code === "coach_submissions_missing" ||
              e.code === "previous_match_pending" ||
              e.code === "refresh_not_applicable" ||
              e.code === "refresh_failed" ||
              e.code === "refresh_orphan_players"
            ? 409
            : 400;
    // Un refus qui porte des données (ex. les rencontres qui bloquent
    // l'ouverture) les sert avec son code : l'UI en a besoin pour agir.
    if (e.details || e.code === "sheet_reload_required") {
      res.status(status).json({
        ...apiError(e.message),
        code: e.code,
        details: e.details,
      });
      return;
    }
    sendError(res, e.message, status);
    return;
  }
  // Lot C — pool errors.
  if (e instanceof LeaguePoolError) {
    const status =
      e.code === "season_not_found" ||
      e.code === "pool_not_found" ||
      e.code === "participant_not_found"
        ? 404
        : e.code === "season_started" ||
            e.code === "season_completed" ||
            e.code === "playoffs_started" ||
            e.code === "pool_name_taken" ||
            e.code === "pool_not_empty" ||
            e.code === "participant_not_in_season"
          ? 409
          : 400;
    sendError(res, e.message, status);
    return;
  }
  // Lot I — commissioner team edit errors.
  if (e instanceof CommissionerEditError) {
    const status =
      e.code === "team_not_found" || e.code === "player_not_found"
        ? 404
        : e.code === "team_not_in_league" ||
            e.code === "player_not_in_team" ||
            e.code === "skill_already_present" ||
            e.code === "skill_not_present"
          ? 409
          : 400;
    sendError(res, e.message, status);
    return;
  }
  // Reglages d'equipe commissaire (staff + Ligue regionale).
  if (e instanceof CommissionerSettingsError) {
    const status =
      e.code === "team_not_found"
        ? 404
        : e.code === "no_change" || e.code === "regional_choice_unavailable"
          ? 409
          : 400;
    sendError(res, e.message, status);
    return;
  }
  // Suppression commissaire (equipe / joueur pre-saison).
  if (e instanceof CommissionerRemovalError) {
    const status =
      e.code === "season_not_found" ||
      e.code === "team_not_found" ||
      e.code === "team_not_in_league" ||
      e.code === "coach_not_in_league" ||
      e.code === "player_not_found"
        ? 404
        : e.code === "season_started" ||
            e.code === "team_has_played" ||
            e.code === "player_not_in_team"
          ? 409
          : 400;
    sendError(res, e.message, status);
    return;
  }
  // Lot D — playoff override errors.
  if (e instanceof PlayoffOverrideError) {
    const status =
      e.code === "season_not_found" || e.code === "playoffs_not_started"
        ? 404
        : e.code === "playoffs_in_progress" ||
            e.code === "duplicate_participant" ||
            e.code === "size_mismatch" ||
            e.code === "participant_not_active"
          ? 409
          : 400;
    sendError(res, e.message, status);
    return;
  }
  // Relance d'une journée (commissaire).
  if (e instanceof LeagueRoundFollowupError) {
    sendError(res, e.message, e.code === "round_not_found" ? 404 : 403);
    return;
  }
  // Date prévisionnelle d'une rencontre (coachs / commissaire).
  if (e instanceof LeaguePairingScheduleError) {
    const status =
      e.code === "pairing_not_found"
        ? 404
        : e.code === "forbidden"
          ? 403
          : 409;
    sendError(res, e.message, status);
    return;
  }
  // Lot F — manual pairing errors.
  if (e instanceof LeagueManualPairingError) {
    const status =
      e.code === "round_not_found" ||
      e.code === "season_not_found" ||
      e.code === "pairing_not_found" ||
      e.code === "participant_not_found"
        ? 404
        : e.code === "duplicate_pairing" ||
            e.code === "pairing_already_played" ||
            e.code === "round_completed" ||
            e.code === "participant_not_active"
          ? 409
          : 400;
    sendError(res, e.message, status);
    return;
  }
  const message = e instanceof Error ? e.message : "Erreur inconnue";
  const isMissing = /introuvable|not found/i.test(message);
  sendError(res, message, isMissing ? 404 : 400);
}

export async function handleCreateLeague(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: CreateLeagueBody = req.body;
  try {
    const league = await createLeague({
      creatorId: userId,
      name: body.name,
      description: body.description ?? null,
      ruleset: body.ruleset,
      isPublic: body.isPublic,
      maxParticipants: body.maxParticipants,
      allowedRosters: body.allowedRosters ?? null,
      allowedInducements: body.allowedInducements ?? null,
      winPoints: body.winPoints,
      drawPoints: body.drawPoints,
      lossPoints: body.lossPoints,
      forfeitPoints: body.forfeitPoints,
      tieBreakRules: body.tieBreakRules ?? null,
      // Lot E — config bonus optionnelle, propagee au service.
      bonusPointsConfig: body.bonusPointsConfig ?? null,
      predictionsScope: body.predictionsScope,
    });
    sendSuccess(res, serializeLeague(league as Record<string, unknown>), 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleUpdateLeague(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const leagueId = req.params.id;
  const league = await getLeagueById(leagueId);
  if (!league) {
    sendError(res, "Ligue introuvable", 404);
    return;
  }
  if ((league as { creatorId: string }).creatorId !== userId) {
    sendError(
      res,
      "Seul le commissaire (createur) peut modifier cette ligue",
      403,
    );
    return;
  }
  // Verrou : une fois un match joue/saisi, les parametres sont figes.
  if (await hasLeagueScoredMatch(leagueId)) {
    sendError(
      res,
      "Ligue verrouillee : un match a deja ete joue, les parametres ne peuvent plus etre modifies",
      409,
    );
    return;
  }
  const body: UpdateLeagueBody = req.body;
  try {
    const updated = await updateLeague(leagueId, {
      name: body.name,
      description: body.description,
      ruleset: body.ruleset,
      isPublic: body.isPublic,
      maxParticipants: body.maxParticipants,
      allowedRosters: body.allowedRosters,
      allowedInducements: body.allowedInducements,
      winPoints: body.winPoints,
      drawPoints: body.drawPoints,
      lossPoints: body.lossPoints,
      forfeitPoints: body.forfeitPoints,
      tieBreakRules: body.tieBreakRules,
      // Lot E — propagation de la config bonus en edition.
      bonusPointsConfig: body.bonusPointsConfig,
      predictionsScope: body.predictionsScope,
    });
    sendSuccess(res, serializeLeague(updated as Record<string, unknown>));
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * PATCH /leagues/:id/standings-order
 *
 * Réordonne les critères de classement. Ouvert au COMMISSAIRE comme à un
 * administrateur, et — contrairement à `PATCH /leagues/:id` — il ne se
 * verrouille jamais : le classement est trié à la lecture, en changer
 * l'ordre ne réécrit aucun point déjà attribué. C'est donc le seul réglage
 * qu'un commissaire garde en main une fois sa ligue lancée.
 *
 * 404 sur une ligue inconnue OU invisible (ligue privée, cf.
 * `services/league-access`), 403 sur une ligue visible mais dont on n'est ni
 * le commissaire ni administrateur.
 */
export async function handleSetLeagueStandingsOrder(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const leagueId = req.params.id;
  const visible = await ensureVisibleLeague(req, res, leagueId);
  if (!visible) return;
  const isAdmin = hasRole(req.user?.roles ?? [], "admin");
  if (visible.creatorId !== userId && !isAdmin) {
    sendError(
      res,
      "Seul le commissaire (createur) peut modifier cette ligue",
      403,
    );
    return;
  }
  const body: LeagueStandingsOrderBody = req.body;
  try {
    const result = await setLeagueStandingsOrder(leagueId, body.tieBreakRules);
    if (!result) {
      sendError(res, LEAGUE_NOT_FOUND, 404);
      return;
    }
    sendSuccess(res, result);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleListLeagues(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const query = req.query as unknown as ListLeaguesQuery;
  try {
    const { items, total, limit, offset } = await listLeagues({
      creatorId: query.creatorId,
      status: query.status,
      // `publicOnly=false` (aucun filtre) est réservé aux admins : honoré pour
      // un coach, il listait les ligues privées des autres.
      publicOnly: listingPublicOnlyFor(query.publicOnly, leagueViewerOf(req)),
      // L'utilisateur courant voit ses propres ligues privées (créées ou
      // rejointes) en plus des ligues publiques.
      viewerId: req.user?.id,
      // `mine` : seules les ligues « à moi » (créées ou jouées).
      scope: query.scope,
      limit: query.limit,
      offset: query.offset,
    });
    // Rôle du lecteur sur chaque ligue de la page, en bloc (pas de N+1).
    const rows = items as Array<Record<string, unknown>>;
    const roles = await loadLeagueViewerRoles(
      req.user?.id,
      rows.map((l) => ({
        id: String(l.id),
        creatorId: String(l.creatorId ?? ""),
      })),
    );
    // S25.6 — pagination : on garde le champ `leagues` pour la
    // retro-compat des clients existants, et on expose total/limit/offset
    // dans `meta` (cf. ApiSuccess<T>.meta).
    res.status(200).json({
      success: true,
      data: {
        leagues: rows.map((l) => ({
          ...serializeLeague(l),
          viewerRoles: roles.get(String(l.id)) ?? null,
        })),
      },
      meta: { total, limit, page: Math.floor(offset / limit) },
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleGetLeague(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const leagueId = req.params.id;
  const league = await getLeagueById(leagueId);
  // Ligue privée : introuvable pour qui n'en fait pas partie — même 404
  // qu'une ligue inexistante (cf. `services/league-access`).
  if (!league || !(await canViewLeagueRow(league, leagueViewerOf(req)))) {
    sendError(res, LEAGUE_NOT_FOUND, 404);
    return;
  }
  // L2.D — `hasScoredMatch` : verrou d'edition expose au frontend pour
  // afficher/masquer le bouton "Modifier" (la verite reste serveur dans
  // handleUpdateLeague).
  const hasScoredMatch = await hasLeagueScoredMatch(leagueId);
  sendSuccess(res, {
    league: {
      ...serializeLeague(league as unknown as Record<string, unknown>),
      hasScoredMatch,
    },
  });
}

export async function handleGetSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  const season = await getSeasonById(seasonId);
  // Saison d'une ligue privée : introuvable pour qui n'en fait pas partie.
  if (
    !season ||
    !(await canViewLeagueRow(season.league, leagueViewerOf(req)))
  ) {
    sendError(res, SEASON_NOT_FOUND, 404);
    return;
  }
  const raw = season as unknown as Record<string, unknown> & {
    league?: { allowedRosters?: string | null; creatorId?: string } & Record<
      string,
      unknown
    >;
    rounds?: Array<{ kind?: string | null }>;
    playoffsPublished?: boolean | null;
  };
  const league = raw.league;
  const serializedLeague = league
    ? {
        ...league,
        allowedRosters: parseAllowedRosters(league.allowedRosters ?? null),
      }
    : league;
  // Playoffs non publiés : le bracket est généré automatiquement à la
  // clôture de la phase régulière, mais reste invisible aux coachs tant que
  // le commissaire ne l'a pas publié (il corrige d'abord les seeds). Les
  // rounds de playoff sont donc retirés du calendrier servi.
  const isCommissioner =
    !!req.user?.id && req.user.id === league?.creatorId;
  const playoffsVisible = isPlayoffBracketVisible(raw.playoffsPublished);
  const rounds =
    playoffsVisible || isCommissioner
      ? raw.rounds
      : (raw.rounds ?? []).filter((r) => r.kind !== "playoff");
  sendSuccess(res, {
    season: {
      ...raw,
      ...(rounds !== undefined ? { rounds } : {}),
      playoffsPublished: playoffsVisible,
      league: serializedLeague,
    },
  });
}

export async function handleCreateSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const leagueId = req.params.id;
  const league = await getLeagueById(leagueId);
  if (!league) {
    sendError(res, "Ligue introuvable", 404);
    return;
  }
  if ((league as { creatorId: string }).creatorId !== userId) {
    sendError(res, "Seul le createur de la ligue peut creer une saison", 403);
    return;
  }
  const body: CreateSeasonBody = req.body;
  try {
    const season = await createSeason({
      leagueId,
      name: body.name,
      seasonNumber: body.seasonNumber,
      startDate: body.startDate ?? null,
      endDate: body.endDate ?? null,
      // S26.6 — propagation du theme + themeYear (validation finale dans
      // le service : isLeagueThemeSlug + Number.isInteger(year)).
      theme: body.theme,
      themeYear: body.themeYear,
      // L2.C.3 — propagation playoffSize (default 0, mode classique).
      playoffSize: body.playoffSize,
    });
    sendSuccess(res, season, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleJoinSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  const body: JoinSeasonBody = req.body;

  const season = await getSeasonById(seasonId);
  // Une ligue privée ne se rejoint pas par son id : elle est introuvable
  // pour qui n'en fait pas partie (un coach invité, lui, la voit).
  if (
    !season ||
    !(await canViewLeagueRow(season.league, leagueViewerOf(req)))
  ) {
    sendError(res, SEASON_NOT_FOUND, 404);
    return;
  }

  const team = await prisma.team.findUnique({ where: { id: body.teamId } });
  if (!team) {
    sendError(res, "Equipe introuvable", 404);
    return;
  }
  if ((team as { ownerId: string }).ownerId !== userId) {
    sendError(res, "Vous ne pouvez inscrire que vos propres equipes", 403);
    return;
  }

  // L.9 — la restriction allowedRosters est enforcee dans `addParticipant`
  // (source de verite metier). Le domainError ci-dessous convertit en 400.
  try {
    const participant = await addParticipant({ seasonId, teamId: body.teamId });
    sendSuccess(res, participant, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleLeaveSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  const body: JoinSeasonBody = req.body;

  const team = await prisma.team.findUnique({ where: { id: body.teamId } });
  if (!team) {
    sendError(res, "Equipe introuvable", 404);
    return;
  }
  if ((team as { ownerId: string }).ownerId !== userId) {
    sendError(res, "Vous ne pouvez retirer que vos propres equipes", 403);
    return;
  }

  try {
    const updated = await withdrawParticipant({
      seasonId,
      teamId: body.teamId,
    });
    sendSuccess(res, updated);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleCreateRound(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  const body: CreateRoundBody = req.body;

  const season = await getSeasonById(seasonId);
  if (!season) {
    sendError(res, "Saison introuvable", 404);
    return;
  }
  if (
    (season as { league: { creatorId: string } }).league.creatorId !== userId
  ) {
    sendError(res, "Seul le createur de la ligue peut planifier", 403);
    return;
  }

  try {
    const round = await createRound({
      seasonId,
      roundNumber: body.roundNumber,
      name: body.name ?? null,
      startDate: body.startDate ?? null,
      endDate: body.endDate ?? null,
    });
    sendSuccess(res, round, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * S26.6b — Catalogue public des themes saisonniers (statique).
 * Sert d'alimentation pour l'UI calendrier `/leagues/seasons` et le
 * sitemap (themes indexables).
 */
export async function handleListThemes(
  _req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const themes = listLeagueThemes();
  sendSuccess(res, { themes });
}

/**
 * S26.6b — Liste paginee des saisons d'un theme.
 * Validation Zod en amont (slug refuse si non canonique). Le service
 * fait une 2e validation defensive et renvoie une erreur metier si le
 * slug est forge a la main.
 */
export async function handleListSeasonsByTheme(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const query = req.query as unknown as ListSeasonsByThemeQuery;
  try {
    const { items, total, limit, offset } = await listThemedSeasons({
      theme: query.theme,
      themeYear: query.themeYear,
      limit: query.limit,
      offset: query.offset,
    });
    res.status(200).json({
      success: true,
      data: { seasons: items },
      meta: { total, limit, page: Math.floor(offset / limit) },
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.C.1 — Awards/recap d'une saison de ligue.
 *
 * - Si la saison est `completed` ET un snapshot LeagueSeasonAward
 *   existe : renvoie le snapshot persiste (champion + awards).
 * - Sinon : recalcule a la demande via `computeSeasonRecap` (utile
 *   pour la page recap "live" pendant une saison en cours).
 *
 * Le payload contient toujours `standings` (classement actuel) et
 * `awards` (peut etre vide si aucun match joue). `champion*` est null
 * tant qu'aucun match n'a ete joue.
 */
export async function handleGetSeasonAwards(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  if (!(await ensureVisibleSeason(req, res, seasonId))) return;
  try {
    const persisted = await getPersistedSeasonAward(seasonId);
    const recap = await computeSeasonRecap(seasonId);
    // L2.C.8 — expose `leagueName` + `seasonName` + `seasonStatus`
    // pour permettre au frontend de construire le JSON-LD SEO.
    const seasonRow = await prisma.leagueSeason.findUnique({
      where: { id: seasonId },
      select: {
        id: true,
        name: true,
        status: true,
        league: { select: { id: true, name: true } },
      },
    });
    sendSuccess(res, {
      seasonId,
      // Le champion + awards persistes prennent priorite quand
      // disponibles (snapshot fige a la cloture). Sinon on retombe
      // sur le calcul live.
      championUserId: persisted?.championUserId ?? recap.championUserId,
      championTeamId: persisted?.championTeamId ?? recap.championTeamId,
      championLabel: recap.championLabel,
      awards: persisted?.awards ?? recap.awards,
      standings: recap.standings,
      persistedAt: persisted?.createdAt ?? null,
      leagueId: seasonRow?.league?.id ?? null,
      leagueName: seasonRow?.league?.name ?? null,
      seasonName: seasonRow?.name ?? null,
      seasonStatus: seasonRow?.status ?? null,
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleGetStandings(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  if (!(await ensureVisibleSeason(req, res, seasonId))) return;
  try {
    const standings = await computeSeasonStandings(seasonId);
    // L'ELO n'est affiche que s'il est un critere de classement effectif
    // (present dans tieBreakRules) — masque par defaut, cf. neutralisation ELO.
    const seasonRow = await prisma.leagueSeason.findUnique({
      where: { id: seasonId },
      select: { league: { select: { tieBreakRules: true } } },
    });
    const tieBreakRules = parseLeagueTieBreakRules(
      seasonRow?.league?.tieBreakRules ?? null,
    );
    const showSeasonElo = tieBreakRules.includes("season_elo");
    // Lot C — si query `byPool=true`, retourne aussi le groupement
    // par poule (vide si la saison n'a pas de poules).
    const wantsByPool =
      typeof req.query.byPool === "string" &&
      (req.query.byPool === "true" || req.query.byPool === "1");
    const pools = wantsByPool
      ? await computeSeasonStandingsByPool(seasonId)
      : undefined;
    sendSuccess(res, {
      seasonId,
      standings,
      showSeasonElo,
      // Ordre EFFECTIF (défaut compris) : le tableau l'affiche plutôt que
      // de laisser deviner pourquoi telle équipe passe devant telle autre.
      tieBreakRules,
      ...(pools !== undefined ? { pools } : {}),
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.C.3 — bracket de playoffs d'une saison.
 *
 * Renvoie tous les rounds avec `kind="playoff"` ordonnes par
 * roundNumber, avec leurs pairings + participants. Format pret a
 * etre rendu par PlayoffBracketView.
 *
 * Endpoint public, mais la reponse depend du lecteur (`optionalAuthUser`) :
 * tant que le commissaire n'a pas PUBLIE le bracket, lui seul le voit. Le
 * bracket etant genere automatiquement a la cloture de la phase reguliere,
 * il a besoin de corriger les seeds avant que la ligue le decouvre.
 */
export async function handleGetPlayoffBracket(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  try {
    const seasonRow = (await prisma.leagueSeason.findUnique({
      where: { id: seasonId },
      select: {
        id: true,
        playoffSize: true,
        status: true,
        playoffsPublished: true,
        league: { select: { id: true, creatorId: true, isPublic: true } },
      },
    })) as {
      id: string;
      playoffSize: number;
      status: string;
      playoffsPublished: boolean | null;
      league?: { id: string; creatorId: string; isPublic: boolean } | null;
    } | null;
    // Saison inconnue OU ligue privée cachée au lecteur : même 404.
    if (
      !seasonRow ||
      !seasonRow.league ||
      !(await canViewLeagueRow(seasonRow.league, leagueViewerOf(req)))
    ) {
      sendError(res, SEASON_NOT_FOUND, 404);
      return;
    }
    const playoffsPublished = isPlayoffBracketVisible(
      seasonRow.playoffsPublished,
    );
    const isCommissioner =
      !!req.user?.id && req.user.id === seasonRow.league?.creatorId;
    if (!playoffsPublished && !isCommissioner) {
      // Rien a montrer : la vue coach est identique a « pas encore de
      // bracket » (le composant ne rend rien).
      sendSuccess(res, {
        seasonId,
        playoffSize: seasonRow.playoffSize,
        seasonStatus: seasonRow.status,
        playoffsPublished: false,
        rounds: [],
      });
      return;
    }
    const rounds = await prisma.leagueRound.findMany({
      where: { seasonId, kind: "playoff" },
      orderBy: { roundNumber: "asc" },
      include: {
        pairings: {
          orderBy: { createdAt: "asc" },
          include: {
            match: { select: { id: true, status: true } },
            // Score validé : l'export PDF du bracket imprime les résultats.
            matchSheet: {
              select: { status: true, scoreHome: true, scoreAway: true },
            },
            homeParticipant: {
              select: {
                id: true,
                team: {
                  select: {
                    id: true,
                    name: true,
                    roster: true,
                    logoUrl: true,
                    owner: { select: { id: true, coachName: true } },
                  },
                },
              },
            },
            awayParticipant: {
              select: {
                id: true,
                team: {
                  select: {
                    id: true,
                    name: true,
                    roster: true,
                    logoUrl: true,
                    owner: { select: { id: true, coachName: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    // Etat necessaire au panneau commissaire : peut-on lancer les
    // playoffs, et la config de poules est-elle coherente ?
    const incompleteRegular = await prisma.leagueRound.count({
      where: {
        seasonId,
        kind: { not: "playoff" },
        status: { not: "completed" },
      },
    });
    const pools = (await prisma.leaguePool.findMany({
      where: { seasonId },
      select: { id: true, name: true, order: true, qualifiesForPlayoffs: true },
    })) as PoolQuotaRow[];
    sendSuccess(res, {
      seasonId,
      playoffSize: seasonRow.playoffSize,
      seasonStatus: seasonRow.status,
      regularSeasonComplete: incompleteRegular === 0,
      // Total des quotas + détail par poule ; `consistent` n'a de sens que
      // si des quotas sont configurés.
      poolQualification: summarizePoolQualification(
        pools,
        seasonRow.playoffSize,
      ),
      playoffsPublished,
      rounds,
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.C.3 — Demarre manuellement les playoffs. Reserve au createur de
 * la ligue. Le hook automatique fire-and-forget (a la cloture du
 * dernier round regulier) suffit dans le cas nominal ; ce levier sert
 * a rattraper un hook qui a echoue, ou a clore la phase de poule par
 * anticipation (`force`).
 *
 * `force: true` annule les pairings reguliers non joues et complete
 * les rounds correspondants avant de generer le bracket. Il ne
 * contourne aucune autre garde : une saison sans `playoffSize`
 * (`playoffs-disabled`), un bracket deja genere ou une config de
 * poules incoherente restent des refus.
 */
export async function handleStartPlayoffs(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: StartPlayoffsBody = req.body;

  try {
    const result = await startPlayoffs(seasonId, {
      force: body.force === true,
      byUserId: userId,
    });
    if (!result.created) {
      sendError(res, startPlayoffsRefusalMessage(result.skippedReason), 400);
      return;
    }
    sendSuccess(res, result, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** Message lisible par refus de `startPlayoffs`. */
function startPlayoffsRefusalMessage(
  reason: StartPlayoffsSkippedReason | undefined,
): string {
  switch (reason) {
    case "playoffs-disabled":
      return "Playoffs non demarres : aucune taille de bracket configuree pour cette saison";
    case "playoffs-already-started":
      return "Playoffs non demarres : le bracket a deja ete genere";
    case "season-missing":
      return "Playoffs non demarres : saison introuvable";
    case "insufficient-participants":
      return "Playoffs non demarres : pas assez d'equipes eligibles pour remplir le bracket";
    case "regular-season-incomplete":
      return "Playoffs non demarres : la phase reguliere n'est pas terminee (utilisez la cloture anticipee)";
    case "pool-qualification-mismatch":
      return "Playoffs non demarres : le total des qualifies par poule ne correspond pas a la taille du bracket";
    default:
      return "Playoffs non demarres : raison inconnue";
  }
}

/**
 * L2.A.3 — Convertit les erreurs typees `season-not-found` /
 * `forbidden` levees par `requireLeagueCreator` en HTTP 404 / 403.
 * Retourne `true` si la verification a reussi (le handler peut
 * continuer), `false` sinon (la reponse a deja ete envoyee).
 */
async function ensureLeagueCreator(
  userId: string,
  seasonId: string,
  res: Response,
): Promise<boolean> {
  try {
    await requireLeagueCreator(userId, seasonId);
    return true;
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "season-not-found") {
      sendError(res, "Saison introuvable", 404);
    } else if (msg === "forbidden") {
      sendError(
        res,
        "Seul le createur de la ligue peut faire cette action",
        403,
      );
    } else {
      domainError(res, e);
    }
    return false;
  }
}

/**
 * Lot F — variante de `ensureLeagueCreator` qui resout le seasonId
 * a partir d'un roundId. Utilisee par les handlers de creation
 * manuelle de pairings.
 */
async function ensureLeagueCreatorByRound(
  userId: string,
  roundId: string,
  res: Response,
): Promise<{ seasonId: string } | null> {
  const round = await prisma.leagueRound.findUnique({
    where: { id: roundId },
    select: { id: true, seasonId: true },
  });
  if (!round) {
    sendError(res, "Round introuvable", 404);
    return null;
  }
  if (!(await ensureLeagueCreator(userId, round.seasonId, res))) return null;
  return { seasonId: round.seasonId };
}

/**
 * Lot F — variante de `ensureLeagueCreator` qui resout le seasonId
 * a partir d'un pairingId.
 */
async function ensureLeagueCreatorByPairing(
  userId: string,
  pairingId: string,
  res: Response,
): Promise<{ seasonId: string; roundId: string } | null> {
  const pairing = await prisma.leaguePairing.findUnique({
    where: { id: pairingId },
    select: { id: true, roundId: true, round: { select: { seasonId: true } } },
  });
  if (!pairing) {
    sendError(res, "Pairing introuvable", 404);
    return null;
  }
  const seasonId = (pairing.round as { seasonId: string }).seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return null;
  return { seasonId, roundId: pairing.roundId };
}

// ===========================================================
// Lot F — handlers : creation manuelle de rounds et pairings.
// ===========================================================

/** POST /leagues/seasons/:seasonId/rounds/manual */
export async function handleCreateManualRound(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: CreateManualRoundBody = req.body;
  try {
    const round = await createManualRound({
      seasonId,
      name: body.name,
      kind: body.kind,
      startDate: body.startDate ?? null,
      endDate: body.endDate ?? null,
    });
    sendSuccess(res, round, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/rounds/:roundId/pairings */
export async function handleCreateManualPairing(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const roundId = req.params.roundId;
  const ctx = await ensureLeagueCreatorByRound(userId, roundId, res);
  if (!ctx) return;
  const body: CreateManualPairingBody = req.body;
  try {
    const pairing = await createManualPairing({
      roundId,
      homeParticipantId: body.homeParticipantId,
      awayParticipantId: body.awayParticipantId,
      scheduledAt: body.scheduledAt ?? null,
      deadlineAt: body.deadlineAt ?? null,
    });
    sendSuccess(res, pairing, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** DELETE /leagues/pairings/:pairingId */
export async function handleDeleteManualPairing(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const pairingId = req.params.pairingId;
  const ctx = await ensureLeagueCreatorByPairing(userId, pairingId, res);
  if (!ctx) return;
  try {
    const out = await deleteManualPairing({ pairingId });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/pairings/:pairingId */
export async function handleUpdateManualPairing(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const pairingId = req.params.pairingId;
  const ctx = await ensureLeagueCreatorByPairing(userId, pairingId, res);
  if (!ctx) return;
  const body: UpdateManualPairingBody = req.body;
  try {
    const pairing = await updateManualPairing({
      pairingId,
      scheduledAt: body.scheduledAt,
      deadlineAt: body.deadlineAt,
      targetRoundId: body.targetRoundId,
    });
    sendSuccess(res, pairing);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * PATCH /leagues/pairings/:pairingId/schedule — date prévisionnelle de la
 * rencontre, posée par l'un des deux coachs ou par le commissaire.
 * L'autorisation vit dans le service (il connaît les deux équipes).
 */
export async function handleSchedulePairing(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: SchedulePairingBody = req.body;
  try {
    const result = await schedulePairing({
      pairingId: req.params.pairingId,
      userId,
      scheduledAt: body.scheduledAt,
    });
    sendSuccess(res, result);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * POST /leagues/rounds/:roundId/remind — relance d'une journée.
 *
 * Le commissaire écrit d'un coup aux coachs dont la rencontre n'est pas
 * planifiée, et à ceux dont la date est passée sans feuille de match. Sans
 * corps : il n'y a rien à paramétrer, les deux cas et leurs textes sont la
 * règle (cf. `league-round-followup`).
 */
export async function handleRemindRound(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  try {
    const result = await sendRoundFollowups({
      roundId: req.params.roundId,
      userId,
      baseUrl: resolveWebOrigin(req.get("Origin")),
    });
    sendSuccess(res, result);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

// ===========================================================
// Lot C — handlers : gestion des poules.
// ===========================================================

/** Resoud le seasonId a partir d'un poolId et applique ensureLeagueCreator. */
async function ensureLeagueCreatorByPool(
  userId: string,
  poolId: string,
  res: Response,
): Promise<{ seasonId: string } | null> {
  const pool = await prisma.leaguePool.findUnique({
    where: { id: poolId },
    select: { id: true, seasonId: true },
  });
  if (!pool) {
    sendError(res, "Poule introuvable", 404);
    return null;
  }
  if (!(await ensureLeagueCreator(userId, pool.seasonId, res))) return null;
  return { seasonId: pool.seasonId };
}

/** POST /leagues/seasons/:seasonId/pools */
export async function handleCreatePool(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: CreatePoolBody = req.body;
  try {
    const pool = await createPool({
      seasonId,
      name: body.name,
      qualifiesForPlayoffs: body.qualifiesForPlayoffs,
      color: body.color ?? null,
      order: body.order,
    });
    sendSuccess(res, pool, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * GET /leagues/seasons/:seasonId/pools — sans compte pour une ligue publique,
 * réservé aux membres d'une ligue privée (404 sinon).
 */
export async function handleListPools(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  if (!(await ensureVisibleSeason(req, res, seasonId))) return;
  try {
    const pools = await listPoolsForSeason(seasonId);
    sendSuccess(res, { pools });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/pools/:poolId */
export async function handleUpdatePool(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const poolId = req.params.poolId;
  const ctx = await ensureLeagueCreatorByPool(userId, poolId, res);
  if (!ctx) return;
  const body: UpdatePoolBody = req.body;
  try {
    const updated = await updatePool({
      poolId,
      name: body.name,
      qualifiesForPlayoffs: body.qualifiesForPlayoffs,
      color: body.color ?? undefined,
      order: body.order,
    });
    sendSuccess(res, updated);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** DELETE /leagues/pools/:poolId */
export async function handleDeletePool(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const poolId = req.params.poolId;
  const ctx = await ensureLeagueCreatorByPool(userId, poolId, res);
  if (!ctx) return;
  try {
    const out = await deletePool({ poolId });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/seasons/:seasonId/pools/assign */
export async function handleAssignPools(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: AssignPoolsBody = req.body;
  try {
    const out = await assignParticipantsToPools({
      seasonId,
      assignments: body.assignments,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/seasons/:seasonId/pools/auto-assign */
export async function handleAutoAssignPools(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  try {
    const out = await autoAssignBySnakeDraft({ seasonId });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

// ===========================================================
// Lot D — override des participants du bracket playoffs.
// ===========================================================

// ===========================================================
// Lot I — handlers : edition ex-post des equipes par commissaire.
// ===========================================================

/** Verifie que l'user est commissaire de la ligue cible (par id). */
async function ensureLeagueCommissioner(
  userId: string,
  leagueId: string,
  res: Response,
): Promise<boolean> {
  const league = await prisma.league.findUnique({
    where: { id: leagueId },
    select: { id: true, creatorId: true },
  });
  if (!league) {
    sendError(res, "Ligue introuvable", 404);
    return false;
  }
  if (league.creatorId !== userId) {
    sendError(res, "Seul le commissaire peut effectuer cette action", 403);
    return false;
  }
  return true;
}

/** GET /leagues/:leagueId/teams/:teamId/roster (commissaire). */
export async function handleGetTeamForEdit(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  try {
    const out = await getTeamForEdit({ leagueId, teamId });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * Autorise la lecture des rosters de la ligue : commissaire OU coach
 * inscrit (participant d'au moins une saison). Renvoie la ligue (son
 * `creatorId`, pour distinguer le commissaire cote reponse) quand la
 * lecture est autorisee, `null` sinon (reponse d'erreur deja envoyee).
 *
 * Une ligue privée est d'abord INTROUVABLE (404) pour qui n'en fait pas
 * partie ; le 403 ne concerne que ceux qui la voient sans y être inscrits
 * (ligue publique, ou coach seulement invité).
 */
async function ensureLeagueViewer(
  req: AuthenticatedRequest,
  res: Response,
  userId: string,
  leagueId: string,
): Promise<{ creatorId: string } | null> {
  const league = await ensureVisibleLeague(req, res, leagueId);
  if (!league) return null;
  if (league.creatorId === userId) return league;
  if (await isLeagueParticipant(userId, leagueId)) return league;
  sendError(
    res,
    "Seuls les coachs inscrits a la ligue peuvent voir les rosters",
    403,
  );
  return null;
}

/**
 * GET /leagues/:leagueId/teams/:teamId/roster-view — roster en lecture
 * seule, accessible a tout coach inscrit a la ligue (pas seulement le
 * commissaire). Enrichit chaque joueur d'un `positionName` lisible.
 */
export async function handleGetLeagueTeamRoster(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId } = req.params;
  const league = await ensureLeagueViewer(req, res, userId, leagueId);
  if (!league) return;
  try {
    // getTeamForEdit garde la verification "equipe ∈ ligue" + charge les
    // joueurs ; on complete avec les meta d'equipe pour une page riche.
    const out = await getTeamForEdit({ leagueId, teamId });
    // VE/VEA fraiches a la lecture : la VEA exclut les joueurs absents
    // (missNextMatch) et les valeurs stockees peuvent etre obsoletes
    // (blessure appliquee avant l'introduction du recalcul). Recompute
    // self-healing, best-effort : en cas d'echec on sert les valeurs
    // stockees.
    let freshValues: { teamValue: number; currentValue: number } | null = null;
    try {
      freshValues = await updateTeamValues(prisma, teamId);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "unknown";
      serverLog.error(`[league] refresh VE/VEA roster-view échoué: ${msg}`);
    }
    const meta = (await prisma.team.findUnique({
      where: { id: teamId },
      select: {
        teamValue: true,
        currentValue: true,
        rerolls: true,
        cheerleaders: true,
        assistants: true,
        apothecary: true,
        dedicatedFans: true,
        logoUrl: true,
        // A159 — Ligue régionale RETENUE par l'équipe : seule affichée.
        regionalLeague: true,
        owner: { select: { coachName: true } },
      },
    })) as {
      teamValue: number;
      currentValue: number;
      rerolls: number;
      cheerleaders: number;
      assistants: number;
      apothecary: boolean;
      dedicatedFans: number;
      logoUrl: string | null;
      regionalLeague: string | null;
      owner: { coachName: string | null } | null;
    } | null;
    // FR20 — stats par joueur + blessures durables + dispo prochain match.
    // Les compteurs carrière vivent sur TeamPlayer (alimentés à la validation
    // des feuilles de match) ; les agressions n'ont pas de compteur carrière
    // et sont agrégées depuis les événements de feuille de la ligue.
    const playerIds = out.players.map((p: { id: string }) => p.id);
    const statsRows = (await prisma.teamPlayer.findMany({
      where: { id: { in: playerIds } },
      select: {
        id: true,
        totalTouchdowns: true,
        totalCasualties: true,
        totalCompletions: true,
        totalInterceptions: true,
        matchesPlayed: true,
        missNextMatch: true,
        nigglingInjuries: true,
        // Valeur du joueur = cout de base + surcout des ameliorations.
        valueOverride: true,
        advancements: true,
        maReduction: true,
        stReduction: true,
        agReduction: true,
        paReduction: true,
        avReduction: true,
        // Provenance du statut : permet a l'UI d'afficher « mort — feuille
        // de match » plutot qu'un simple ☠ sans explication.
        statusAt: true,
        statusSource: true,
      },
    })) as Array<{
      id: string;
      totalTouchdowns: number;
      totalCasualties: number;
      totalCompletions: number;
      totalInterceptions: number;
      matchesPlayed: number;
      missNextMatch: boolean;
      nigglingInjuries: number;
      valueOverride?: number | null;
      advancements: string | null;
      maReduction: number;
      stReduction: number;
      agReduction: number;
      paReduction: number;
      avReduction: number;
      statusAt: Date | null;
      statusSource: string | null;
    }>;
    const statsById = new Map(statsRows.map((r) => [r.id, r]));
    // Carrière TOUTES compétitions : les compteurs ci-dessus ignorent la
    // coupe (une feuille de coupe n'écrit rien sur les équipes) et les
    // matchs de ligue joués sans évènement. Même source que la carte joueur
    // et la fiche d'équipe ; best-effort, repli sur les compteurs.
    const careers = await buildPlayerCareerTotals(
      [teamId],
      statsRows,
      (e: unknown) => serverLog.error("[league] carriere roster-view", e),
    );
    // Agressions par joueur, dérivées des events (tolérant : le modèle
    // LeagueMatchEvent est absent du schéma SQLite de test → compte 0).
    const aggressionsById = new Map<string, number>();
    try {
      const aggressionEvents = (await (
        prisma as unknown as {
          leagueMatchEvent: {
            findMany: (
              args: unknown,
            ) => Promise<Array<{ actorPlayerId: string | null }>>;
          };
        }
      ).leagueMatchEvent.findMany({
        where: {
          kind: "aggression",
          actorPlayerId: { in: playerIds },
          // Feuilles VALIDÉES seulement : un brouillon ou une feuille
          // invalidée ne compte ni au classement, ni ici.
          matchSheet: {
            status: "validated",
            pairing: { round: { season: { leagueId } } },
          },
        },
        select: { actorPlayerId: true },
      })) as Array<{ actorPlayerId: string | null }>;
      for (const e of aggressionEvents) {
        if (!e.actorPlayerId) continue;
        aggressionsById.set(
          e.actorPlayerId,
          (aggressionsById.get(e.actorPlayerId) ?? 0) + 1,
        );
      }
    } catch {
      // Modèle events indisponible : agressions non calculées.
    }
    // Valeur d'un joueur, libellés de poste, race, règles spéciales et Ligue
    // retenue : résolution PARTAGÉE avec la fiche de roster d'une coupe.
    const regionalLeague = meta?.regionalLeague ?? null;
    const view = await loadRosterViewMeta({
      roster: out.team.roster,
      ruleset: out.team.ruleset,
      regionalLeague,
    });
    const players = out.players.map((p: { id: string; position: string }) => {
      const s = statsById.get(p.id);
      const career = careers.get(p.id);
      return {
        ...p,
        value: s?.valueOverride ?? view.playerValue(p.position, s?.advancements ?? null),
        // Brut : l'écran signale d'un dé les compétences tirées au hasard.
        advancements: s?.advancements ?? null,
        positionName: view.positionName(p.position),
        totalTouchdowns: career?.touchdowns ?? s?.totalTouchdowns ?? 0,
        totalCasualties: career?.casualties ?? s?.totalCasualties ?? 0,
        totalCompletions: career?.completions ?? s?.totalCompletions ?? 0,
        totalInterceptions:
          career?.interceptions ?? s?.totalInterceptions ?? 0,
        aggressions: aggressionsById.get(p.id) ?? 0,
        matchesPlayed: career?.matchesPlayed ?? s?.matchesPlayed ?? 0,
        missNextMatch: s?.missNextMatch ?? false,
        nigglingInjuries: s?.nigglingInjuries ?? 0,
        statReductions: {
          ma: s?.maReduction ?? 0,
          st: s?.stReduction ?? 0,
          ag: s?.agReduction ?? 0,
          pa: s?.paReduction ?? 0,
          av: s?.avReduction ?? 0,
        },
        statusAt: s?.statusAt ?? null,
        statusSource: s?.statusSource ?? null,
      };
    });
    const { raceName, specialRules, regionalLeagues } = view;

    sendSuccess(res, {
      team: {
        ...out.team,
        raceName,
        coachName: meta?.owner?.coachName ?? null,
        teamValue: freshValues?.teamValue ?? meta?.teamValue ?? 0,
        currentValue: freshValues?.currentValue ?? meta?.currentValue ?? 0,
        rerolls: meta?.rerolls ?? 0,
        cheerleaders: meta?.cheerleaders ?? 0,
        assistants: meta?.assistants ?? 0,
        apothecary: meta?.apothecary ?? false,
        dedicatedFans: meta?.dedicatedFans ?? 0,
        logoUrl: meta?.logoUrl ?? null,
        specialRules,
        regionalLeagues,
        regionalLeague,
      },
      players,
      // Le commissaire peut retirer un joueur MORT du roster depuis cette
      // page (DELETE /players/:playerId, retrait doux sans licenciement).
      viewerIsCommissioner: league.creatorId === userId,
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/:leagueId/teams/:teamId/players/:playerId/spp */
export async function handleAdjustPlayerSpp(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId, playerId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: AdjustSppBody = req.body;
  try {
    const out = await adjustPlayerSpp({
      leagueId,
      teamId,
      playerId,
      delta: body.delta,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/:leagueId/teams/:teamId/players/:playerId/skills */
export async function handleAddPlayerSkill(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId, playerId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: AddSkillBody = req.body;
  try {
    const out = await addPlayerSkill({
      leagueId,
      teamId,
      playerId,
      skill: body.skill,
      pickKind: body.pickKind,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** DELETE /leagues/:leagueId/teams/:teamId/players/:playerId/skills */
export async function handleRemovePlayerSkill(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId, playerId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: RemoveSkillBody = req.body;
  try {
    const out = await removePlayerSkill({
      leagueId,
      teamId,
      playerId,
      skill: body.skill,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/:leagueId/teams/:teamId/players/:playerId/identity (A64) */
export async function handleUpdatePlayerIdentity(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId, playerId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: UpdatePlayerIdentityBody = req.body;
  try {
    const out = await updatePlayerIdentity({
      leagueId,
      teamId,
      playerId,
      name: body.name,
      number: body.number,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/:leagueId/teams/:teamId/players/:playerId/characteristic */
export async function handleAdjustCharacteristic(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId, playerId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: AdjustCharacteristicBody = req.body;
  try {
    const out = await adjustCharacteristic({
      leagueId,
      teamId,
      playerId,
      characteristic: body.characteristic,
      delta: body.delta,
      value: body.value,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/:leagueId/teams/:teamId/treasury */
export async function handleAdjustTreasury(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: AdjustTreasuryBody = req.body;
  try {
    const out = await adjustTreasury({
      leagueId,
      teamId,
      delta: body.delta,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * GET /leagues/:leagueId/teams/:teamId/settings — staff (valeurs,
 * plafonds, couts) et Ligue regionale (choix courant + options) d'une
 * equipe, pour l'editeur commissaire.
 */
export async function handleGetTeamSettings(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  try {
    sendSuccess(res, await getTeamSettings({ leagueId, teamId }));
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/:leagueId/teams/:teamId/staff (commissaire). */
export async function handleUpdateTeamStaff(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: UpdateStaffBody = req.body;
  const { chargeTreasury, reason, ...staff } = body;
  try {
    const out = await updateTeamStaff({
      leagueId,
      teamId,
      staff,
      chargeTreasury,
      byCommissionerId: userId,
      reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/:leagueId/teams/:teamId/regional-league (commissaire). */
export async function handleUpdateTeamRegionalLeague(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: UpdateRegionalLeagueBody = req.body;
  try {
    const out = await updateTeamRegionalLeague({
      leagueId,
      teamId,
      regionalLeague: body.regionalLeague,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** DELETE /leagues/:leagueId/seasons/:seasonId/teams/:teamId (commissaire). */
export async function handleRemoveTeamFromLeague(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, seasonId, teamId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: CommissionerRemovalBody = req.body;
  try {
    const out = await removeTeamFromLeague({
      leagueId,
      seasonId,
      teamId,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** DELETE /leagues/:leagueId/seasons/:seasonId/coaches/:coachUserId (commissaire). */
export async function handleRemoveCoachFromSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, seasonId, coachUserId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: CommissionerRemovalBody = req.body;
  try {
    const out = await removeCoachFromSeason({
      leagueId,
      seasonId,
      coachUserId,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** DELETE /leagues/:leagueId/teams/:teamId/players/:playerId (commissaire). */
export async function handleRemovePlayerFromTeam(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const { leagueId, teamId, playerId } = req.params;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const body: CommissionerRemovalBody = req.body;
  try {
    const out = await removePlayerFromTeam({
      leagueId,
      teamId,
      playerId,
      byCommissionerId: userId,
      reason: body.reason,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** GET /leagues/:leagueId/audit-log */
export async function handleGetAuditLog(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const leagueId = req.params.leagueId;
  if (!(await ensureLeagueCommissioner(userId, leagueId, res))) return;
  const limitRaw = req.query.limit;
  const limit =
    typeof limitRaw === "string" ? parseInt(limitRaw, 10) : undefined;
  try {
    const entries = await listAuditLog({
      leagueId,
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    // Filtre cote applicatif sur leagueId puisque le JSON path n'est pas
    // tres portable cross-DB. La requete service retourne deja les
    // entries "commissioner-edit:*", on filtre par newValue.leagueId.
    const filtered = entries.filter(
      (e) =>
        ((e as { newValue?: { leagueId?: string } }).newValue?.leagueId ??
          "") === leagueId,
    );
    sendSuccess(res, { entries: filtered });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

// ===========================================================
// Lot G — handlers : feuille de match v2.
// ===========================================================

/** GET /leagues/pairings/:pairingId/sheet */
export async function handleGetMatchSheet(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  if (!(await ensureVisiblePairingLeague(req, res, req.params.pairingId))) {
    return;
  }
  const query = req.query as unknown as SheetViewQuery;
  try {
    const out = await getMatchSheet({
      pairingId: req.params.pairingId,
      userId,
      side: query.side,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/pairings/:pairingId/sheet (init lazy) */
export async function handleCreateMatchSheet(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: CreateMatchSheetBody = req.body;
  try {
    const sheet = await createMatchSheet({
      pairingId: req.params.pairingId,
      userId,
      force: body?.force,
    });
    sendSuccess(res, sheet, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * POST /leagues/pairings/:pairingId/sheet/refresh — met à jour la « version
 * du match » depuis l'état courant des équipes (feuille ouverte avant la
 * validation d'une rencontre précédente). Coachs + commissaire, avant toute
 * soumission.
 */
export async function handleRefreshMatchSheet(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  try {
    const sheet = await refreshMatchSheetSnapshots({
      pairingId: req.params.pairingId,
      userId,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/pairings/:pairingId/sheet/pre-match */
export async function handleUpdatePreMatch(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: PreMatchBody = req.body;
  try {
    const sheet = await updatePreMatch({
      pairingId: req.params.pairingId,
      userId,
      payload: body,
      requireVersion: true,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * POST /leagues/pairings/:pairingId/sheet/inducements-done — ordre d'achat
 * des coups de pouce : le favori signale qu'il a fini ses achats (ou retire
 * sa confirmation). Coach du côté ou commissaire, feuille non validée.
 */
export async function handleInducementsDone(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: InducementsDoneBody = req.body;
  try {
    const sheet = await setInducementsDone({
      pairingId: req.params.pairingId,
      userId,
      side: body.side,
      done: body.done,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** PATCH /leagues/pairings/:pairingId/sheet/post-match */
export async function handleUpdatePostMatch(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: PostMatchBody = req.body;
  try {
    const sheet = await updatePostMatch({
      pairingId: req.params.pairingId,
      userId,
      payload: body,
      requireVersion: true,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * PATCH /leagues/pairings/:pairingId/sheet/raise-dead
 *
 * Maîtres de la Non-vie — le coach relève un adversaire tué (ou y renonce
 * avec `victimId: null`). Réservé au coach du côté et au commissaire, tant
 * que la feuille n'est pas validée ; le service vérifie la règle spéciale de
 * l'équipe, l'éligibilité du mort et le poste choisi.
 */
export async function handleUpdateRaiseDead(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: RaiseDeadBody = req.body;
  try {
    const sheet = await updateRaisedDead({
      pairingId: req.params.pairingId,
      userId,
      side: body.side,
      victimId: body.victimId,
      position: body.position ?? null,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * PATCH /leagues/pairings/:pairingId/sheet/hate-choices
 *
 * Haine (X) — le coach retient le Mot-clé haï par un de ses joueurs blessés,
 * parmi ceux de l'adversaire qui l'a mis sur la touche (`keyword: null`
 * revient au premier Mot-clé). Réservé au coach du côté du BLESSÉ et au
 * commissaire, tant que la feuille n'est pas validée ; le service revalide
 * chaque entrée contre les candidats dérivés de la feuille.
 */
export async function handleUpdateHateChoices(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: HateChoicesBody = req.body;
  try {
    const sheet = await updateHateChoices({
      pairingId: req.params.pairingId,
      userId,
      choices: body.choices,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * POST /leagues/pairings/:pairingId/sheet/journeymen/:journeymanId/roll-random-primary
 *
 * Tirage « Compétence Principale au hasard » d'un journalier de la feuille
 * (2 candidats, seed déterministe). Réservé au coach du côté du journalier
 * et au commissaire, tant que la feuille n'est pas validée.
 */
export async function handleRollJourneymanRandomPrimary(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: RollRandomPrimaryBody = req.body;
  try {
    const out = await rollJourneymanRandomPrimary({
      pairingId: req.params.pairingId,
      userId,
      journeymanId: req.params.journeymanId,
      category: body.category,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/pairings/:pairingId/sheet/invalidate (commissaire). */
export async function handleInvalidateMatchSheet(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: InvalidateSheetBody = req.body;
  try {
    const out = await invalidateMatchSheet({
      pairingId: req.params.pairingId,
      userId,
      reason: body.reason,
      removeConsumedAdvancements: body.removeConsumedAdvancements,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** GET /leagues/pairings/:pairingId/sheet/can-invalidate */
export async function handleCanInvalidate(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  if (!(await ensureVisiblePairingLeague(req, res, req.params.pairingId))) {
    return;
  }
  try {
    const out = await canInvalidateMatchSheet({
      pairingId: req.params.pairingId,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

export async function handleSheetClock(req: AuthenticatedRequest, res: Response): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  try {
    sendSuccess(res, await sheetClock(req.params.pairingId, userId, req.method === "POST" ? req.body : undefined));
  } catch (error) {
    domainError(res, error);
  }
}

/** POST /leagues/pairings/:pairingId/sheet/events */
export async function handleAddMatchSheetEvent(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: AddEventBody = req.body;
  try {
    const ev = await addMatchSheetEvent({
      pairingId: req.params.pairingId,
      userId,
      event: body,
    });
    sendSuccess(res, ev, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** DELETE /leagues/pairings/:pairingId/sheet/events/:eventId */
export async function handleRemoveMatchSheetEvent(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  try {
    const out = await removeMatchSheetEvent({
      pairingId: req.params.pairingId,
      userId,
      eventId: req.params.eventId,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/pairings/:pairingId/sheet/submit */
export async function handleSubmitMatchSheet(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: SheetSideBody = req.body;
  try {
    const sheet = await submitByCoach({
      pairingId: req.params.pairingId,
      userId,
      side: body.side,
      ...(body.contentRevision !== undefined && { contentRevision: body.contentRevision }),
      requireVersion: true,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/pairings/:pairingId/sheet/unsubmit */
export async function handleUnsubmitMatchSheet(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: SheetSideBody = req.body;
  try {
    const sheet = await unsubmitByCoach({
      pairingId: req.params.pairingId,
      userId,
      side: body.side,
    });
    sendSuccess(res, sheet);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/** POST /leagues/pairings/:pairingId/sheet/validate */
export async function handleValidateMatchSheet(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const body: ValidateMatchSheetBody = req.body;
  try {
    const out = await validateByCommissioner({
      pairingId: req.params.pairingId,
      userId,
      contentRevision: body?.contentRevision,
      requireVersion: true,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * Lot H — GET /leagues/me/pending-validations
 *
 * Liste tous les matchs (toutes ligues du commissaire) en attente de
 * validation (`both_submitted`). Source de la cloche de notification.
 */
export async function handleListPendingValidations(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  try {
    const items = await listPendingValidationsForCommissioner(userId);
    sendSuccess(res, { pending: items, count: items.length });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

// ===========================================================
// Lot J — handlers : classements top-N joueurs.
// ===========================================================

/**
 * GET /leagues/seasons/:seasonId/leaderboards?topN=5[&teamId=...]
 * Endpoint public — les stats joueurs sont consultables sans login.
 */
export async function handleGetLeaderboards(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  if (!(await ensureVisibleSeason(req, res, seasonId))) return;
  const topNRaw = req.query.topN;
  const topN = typeof topNRaw === "string" ? parseInt(topNRaw, 10) : undefined;
  const teamId =
    typeof req.query.teamId === "string" ? req.query.teamId : undefined;
  try {
    const catalogue = await computeLeaderboards({
      seasonId,
      topN: Number.isFinite(topN) ? topN : undefined,
      teamId,
    });
    sendSuccess(res, {
      ...catalogue,
      categories: LEADERBOARD_CATEGORIES,
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * GET /leagues/seasons/:seasonId/leaderboards/by-team?topN=3
 * Decline les classements top-N par equipe inscrite.
 */
export async function handleGetLeaderboardsByTeam(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  if (!(await ensureVisibleSeason(req, res, seasonId))) return;
  const topNRaw = req.query.topN;
  const topN = typeof topNRaw === "string" ? parseInt(topNRaw, 10) : undefined;
  try {
    const teams = await computeLeaderboardsByTeam({
      seasonId,
      topN: Number.isFinite(topN) ? topN : undefined,
    });
    // A66 — comme la vue globale, chaque catalogue par equipe doit
    // embarquer `categories` : l'UI itere dessus (crash client sinon).
    sendSuccess(res, {
      seasonId,
      teams: teams.map((t) => ({
        ...t,
        catalogue: { ...t.catalogue, categories: LEADERBOARD_CATEGORIES },
      })),
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * GET /leagues/seasons/:seasonId/leaderboards/teams?topN=5
 * Tops PAR EQUIPE (totaux de saison) : « les 5 meilleures equipes
 * marqueuses de TD », meilleure defense, etc. Endpoint public comme
 * les classements joueurs.
 */
export async function handleGetTeamLeaderboards(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const seasonId = req.params.seasonId;
  if (!(await ensureVisibleSeason(req, res, seasonId))) return;
  const topNRaw = req.query.topN;
  const topN = typeof topNRaw === "string" ? parseInt(topNRaw, 10) : undefined;
  try {
    const catalogue = await computeTeamLeaderboards({
      seasonId,
      topN: Number.isFinite(topN) ? topN : undefined,
    });
    sendSuccess(res, {
      ...catalogue,
      categories: TEAM_LEADERBOARD_CATEGORIES,
    });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * PATCH /leagues/seasons/:seasonId/playoff-bracket/participants
 *
 * Le commissaire fournit la liste complete des seeds du bracket
 * (taille = playoffSize). Le service refuse si un match du round 1
 * a deja ete lance / joue.
 */
export async function handleOverridePlayoffParticipants(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: { participantIds: string[] } = req.body;
  if (
    !body ||
    !Array.isArray(body.participantIds) ||
    body.participantIds.length === 0
  ) {
    sendError(res, "participantIds[] requis", 400);
    return;
  }
  try {
    const out = await overridePlayoffParticipants({
      seasonId,
      participantIds: body.participantIds,
    });
    sendSuccess(res, out);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * PATCH /leagues/seasons/:seasonId/playoff-bracket/publish
 *
 * Publie (ou dépublie) le bracket de playoffs. Réservé au commissaire.
 * Le bracket est généré automatiquement à la clôture de la phase
 * régulière : cette action est ce qui le rend visible aux coachs, une
 * fois les seeds vérifiés.
 */
export async function handlePublishPlayoffBracket(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: { published?: unknown } = req.body ?? {};
  if (typeof body.published !== "boolean") {
    sendError(res, "published (boolean) requis", 400);
    return;
  }
  try {
    const out = await setPlayoffsPublished(seasonId, body.published);
    if (!out.ok) {
      sendError(
        res,
        out.reason === "season-missing"
          ? "Saison introuvable"
          : "Aucun bracket de playoffs à publier pour cette saison",
        out.reason === "season-missing" ? 404 : 400,
      );
      return;
    }
    sendSuccess(res, { seasonId, playoffsPublished: out.published });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.A.3 — Ouvre une saison aux inscriptions (`draft -> scheduled`).
 * Reserve au createur de la ligue. No-op si deja `scheduled`.
 */
export async function handleOpenSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  try {
    await openSeasonForRegistration(seasonId);
    sendSuccess(res, { seasonId, status: "scheduled" });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.A.3 — Demarre une saison : genere le calendrier round-robin et
 * passe la saison a `in_progress`. Reserve au createur de la ligue.
 */
export async function handleStartSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: StartSeasonBody = req.body;
  try {
    const result = await startSeason(seasonId, {
      doubleRoundRobin: body.doubleRoundRobin,
      firstRoundStartDate: body.firstRoundStartDate ?? null,
      roundDurationDays: body.roundDurationDays ?? null,
    });
    sendSuccess(res, result, 201);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.A.3 — Regenere le calendrier d'une saison. Refuse si un match a
 * deja ete comptabilise. Reserve au createur de la ligue.
 */
export async function handleRegenerateSchedule(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: StartSeasonBody = req.body;
  try {
    const result = await regenerateSchedule(seasonId, {
      doubleRoundRobin: body.doubleRoundRobin,
      firstRoundStartDate: body.firstRoundStartDate ?? null,
      roundDurationDays: body.roundDurationDays ?? null,
    });
    sendSuccess(res, result);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.A.3 — Force la cloture d'une saison (admin). Cancelle les
 * pairings non joues et passe la saison en `completed`. Reserve au
 * createur de la ligue.
 */
export async function handleCloseSeason(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  try {
    await closeSeason(seasonId);
    sendSuccess(res, { seasonId, status: "completed" });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.B.5 — Mise a jour des options de configuration d'une saison par le
 * commissaire (createur de la ligue) : activation du "coup de mecene"
 * (`meceneEnabled`) et taille du bracket de playoffs (`playoffSize`).
 * `meceneEnabled` est modifiable quel que soit le statut de la saison ;
 * `playoffSize` seulement tant que le bracket n'est pas genere et que
 * la saison n'est pas cloturee (sinon le bracket existant ou le
 * palmares contrediraient la nouvelle valeur).
 */
export async function handleUpdateSeasonConfig(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const seasonId = req.params.seasonId;
  if (!(await ensureLeagueCreator(userId, seasonId, res))) return;
  const body: UpdateSeasonConfigBody = req.body;
  try {
    if (body.playoffSize !== undefined) {
      const current = await prisma.leagueSeason.findUnique({
        where: { id: seasonId },
        select: { status: true },
      });
      if (current?.status === "completed") {
        sendError(
          res,
          "Saison cloturee : la taille du bracket n'est plus modifiable",
          409,
        );
        return;
      }
      // Même fenêtre que le quota de poule (`bracketRoundsWhere`) : un tour
      // de bracket créé à la main n'a que son `bracketSlot`.
      const playoffRounds = await prisma.leagueRound.count({
        where: bracketRoundsWhere(seasonId),
      });
      if (playoffRounds > 0) {
        sendError(
          res,
          "Bracket deja genere : la taille des playoffs n'est plus modifiable",
          409,
        );
        return;
      }
    }
    const season = await prisma.leagueSeason.update({
      where: { id: seasonId },
      data: {
        ...(body.meceneEnabled !== undefined
          ? { meceneEnabled: body.meceneEnabled }
          : {}),
        ...(body.playoffSize !== undefined
          ? { playoffSize: body.playoffSize }
          : {}),
      },
      select: { id: true, meceneEnabled: true, playoffSize: true },
    });
    sendSuccess(res, { season });
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * L2.A.11c — Force un forfait sur un pairing. Reserve au createur de
 * la ligue (verifie via le `seasonId` extrait du pairing). Le cron
 * `sweepDeadlinePairings` fait pareil automatiquement a la deadline,
 * ce handler donne juste un levier admin manuel anticipe.
 */
export async function handleForfeitPairing(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const pairingId = req.params.pairingId;
  const body: ForfeitPairingBody = req.body;

  // On a besoin du seasonId du pairing pour verifier que l'appelant
  // est bien le creator de la ligue. On le lit ici plutot que dans
  // `recordForfeit` pour garder le service decouple de l'autorisation.
  const pairing = await prisma.leaguePairing.findUnique({
    where: { id: pairingId },
    select: { id: true, round: { select: { seasonId: true } } },
  });
  if (!pairing) {
    sendError(res, "Pairing introuvable", 404);
    return;
  }
  if (!(await ensureLeagueCreator(userId, pairing.round.seasonId, res))) {
    return;
  }

  try {
    const result = await recordForfeit({
      pairingId,
      side: body?.side,
      winnerScore: body?.winnerScore,
    });
    sendSuccess(res, result);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * Workstream ligue offline — saisie manuelle d'un resultat de match joue
 * hors-ligne (tabletop). Reservee au createur de la ligue (meme controle
 * que le forfait). Le pairing doit etre encore non joue.
 */
export async function handleRecordOfflineResult(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const pairingId = req.params.pairingId;
  const body: RecordOfflineResultBody = req.body;

  const pairing = await prisma.leaguePairing.findUnique({
    where: { id: pairingId },
    select: { id: true, round: { select: { seasonId: true } } },
  });
  if (!pairing) {
    sendError(res, "Pairing introuvable", 404);
    return;
  }
  if (!(await ensureLeagueCreator(userId, pairing.round.seasonId, res))) {
    return;
  }

  try {
    const result = await recordOfflineLeagueResult({
      pairingId,
      scoreHome: body.scoreHome,
      scoreAway: body.scoreAway,
      casualtiesHome: body.casualtiesHome,
      casualtiesAway: body.casualtiesAway,
      playerStats: body.playerStats,
      winningsHome: body.winningsHome,
      winningsAway: body.winningsAway,
      dedicatedFansDeltaHome: body.dedicatedFansDeltaHome,
      dedicatedFansDeltaAway: body.dedicatedFansDeltaAway,
      injuries: body.injuries,
    });
    if ("skipped" in result) {
      sendError(res, `Resultat non enregistre (${result.reason})`, 409);
      return;
    }
    sendSuccess(res, result);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * Workstream ligue offline (W-B4) — saisie brute d'un resultat offline deja
 * enregistre, pour pre-remplir la modale d'edition. Createur only. 404 si le
 * pairing n'a pas de resultat offline comptabilise.
 */
export async function handleGetOfflineResult(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const pairingId = req.params.pairingId;

  const pairing = await prisma.leaguePairing.findUnique({
    where: { id: pairingId },
    select: {
      id: true,
      round: { select: { seasonId: true } },
      match: {
        select: { mode: true, leagueScoredAt: true, offlineResultInput: true },
      },
    },
  });
  if (!pairing) {
    sendError(res, "Pairing introuvable", 404);
    return;
  }
  if (!(await ensureLeagueCreator(userId, pairing.round.seasonId, res))) {
    return;
  }
  const match = pairing.match as {
    mode: string;
    leagueScoredAt: Date | null;
    offlineResultInput: unknown;
  } | null;
  if (!match || match.mode !== OFFLINE_MATCH_MODE || !match.leagueScoredAt) {
    sendError(res, "Aucun resultat offline pour ce pairing", 404);
    return;
  }
  const snapshot = parseOfflineSnapshot(match.offlineResultInput);
  if (!snapshot) {
    sendError(res, "Snapshot de resultat indisponible", 404);
    return;
  }
  sendSuccess(res, { input: snapshot.input });
}

/**
 * Workstream ligue offline (W-B3) — EDITION d'un resultat deja saisi, en cas
 * d'erreur de saisie. Reservee au createur. Annule la saisie existante puis
 * re-saisit (cf. editOfflineLeagueResult). Refus (409) si un effet a deja ete
 * consomme (level-up, saison clôturee, playoffs, mort).
 */
export async function handleEditOfflineResult(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const pairingId = req.params.pairingId;
  const body: RecordOfflineResultBody = req.body;

  const pairing = await prisma.leaguePairing.findUnique({
    where: { id: pairingId },
    select: { id: true, round: { select: { seasonId: true } } },
  });
  if (!pairing) {
    sendError(res, "Pairing introuvable", 404);
    return;
  }
  if (!(await ensureLeagueCreator(userId, pairing.round.seasonId, res))) {
    return;
  }

  try {
    const result = await editOfflineLeagueResult({
      pairingId,
      scoreHome: body.scoreHome,
      scoreAway: body.scoreAway,
      casualtiesHome: body.casualtiesHome,
      casualtiesAway: body.casualtiesAway,
      playerStats: body.playerStats,
      winningsHome: body.winningsHome,
      winningsAway: body.winningsAway,
      dedicatedFansDeltaHome: body.dedicatedFansDeltaHome,
      dedicatedFansDeltaAway: body.dedicatedFansDeltaAway,
      injuries: body.injuries,
    });
    if ("skipped" in result) {
      sendError(res, `Edition refusee (${result.reason})`, 409);
      return;
    }
    sendSuccess(res, result);
  } catch (e: unknown) {
    domainError(res, e);
  }
}

/**
 * Workstream ligue offline (Phase 2b) — rosters des deux equipes d'un
 * pairing, pour la saisie de stats par joueur (SPP). Reservee au createur
 * de la ligue : `GET /team/:id` est owner-only, donc inutilisable ici.
 */
export async function handleGetPairingRosters(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = requireUserId(req, res);
  if (!userId) return;
  const pairingId = req.params.pairingId;
  const pairing = await prisma.leaguePairing.findUnique({
    where: { id: pairingId },
    select: {
      round: { select: { seasonId: true } },
      homeParticipant: {
        select: { teamId: true, team: { select: { name: true } } },
      },
      awayParticipant: {
        select: { teamId: true, team: { select: { name: true } } },
      },
    },
  });
  if (!pairing || !pairing.homeParticipant || !pairing.awayParticipant) {
    sendError(res, "Pairing introuvable", 404);
    return;
  }
  if (!(await ensureLeagueCreator(userId, pairing.round.seasonId, res))) {
    return;
  }

  const playerSelect = {
    id: true,
    name: true,
    number: true,
    position: true,
    spp: true,
  } as const;
  const [homePlayers, awayPlayers] = await Promise.all([
    prisma.teamPlayer.findMany({
      where: { teamId: pairing.homeParticipant.teamId },
      select: playerSelect,
      orderBy: { number: "asc" },
    }),
    prisma.teamPlayer.findMany({
      where: { teamId: pairing.awayParticipant.teamId },
      select: playerSelect,
      orderBy: { number: "asc" },
    }),
  ]);

  sendSuccess(res, {
    home: {
      teamId: pairing.homeParticipant.teamId,
      teamName: pairing.homeParticipant.team.name,
      players: homePlayers,
    },
    away: {
      teamId: pairing.awayParticipant.teamId,
      teamName: pairing.awayParticipant.team.name,
      players: awayPlayers,
    },
  });
}

// L2.B.5 — Coup de mecene (1x par saison ligue par equipe). Le coach
// proprietaire de l'equipe declenche, on credite +100k po.
async function handlePlayMecene(
  req: AuthenticatedRequest,
  res: Response,
): Promise<void> {
  const userId = req.user?.id;
  if (!userId) {
    sendError(res, "Non authentifie", 401);
    return;
  }
  const { seasonId, teamId } = req.params;
  if (!seasonId || !teamId) {
    sendError(res, "seasonId et teamId requis", 400);
    return;
  }

  // Verite cote serveur : seul le owner de l'equipe peut declencher.
  const team = await prisma.team.findFirst({
    where: { id: teamId, ownerId: userId },
    select: { id: true },
  });
  if (!team) {
    sendError(res, "Equipe introuvable ou non autorisee", 404);
    return;
  }

  try {
    const result = await playMecene({ prisma, seasonId, teamId });
    sendSuccess(res, result);
  } catch (e: unknown) {
    if (e instanceof LeaguePatronError) {
      const status =
        e.code === "season_not_found" || e.code === "team_not_found"
          ? 404
          : e.code === "team_not_in_season"
            ? 404
            : e.code === "already_played"
              ? 409
              : 400;
      sendError(res, e.message, status);
      return;
    }
    domainError(res, e);
  }
}

const router = Router();

router.post("/", authUser, validate(createLeagueSchema), handleCreateLeague);
router.patch(
  "/:id",
  authUser,
  validate(updateLeagueSchema),
  handleUpdateLeague,
);
// Hors verrou d'édition : un commissaire garde la main sur l'ordre de son
// classement même une fois sa ligue lancée (le tri se fait à la lecture).
router.patch(
  "/:id/standings-order",
  authUser,
  validate(leagueStandingsOrderSchema),
  handleSetLeagueStandingsOrder,
);
router.get(
  "/",
  authUser,
  validateQuery(listLeaguesQuerySchema),
  handleListLeagues,
);
// S26.6b — catalogue public des themes (pas d'auth : contenu de jeu
// statique, utilise par l'UI calendrier et le sitemap SEO).
router.get("/themes", handleListThemes);
// S26.6b — listing public des saisons d'un theme (pas d'auth : sert
// l'UI calendrier `/leagues/seasons` accessible aux non-loggues).
router.get(
  "/seasons/themed",
  validateQuery(listSeasonsByThemeQuerySchema),
  handleListSeasonsByTheme,
);
router.get("/:id", authUser, handleGetLeague);
router.post(
  "/:id/seasons",
  authUser,
  validate(createSeasonSchema),
  handleCreateSeason,
);
router.post(
  "/seasons/:seasonId/join",
  authUser,
  validate(joinSeasonSchema),
  handleJoinSeason,
);
router.post(
  "/seasons/:seasonId/leave",
  authUser,
  validate(joinSeasonSchema),
  handleLeaveSeason,
);
router.post(
  "/seasons/:seasonId/rounds",
  authUser,
  validate(createRoundSchema),
  handleCreateRound,
);
// Lot F — saisie manuelle de matchs : creation d'un round vide hors
// du calendrier auto-genere + ajout de pairings.
router.post(
  "/seasons/:seasonId/rounds/manual",
  authUser,
  validate(createManualRoundSchema),
  handleCreateManualRound,
);
router.post(
  "/rounds/:roundId/pairings",
  authUser,
  validate(createManualPairingSchema),
  handleCreateManualPairing,
);
router.delete("/pairings/:pairingId", authUser, handleDeleteManualPairing);
router.patch(
  "/pairings/:pairingId",
  authUser,
  validate(updateManualPairingSchema),
  handleUpdateManualPairing,
);
// Date prévisionnelle d'une rencontre : les deux coachs impliqués ou le
// commissaire (l'autorisation est résolue par le service).
router.patch(
  "/pairings/:pairingId/schedule",
  authUser,
  validate(schedulePairingSchema),
  handleSchedulePairing,
);
// Relance d'une journée : réservé au commissaire (le service tranche).
router.post("/rounds/:roundId/remind", authUser, handleRemindRound);
// Outils de calendrier du commissaire (renommer / supprimer une journée,
// supprimer une saison) : handlers et règles dans `league-calendar-admin`.
router.use(leagueCalendarAdminRouter);

// Lot C — gestion des poules (groups). Mutation reservee au
// commissaire ; lecture sans compte pour une ligue publique (affichage des
// poules dans le calendrier / standings). `optionalAuthUser` : une ligue
// privée n'est servie qu'à ses membres, et reste introuvable pour les autres.
router.get("/seasons/:seasonId/pools", optionalAuthUser, handleListPools);
router.post(
  "/seasons/:seasonId/pools",
  authUser,
  validate(createPoolSchema),
  handleCreatePool,
);
router.post(
  "/seasons/:seasonId/pools/assign",
  authUser,
  validate(assignPoolsSchema),
  handleAssignPools,
);
router.post(
  "/seasons/:seasonId/pools/auto-assign",
  authUser,
  handleAutoAssignPools,
);
router.patch(
  "/pools/:poolId",
  authUser,
  validate(updatePoolSchema),
  handleUpdatePool,
);
router.delete("/pools/:poolId", authUser, handleDeletePool);

// Lot D — override des participants du bracket (avant le 1er match
// playoff joue). Permet de gerer un desistement tardif.
router.patch(
  "/seasons/:seasonId/playoff-bracket/participants",
  authUser,
  handleOverridePlayoffParticipants,
);
// Publication du bracket : tant qu'elle n'a pas eu lieu, seuls les
// commissaires voient les playoffs (bracket ET rounds du calendrier).
router.patch(
  "/seasons/:seasonId/playoff-bracket/publish",
  authUser,
  handlePublishPlayoffBracket,
);

// Lot G — feuille de match v2 (saisie joueurs + validation commissaire).
router.get(
  "/pairings/:pairingId/sheet",
  authUser,
  validateQuery(sheetViewQuerySchema),
  handleGetMatchSheet,
);
router.post(
  "/pairings/:pairingId/sheet",
  authUser,
  validate(createMatchSheetSchema),
  handleCreateMatchSheet,
);
router.post(
  "/pairings/:pairingId/sheet/refresh",
  authUser,
  handleRefreshMatchSheet,
);
router.patch(
  "/pairings/:pairingId/sheet/pre-match",
  authUser,
  validate(preMatchSchema),
  handleUpdatePreMatch,
);
// Ordre d'achat des coups de pouce : « J'ai fini mes achats » du favori.
router.post(
  "/pairings/:pairingId/sheet/inducements-done",
  authUser,
  validate(inducementsDoneSchema),
  handleInducementsDone,
);
// Polish — apres-match (override tresorerie, fans, erreurs couteuses,
// achats, MVP).
router.patch(
  "/pairings/:pairingId/sheet/post-match",
  authUser,
  validate(postMatchSchema),
  handleUpdatePostMatch,
);
// Maîtres de la Non-vie — « Relever le Mort » (une fois par match).
router.patch(
  "/pairings/:pairingId/sheet/raise-dead",
  authUser,
  validate(raiseDeadSchema),
  handleUpdateRaiseDead,
);
// Haine (X) — Mot-clé haï choisi parmi ceux de l'adversaire qui a blessé.
router.patch(
  "/pairings/:pairingId/sheet/hate-choices",
  authUser,
  validate(hateChoicesSchema),
  handleUpdateHateChoices,
);
router.get("/pairings/:pairingId/sheet/clock", authUser, handleSheetClock);
router.post("/pairings/:pairingId/sheet/clock", authUser, validate(clockCommand), handleSheetClock);
router.post(
  "/pairings/:pairingId/sheet/engine",
  authUser,
  requireFeatureFlag("online_play"),
  async (req: AuthenticatedRequest, res: Response) => {
    const userId = requireUserId(req, res);
    if (!userId) return;
    const { matchId, contentRevision } = req.body ?? {};
    if ((matchId !== null && (typeof matchId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(matchId))) ||
        !Number.isSafeInteger(contentRevision) || contentRevision < 0) {
      sendError(res, "Identifiant de partie ou révision invalide", 400);
      return;
    }
    try {
      const result = await connectEngineSheet({ pairingId: req.params.pairingId, userId, matchId, contentRevision });
      sendSuccess(res, result);
    } catch (error) {
      domainError(res, error);
    }
  },
);
router.post(
  "/pairings/:pairingId/sheet/events",
  authUser,
  validate(addEventSchema),
  handleAddMatchSheetEvent,
);
// Évolution d'un journalier : tirage « Hasard » servi par la feuille (pas
// de ligne TeamPlayer pour l'endpoint d'équipe).
router.post(
  "/pairings/:pairingId/sheet/journeymen/:journeymanId/roll-random-primary",
  authUser,
  validate(rollRandomPrimarySchema),
  handleRollJourneymanRandomPrimary,
);
router.delete(
  "/pairings/:pairingId/sheet/events/:eventId",
  authUser,
  handleRemoveMatchSheetEvent,
);
router.post(
  "/pairings/:pairingId/sheet/submit",
  authUser,
  validate(sheetSideSchema),
  handleSubmitMatchSheet,
);
router.post(
  "/pairings/:pairingId/sheet/unsubmit",
  authUser,
  validate(sheetSideSchema),
  handleUnsubmitMatchSheet,
);
router.post(
  "/pairings/:pairingId/sheet/validate",
  authUser,
  validate(validateMatchSheetSchema),
  handleValidateMatchSheet,
);
// Polish — invalidation post-validation (fenetre de correction) +
// check d'eligibilite pour piloter l'UI.
router.get(
  "/pairings/:pairingId/sheet/can-invalidate",
  authUser,
  handleCanInvalidate,
);
router.post(
  "/pairings/:pairingId/sheet/invalidate",
  authUser,
  validate(invalidateSheetSchema),
  handleInvalidateMatchSheet,
);
// Lot H — liste des matchs a valider pour le commissaire (cloche).
router.get("/me/pending-validations", authUser, handleListPendingValidations);

// Lot J — classements top-N joueurs (sans compte pour une ligue publique,
// membres seulement pour une ligue privée). Decline aussi par equipe via
// /by-team pour le mode "top 3 par equipe".
router.get(
  "/seasons/:seasonId/leaderboards",
  optionalAuthUser,
  handleGetLeaderboards,
);
router.get(
  "/seasons/:seasonId/leaderboards/by-team",
  optionalAuthUser,
  handleGetLeaderboardsByTeam,
);
// Tops PAR EQUIPE (totaux de saison) — mode « Par equipe » de la page
// classements (top 5 equipes marqueuses de TD, etc.).
router.get(
  "/seasons/:seasonId/leaderboards/teams",
  optionalAuthUser,
  handleGetTeamLeaderboards,
);

// Outils du commissaire : une équipe supprimée n'est plus modifiable. Le
// retrait d'une inscription (`/seasons/:seasonId/teams/:teamId`) reste permis.
router.use("/:leagueId/teams/:teamId", rejectDeletedTeamWrite("teamId"));

// Roster en lecture seule, visible par tout coach inscrit a la ligue.
router.get(
  "/:leagueId/teams/:teamId/roster-view",
  authUser,
  handleGetLeagueTeamRoster,
);

// Lot I — edition ex-post des equipes par le commissaire.
router.get("/:leagueId/teams/:teamId/players/:playerId/correction", authUser, rosterHandler("league"));
router.get("/:leagueId/teams/:teamId/correction", authUser, rosterHandler("league"));
router.patch("/:leagueId/teams/:teamId/players/:playerId/correction", authUser, rosterHandler("league"));
router.patch("/:leagueId/teams/:teamId/correction", authUser, rosterHandler("league"));

router.get("/:leagueId/teams/:teamId/roster", authUser, handleGetTeamForEdit);
router.post(
  "/:leagueId/teams/:teamId/players/:playerId/spp",
  authUser,
  validate(adjustSppSchema),
  handleAdjustPlayerSpp,
);
router.post(
  "/:leagueId/teams/:teamId/players/:playerId/skills",
  authUser,
  validate(addSkillSchema),
  handleAddPlayerSkill,
);
router.delete(
  "/:leagueId/teams/:teamId/players/:playerId/skills",
  authUser,
  validate(removeSkillSchema),
  handleRemovePlayerSkill,
);
// A64 — identite du joueur (nom + numero) par le commissaire.
router.patch(
  "/:leagueId/teams/:teamId/players/:playerId/identity",
  authUser,
  validate(updatePlayerIdentitySchema),
  handleUpdatePlayerIdentity,
);
router.patch(
  "/:leagueId/teams/:teamId/players/:playerId/characteristic",
  authUser,
  validate(adjustCharacteristicSchema),
  handleAdjustCharacteristic,
);
router.patch(
  "/:leagueId/teams/:teamId/treasury",
  authUser,
  validate(adjustTreasurySchema),
  handleAdjustTreasury,
);
// Reglages d'equipe : staff (relances, cheerleaders, assistants,
// apothicaire, fans devoues) et Ligue regionale.
router.get(
  "/:leagueId/teams/:teamId/settings",
  authUser,
  handleGetTeamSettings,
);
router.patch(
  "/:leagueId/teams/:teamId/staff",
  authUser,
  validate(updateStaffSchema),
  handleUpdateTeamStaff,
);
router.patch(
  "/:leagueId/teams/:teamId/regional-league",
  authUser,
  validate(updateRegionalLeagueSchema),
  handleUpdateTeamRegionalLeague,
);
// Suppression commissaire (equipe / joueur pre-saison, tant qu'aucun
// match n'a ete joue).
router.delete(
  "/:leagueId/seasons/:seasonId/teams/:teamId",
  authUser,
  validate(commissionerRemovalSchema),
  handleRemoveTeamFromLeague,
);
router.delete(
  "/:leagueId/seasons/:seasonId/coaches/:coachUserId",
  authUser,
  validate(commissionerRemovalSchema),
  handleRemoveCoachFromSeason,
);
router.delete(
  "/:leagueId/teams/:teamId/players/:playerId",
  authUser,
  validate(commissionerRemovalSchema),
  handleRemovePlayerFromTeam,
);
router.get("/:leagueId/audit-log", authUser, handleGetAuditLog);
// L2.A.3 — Routes admin saison (ouverture inscriptions, demarrage,
// regeneration calendrier, cloture forcee). Reservees au createur.
router.post("/seasons/:seasonId/open", authUser, handleOpenSeason);
router.post(
  "/seasons/:seasonId/start",
  authUser,
  validate(startSeasonSchema),
  handleStartSeason,
);
router.post(
  "/seasons/:seasonId/regenerate",
  authUser,
  validate(startSeasonSchema),
  handleRegenerateSchedule,
);
router.post("/seasons/:seasonId/close", authUser, handleCloseSeason);
// L2.B.5 — Configuration de saison par le commissaire (ex : activer le
// "coup de mecene"). Createur de la ligue uniquement.
router.patch(
  "/seasons/:seasonId/config",
  authUser,
  validate(updateSeasonConfigSchema),
  handleUpdateSeasonConfig,
);
// L2.A.11c — Forfait force par le createur de la ligue. Le cron
// `sweepDeadlinePairings` fait l'equivalent automatiquement a la
// deadline, ceci permet un trigger admin manuel anticipe.
router.post(
  "/pairings/:pairingId/forfeit",
  authUser,
  validate(forfeitPairingSchema),
  handleForfeitPairing,
);
// Workstream ligue offline — saisie manuelle d'un resultat de match joue
// hors-ligne (tabletop). Reservee au createur de la ligue.
router.post(
  "/pairings/:pairingId/result",
  authUser,
  validate(recordOfflineResultSchema),
  handleRecordOfflineResult,
);
// W-B3 — edition d'un resultat offline deja saisi (correction d'erreur de
// saisie). Createur only. Annule puis re-saisit ; 409 si effet consomme.
router.put(
  "/pairings/:pairingId/result",
  authUser,
  validate(recordOfflineResultSchema),
  handleEditOfflineResult,
);
// Rosters des 2 equipes d'un pairing (createur only) pour la saisie de
// stats par joueur.
router.get("/pairings/:pairingId/rosters", authUser, handleGetPairingRosters);
// W-B4 — saisie brute d'un resultat offline existant (createur only) pour
// pre-remplir la modale d'edition.
router.get("/pairings/:pairingId/result", authUser, handleGetOfflineResult);
router.get("/seasons/:seasonId/standings", authUser, handleGetStandings);
// L2.C.1 — recap de fin de saison : champion + awards. Sans compte pour une
// ligue publique (page recap indexable / partageable) ; une ligue privée n'est
// servie qu'à ses membres — d'où `optionalAuthUser` plutôt que rien.
router.get(
  "/seasons/:seasonId/awards",
  optionalAuthUser,
  handleGetSeasonAwards,
);
// L2.C.3 — bracket playoffs (public, indexable).
router.get(
  "/seasons/:seasonId/playoff-bracket",
  optionalAuthUser,
  handleGetPlayoffBracket,
);
// L2.C.3 — demarrage manuel des playoffs (createur de la ligue).
router.post(
  "/seasons/:seasonId/playoff/start",
  authUser,
  validate(startPlayoffsSchema),
  handleStartPlayoffs,
);
router.get("/seasons/:seasonId", authUser, handleGetSeason);

// L2.B.5 — Coup de mecene par equipe et par saison.
router.post(
  "/seasons/:seasonId/teams/:teamId/mecene",
  authUser,
  handlePlayMecene,
);

export default router;
