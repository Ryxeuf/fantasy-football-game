/**
 * Export des rosters et positions
 */

// Import explicite pour garantir la présence de TEAM_ROSTERS au runtime
import { TEAM_ROSTERS } from './positions';

export * from './positions';
export {
  TEAM_ROSTERS_BY_RULESET,
  RULESETS,
  DEFAULT_RULESET,
  getPositionBySlug,
  getTeamPositions,
  getDisplayName,
  getSlugFromDisplayName,
  LEGACY_POSITION_MAPPING,
  type Ruleset,
} from './positions';

// Noms anglais des positions (surfaces bilingues : pages position, hreflang)
export { POSITION_NAMES_EN, getPositionNameEn } from './position-names-en';

// Mots-clés des positions (season_3) + traduction EN
export { KEYWORDS_SEASON3 } from './keywords-season3';
// Mots-clés des Star Players (lignée + type), même vocabulaire que les positions
export {
  STAR_PLAYER_KEYWORDS,
  STAR_PLAYER_LINEAGE_KEYWORDS,
  STAR_PLAYER_ROLE_KEYWORDS,
  getStarPlayerKeywords,
} from './star-player-keywords';
export {
  translateKeywordsCsv,
  translateKeywordToken,
} from './keyword-translations';

// Export des Star Players
export * from './star-players';
export { 
  STAR_PLAYERS, 
  getStarPlayerBySlug, 
  getAvailableStarPlayers, 
  TEAM_REGIONAL_RULES,
  TEAM_REGIONAL_RULES_BY_RULESET,
  getRegionalRulesForTeam,
  getStarPlayerPair,
  getStarPlayerPairs,
  STAR_PLAYER_PAIR_PARTNERS,
  type StarPlayerDefinition,
  type StarPlayerPair,
  type RegionalRule
} from './star-players';

// Export des couleurs d'equipes (H.6 — sprite sheets par equipe, etape 1)
export {
  DEFAULT_TEAM_COLORS,
  ROSTER_COLORS,
  getTeamColors,
  parseTeamJerseyColors,
  snapshotTeamJerseyColors,
  type TeamColors,
} from './team-colors';

// Export des noms d'affichage FR des rosters (module léger pour le client)
export { ROSTER_NAMES, getRosterName } from './roster-names';

// Export des accès aux compétences par position S3 (staging des évolutions
// sur la feuille de match : filtres primaire/secondaire côté client)
export {
  SKILL_ACCESS_SEASON3,
  type PositionSkillAccessS3,
} from './skill-access-season3';

// Export des logos d'equipes (O.8b — cosmetiques visuels)
export {
  DEFAULT_TEAM_LOGO,
  ROSTER_LOGOS,
  TEAM_LOGO_SHAPES,
  getTeamLogo,
  renderTeamLogoSvg,
  type TeamLogo,
  type TeamLogoShape,
  type RenderTeamLogoOptions,
} from './team-logos';

// Export du registry de sprite manifests (H.6 — sub-task 4/5)
export {
  TEAM_SPRITE_MANIFESTS,
  TABLETOP_MINIATURE_ROSTERS,
  getTabletopMiniatureRoles,
  isTabletopMiniatureRoster,
  resolveTabletopMiniatureFrame,
  type TabletopMiniatureRole,
  getTeamSpriteManifest,
  hasTeamSprite,
  isTeamSpriteManifest,
  type SpriteFrame,
  type TeamSpriteManifest,
} from './team-sprites';

// Export des equipes prioritaires (P2.7)
export {
  PRIORITY_TEAM_ROSTERS,
  getStarPlayersHirableByPriorityTeams,
  type PriorityTeamRoster,
} from './priority-teams';

// Export des utilitaires Star Players
export * from './star-players-utils';
export {
  parseStarPlayerSkills,
  getStarPlayerSkillDefinitions,
  getStarPlayerSkillDisplayNames,
  getStarPlayerSkillSlugs,
  formatStarPlayerSkills
} from './star-players-utils';

// Règles spéciales d'équipe (S3 — extraction OCR officielle)
export {
  TEAM_SPECIAL_RULES,
  TEAM_SPECIAL_RULES_BY_SLUG,
  getTeamSpecialRuleBySlug,
  getSpecialRulesForTeam,
  type TeamSpecialRuleDefinition,
  type TeamSpecialRuleSlug,
} from "./team-special-rules";

// Règles spéciales EFFECTIVES d'une équipe (roster + Ligue régionale choisie)
export {
  FAVOURED_OF_RULE_SLUG,
  favouredOfLabel,
  isFavouredOfSlug,
  resolveTeamSpecialRules,
  type ResolvedTeamSpecialRule,
  type ResolveTeamSpecialRulesInput,
} from "./team-special-rules-resolution";

// Choix de la Ligue régionale à la création d'une équipe
export {
  getDefaultRegionalLeague,
  getRegionalLeagueOptions,
  isRegionalLeagueAllowed,
  isRegionalLeagueChoiceRequired,
  isRegionalLeagueSlug,
  resolveTeamRegionalRules,
  type RegionalLeagueOption,
} from "./regional-league-choice";

// Ligues régionales (S3 — extraction OCR officielle)
export {
  REGIONAL_LEAGUES,
  REGIONAL_LEAGUES_BY_SLUG,
  getRegionalLeagueBySlug,
  type RegionalLeagueDefinition,
} from "./regional-leagues";

// Index inverse Ligue régionale → rosters (pages publiques `/ligues`)
export {
  getRostersForRegionalLeague,
  getRegionalLeaguesWithRosters,
  type RegionalLeagueWithRosters,
} from "./regional-league-rosters";

// Index inverse Star Player → rosters (« Joue pour » sur la fiche publique)
export {
  HIRABLE_BY_ALL,
  getRostersForHirableBy,
  getRostersForStarPlayer,
  getRostersForStarPlayerSlug,
  getRosterSlugsForRuleset,
  isStarPlayerHirableByRoster,
} from "./star-player-rosters";

// Formats de jeu : Blood Bowl à 11 vs Blood Bowl à Sept (axe orthogonal au ruleset)
export {
  FORMATS,
  DEFAULT_FORMAT,
  FORMAT_CONSTRAINTS,
  isGameFormat,
  getFormatConstraints,
  defaultBuildBudgetK,
  isLineman,
  isBigGuy,
  countNonLinemen,
  getSelectablePositions,
  validateFormatSelection,
  type GameFormat,
  type FormatConstraints,
  type FormatTeamSelection,
  type FormatValidationResult,
  type StaffLimits,
} from "./formats";

// Règlements de tournoi (NAF World Cup…) : axe orthogonal au ruleset et au format
export {
  allowsRegionalLeagueChoice,
  NAF_WORLD_CUP_2027,
  NAF_WORLD_CUP_2027_V3,
  NAF_WORLD_CUP_2027_V3_2,
  TOURNAMENT_RULESETS,
  TOURNAMENT_RULESET_SLUGS,
  isTournamentRulesetSlug,
  getTournamentRuleset,
  getTournamentRosterRules,
  maxTwoSkillPlayers,
  maxTwoSkillPlayersWithStars,
  tournamentStackingError,
  resolveTournamentEliteSkills,
  tournamentStarPlayerSppTax,
  tournamentSkillCost,
  validateTournamentSkillPlan,
  type TournamentSkillStacking,
  type TournamentRosterRules,
  type TournamentSkillCosts,
  type TournamentStarTaxBracket,
  type TournamentInducementRule,
  type TournamentScoring,
  type TournamentRulesetDefinition,
  type TournamentSkillPick,
  type TournamentSkillPlanResult,
} from "./tournament-rulesets";

// Accès à l'apothicaire par roster (interdit pour les morts-vivants)
export {
  APOTHECARY_FORBIDDEN_ROSTERS,
  canRosterHaveApothecary,
} from "./apothecary-access";

// Config staff par roster ET par format (source DB ; défaut dérivé des constantes)
export { defaultStaffConfig, type RosterStaffConfig } from "./staff-config";

// Fans Dévoués : le premier fan offert est une règle de ligue
export {
  dedicatedFansPurchaseCost,
  includedFreeDedicatedFans,
  minDedicatedFans,
  paidDedicatedFans,
  parseLeagueFreeFanGrant,
  planLeagueFreeFanGrant,
  planLeagueFreeFanRevoke,
  type LeagueFreeFanGrantInput,
  type LeagueFreeFanGrantKind,
  type LeagueFreeFanGrantPlan,
  type LeagueFreeFanMarker,
  type LeagueFreeFanRevokeInput,
  type LeagueFreeFanRevokePlan,
} from "./dedicated-fans";

// Composition de départ de l'assistant de première équipe (serveur + web).
export {
  buildDefaultLineup,
  defaultLineupCostK,
  type BuildDefaultLineupOptions,
  type DefaultLineupPosition,
  type LineupEntry,
} from "./default-lineup";

// Staff acheté à la construction : plafonds + tarif (builder ET assistant).
export {
  EMPTY_BUILD_STAFF,
  buildStaffCostPo,
  normalizeBuildStaff,
  validateBuildStaff,
  type BuildStaffCosts,
  type BuildStaffSelection,
} from "./build-staff";

// A36 — Plafond combiné de Gros Bras (Big Guy) par équipe
export { bigGuyLimitForRoster } from "./big-guy-limits";

// Types pour compatibilité
export type AllowedRoster = keyof typeof TEAM_ROSTERS;
export const ALLOWED_TEAMS: AllowedRoster[] = Object.keys(TEAM_ROSTERS) as AllowedRoster[];
