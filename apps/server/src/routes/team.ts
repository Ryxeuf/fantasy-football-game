import { Router } from "express";
import { authUser } from "../middleware/authUser";
import { requireFeatureFlag } from "../middleware/requireFeatureFlag";
import { ONLINE_PLAY_FLAG } from "../services/featureFlags";
import { rejectDeletedTeamWrite } from "../middleware/rejectDeletedTeamWrite";
import { validate, validateQuery } from "../middleware/validate";
import {
  createFromRosterSchema,
  buildTeamSchema,
  updateTeamSchema,
  updateTeamInfoSchema,
  purchaseSchema,
  addPlayerSchema,
  updatePlayerSkillsSchema,
  updatePlayerIdentitySchema,
  addStarPlayerToTeamSchema,
  saveRosterSchema,
  designateCaptainSchema,
  updateStartingPspPoolSchema,
  updateInitialBudgetSchema,
  renameTeamSchema,
  updateTeamDescriptionSchema,
  updateTeamJerseySchema,
  buildInducementsQuerySchema,
} from "../schemas/team.schemas";
import { handleGetBuildInducements } from "./team-build-inducements-handler";
import { chooseTeamSchema } from "../schemas/match.schemas";
import { handleSetTeamShare, shareTeamSchema } from "./team-share-handlers";
import { handleDuplicateTeam } from "./team-duplicate-handler";
import { handleUpdateTeamJersey } from "./team-jersey-handler";

const router = Router();

// S27.8.33 — `ALLOWED_TEAMS` + `rosterTemplates` + handler
// `handleCreateFromRoster` extraits dans
// `routes/team-create-from-roster-handler.ts` (final extraction
// pour ramener `team.ts` sous DoD secondaire 400). Re-export pour
// preserver l'API publique.
export { handleCreateFromRoster } from './team-create-from-roster-handler';
import { handleCreateFromRoster as handleCreateFromRosterImpl } from './team-create-from-roster-handler';

router.post(
  "/create-from-roster",
  authUser,
  validate(createFromRosterSchema),
  handleCreateFromRosterImpl,
);

// O.8a — Générateur de noms d'équipe par roster.
// Public (pas d'auth) : aide à la création d'équipe, sans contenu sensible.
// (S25.5n — ApiResponse<T>)
// S27.8.22 — Handlers de lecture seule (name-generator / available /
// mine / rosters/:id) extraits dans `routes/team-readonly-handlers.ts`.
// Re-export pour preserver l'API publique consommee par les tests
// d'integration (`team.test.ts`).
export {
  handleGenerateTeamName,
  handleListAvailableTeams,
  handleListMyTeams,
  handleGetRoster,
} from './team-readonly-handlers';
import {
  handleGenerateTeamName as handleGenerateTeamNameImpl,
  handleListAvailableTeams as handleListAvailableTeamsImpl,
  handleListMyTeams as handleListMyTeamsImpl,
  handleGetRoster as handleGetRosterImpl,
} from './team-readonly-handlers';

router.get("/name-generator", handleGenerateTeamNameImpl);
router.get("/available", authUser, handleListAvailableTeamsImpl);
router.get("/mine", authUser, handleListMyTeamsImpl);
router.get("/rosters/:id", authUser, handleGetRosterImpl);
// Catalogue des coups de pouce achetables au build (coupe en mode `build`
// ou règlement de tournoi). Monté AVANT `/:id`, qui l'avalerait.
router.get(
  "/build-inducements",
  authUser,
  validateQuery(buildInducementsQuerySchema),
  handleGetBuildInducements,
);

// Endpoint pour choisir une equipe pour un match (S25.5x — ApiResponse<T>)
// S27.8.26 — Handlers de selection / detail (choose / get-detail)
// extraits dans `routes/team-selection-handlers.ts`. Re-export pour
// preserver l'API publique consommee par `team.test.ts`.
export {
  handleChooseTeam,
  handleGetTeamDetail,
} from './team-selection-handlers';
import {
  handleChooseTeam as handleChooseTeamImpl,
  handleGetTeamDetail as handleGetTeamDetailImpl,
} from './team-selection-handlers';

router.post(
  "/choose",
  authUser,
  validate(chooseTeamSchema),
  handleChooseTeamImpl,
);
router.get("/:id", authUser, handleGetTeamDetailImpl);

// Endpoint pour creer une equipe via le team-builder (S25.5ad — ApiResponse<T>)
// S27.8.27 — handleBuildTeam extrait dans
// `routes/team-build-handler.ts`. Re-export pour preserver l'API
// publique consommee par `team.test.ts`.
export { handleBuildTeam } from './team-build-handler';
import { handleBuildTeam as handleBuildTeamImpl } from './team-build-handler';

router.post("/build", authUser, validate(buildTeamSchema), handleBuildTeamImpl);

// Une équipe supprimée est en lecture seule. Monté APRÈS les POST statiques
// (`/choose`, `/build`…) et AVANT toute écriture `/:id…` ; ce routeur étant
// monté le premier sur `/team`, le garde couvre aussi `routes/team-advancement`.
router.use("/:id", rejectDeletedTeamWrite("id"));

// Endpoint pour mettre a jour les informations d'equipe (S25.5u — ApiResponse<T>)
// S27.8.25 — Handlers de mutation team (info / recalculate / update)
// extraits dans `routes/team-mutation-handlers.ts`. Re-export pour
// preserver l'API publique consommee par `team.test.ts`.
export {
  handlePutTeamInfo,
  handleRecalculateTeam,
  handleUpdateTeam,
  handleDeleteTeam,
} from './team-mutation-handlers';
import {
  handlePutTeamInfo as handlePutTeamInfoImpl,
  handleRecalculateTeam as handleRecalculateTeamImpl,
  handleUpdateTeam as handleUpdateTeamImpl,
  handleDeleteTeam as handleDeleteTeamImpl,
} from './team-mutation-handlers';
export { handleSaveRoster } from './team-roster-save-handler';
import { handleSaveRoster as handleSaveRosterImpl } from './team-roster-save-handler';

router.put(
  "/:id/info",
  authUser,
  validate(updateTeamInfoSchema),
  handlePutTeamInfoImpl,
);
router.post("/:id/recalculate", authUser, handleRecalculateTeamImpl);
router.put("/:id", authUser, validate(updateTeamSchema), handleUpdateTeamImpl);
// Sauvegarde batch du roster (edition libre d'une equipe non engagee).
router.put(
  "/:id/roster",
  authUser,
  validate(saveRosterSchema),
  handleSaveRosterImpl,
);
router.delete("/:id", authUser, handleDeleteTeamImpl);
// La copie est une nouvelle équipe libre, même si la source est engagée.
router.post("/:id/duplicate", authUser, validate(renameTeamSchema), handleDuplicateTeam);

// Renommage seul. Route dediee (et non `PUT /:id`, qui exige le roster
// complet) et volontairement HORS verrou anti-triche : le nom est
// cosmetique, une equipe engagee reste renommable par son coach.
export { handleRenameTeam } from './team-rename-handler';
import { handleRenameTeam as handleRenameTeamImpl } from './team-rename-handler';

router.patch(
  "/:id/name",
  authUser,
  validate(renameTeamSchema),
  handleRenameTeamImpl,
);

// Description (fluff) de l'equipe : meme posture que le renommage
// (cosmetique, hors verrou anti-triche). Sert de texte d'apercu quand
// l'equipe est partagee.
export { handleUpdateTeamDescription } from './team-description-handler';
import { handleUpdateTeamDescription as handleUpdateTeamDescriptionImpl } from './team-description-handler';

router.patch(
  "/:id/description",
  authUser,
  validate(updateTeamDescriptionSchema),
  handleUpdateTeamDescriptionImpl,
);

// #3 — Partage public opt-in du roster (boucle d'acquisition).
router.patch(
  "/:id/share",
  authUser,
  validate(shareTeamSchema),
  handleSetTeamShare,
);

// Logo d'équipe : upload (binaire brut) / retrait. Réservé au propriétaire.
export {
  handleUploadTeamLogo,
  handleDeleteTeamLogo,
} from './team-logo-handlers';
import {
  parseRawLogo,
  handleUploadTeamLogo as handleUploadTeamLogoImpl,
  handleDeleteTeamLogo as handleDeleteTeamLogoImpl,
} from './team-logo-handlers';

router.patch(
  "/:id/jersey",
  authUser,
  requireFeatureFlag(ONLINE_PLAY_FLAG),
  validate(updateTeamJerseySchema),
  handleUpdateTeamJersey,
);
router.post("/:id/logo", authUser, parseRawLogo, handleUploadTeamLogoImpl);
router.delete("/:id/logo", authUser, handleDeleteTeamLogoImpl);

// Image d'un joueur : upload (binaire brut) / retrait. Réservé au coach
// propriétaire de l'équipe (ownership joueur→équipe→coach dans le service).
export {
  handleUploadPlayerImage,
  handleDeletePlayerImage,
} from './player-image-handlers';
import {
  parseRawPlayerImage,
  handleUploadPlayerImage as handleUploadPlayerImageImpl,
  handleDeletePlayerImage as handleDeletePlayerImageImpl,
} from './player-image-handlers';

router.post(
  "/:id/players/:playerId/image",
  authUser,
  parseRawPlayerImage,
  handleUploadPlayerImageImpl,
);
router.delete(
  "/:id/players/:playerId/image",
  authUser,
  handleDeletePlayerImageImpl,
);

// Règle spéciale "Capitaine" : statut + désignation (création de la liste,
// ou successeur si le capitaine est mort/licencié en ligue).
export {
  handleGetCaptainStatus,
  handleDesignateCaptain,
} from './team-captain-handlers';
import {
  handleGetCaptainStatus as handleGetCaptainStatusImpl,
  handleDesignateCaptain as handleDesignateCaptainImpl,
} from './team-captain-handlers';

router.get("/:id/captain", authUser, handleGetCaptainStatusImpl);
router.post(
  "/:id/captain",
  authUser,
  validate(designateCaptainSchema),
  handleDesignateCaptainImpl,
);

// S27.8.24 — Handlers Player CRUD (add / delete / update-skills /
// list-available-positions) extraits dans
// `routes/team-player-handlers.ts`. Re-export pour preserver l'API
// publique consommee par les tests d'integration (`team.test.ts`).
export {
  handleAddTeamPlayer,
  handleDeleteTeamPlayer,
  handleUpdatePlayerSkills,
  handleUpdatePlayerIdentity,
  handleListAvailablePositions,
} from './team-player-handlers';
import {
  handleAddTeamPlayer as handleAddTeamPlayerImpl,
  handleDeleteTeamPlayer as handleDeleteTeamPlayerImpl,
  handleUpdatePlayerSkills as handleUpdatePlayerSkillsImpl,
  handleUpdatePlayerIdentity as handleUpdatePlayerIdentityImpl,
  handleListAvailablePositions as handleListAvailablePositionsImpl,
} from './team-player-handlers';

router.post(
  "/:id/players",
  authUser,
  validate(addPlayerSchema),
  handleAddTeamPlayerImpl,
);
router.delete(
  "/:id/players/:playerId",
  authUser,
  handleDeleteTeamPlayerImpl,
);
router.put(
  "/:id/players/:playerId/skills",
  authUser,
  validate(updatePlayerSkillsSchema),
  handleUpdatePlayerSkillsImpl,
);
// E12 — identite (nom + numero) editable par le coach, meme equipe engagee.
router.patch(
  "/:id/players/:playerId/identity",
  authUser,
  validate(updatePlayerIdentitySchema),
  handleUpdatePlayerIdentityImpl,
);
router.get(
  "/:id/available-positions",
  authUser,
  handleListAvailablePositionsImpl,
);

// =============================================================================
// EDITION AVANCEE — pool de PSP de construction + annulation d'amelioration
// =============================================================================

export {
  handleGetTeamPspPool,
  handleUpdateTeamPspPool,
  handleUpdateTeamInitialBudget,
  handleRemovePlayerAdvancement,
} from './team-advancement-handlers';
import {
  handleGetTeamPspPool as handleGetTeamPspPoolImpl,
  handleUpdateTeamPspPool as handleUpdateTeamPspPoolImpl,
  handleUpdateTeamInitialBudget as handleUpdateTeamInitialBudgetImpl,
  handleRemovePlayerAdvancement as handleRemovePlayerAdvancementImpl,
} from './team-advancement-handlers';

router.get("/:id/psp-pool", authUser, handleGetTeamPspPoolImpl);
router.put(
  "/:id/psp-pool",
  authUser,
  validate(updateStartingPspPoolSchema),
  handleUpdateTeamPspPoolImpl,
);
router.put(
  "/:id/initial-budget",
  authUser,
  validate(updateInitialBudgetSchema),
  handleUpdateTeamInitialBudgetImpl,
);
router.delete(
  "/:id/players/:playerId/advancements/:index",
  authUser,
  handleRemovePlayerAdvancementImpl,
);

// =============================================================================
// STAR PLAYERS ENDPOINTS
// =============================================================================

// S27.8.23 — Handlers Star Players (list / list available / hire /
// delete) extraits dans `routes/team-star-player-handlers.ts`.
// Re-export pour preserver l'API publique consommee par les tests
// d'integration (`team.test.ts`).
export {
  handleListTeamStarPlayers,
  handleListAvailableStarPlayers,
  handleHireStarPlayer,
  handleDeleteTeamStarPlayer,
} from './team-star-player-handlers';
import {
  handleListTeamStarPlayers as handleListTeamStarPlayersImpl,
  handleListAvailableStarPlayers as handleListAvailableStarPlayersImpl,
  handleHireStarPlayer as handleHireStarPlayerImpl,
  handleDeleteTeamStarPlayer as handleDeleteTeamStarPlayerImpl,
} from './team-star-player-handlers';

router.get("/:id/star-players", authUser, handleListTeamStarPlayersImpl);
router.get(
  "/:id/available-star-players",
  authUser,
  handleListAvailableStarPlayersImpl,
);
router.post(
  "/:id/star-players",
  authUser,
  validate(addStarPlayerToTeamSchema),
  handleHireStarPlayerImpl,
);
router.delete(
  "/:id/star-players/:starPlayerId",
  authUser,
  handleDeleteTeamStarPlayerImpl,
);

// Endpoint pour acheter avec la trésorerie (entre les matchs)
// Endpoint pour acheter avec la tresorerie (S25.5w — ApiResponse<T>)
// S27.8.28 — handlePurchase extrait dans
// `routes/team-purchase-handler.ts`. Re-export pour preserver l'API
// publique consommee par `team.test.ts`.
export { handlePurchase } from './team-purchase-handler';
import { handlePurchase as handlePurchaseImpl } from './team-purchase-handler';

router.post(
  "/:id/purchase",
  authUser,
  validate(purchaseSchema),
  handlePurchaseImpl,
);

// =============================================================================
// JOURNAL D'ÉQUIPE — qui a changé quoi, et quel a été le résultat
// =============================================================================

export { handleGetTeamJournal } from './team-audit-handlers';
import { handleGetTeamJournal as handleGetTeamJournalImpl } from './team-audit-handlers';

router.get("/:id/journal", authUser, handleGetTeamJournalImpl);

export default router;
