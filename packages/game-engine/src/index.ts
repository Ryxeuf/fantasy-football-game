/**
 * @bb/game-engine – moteur de jeu Blood Bowl refactorisé
 * Plateau par défaut: 26 x 15 (Blood Bowl-like)
 * Moves supportés (MVP): MOVE (1 pas ortho), END_TURN
 */

// packages/game-engine/src/index.ts
export * from './core/game-state';
export * from './core/types';
export * from './mechanics/ball';
export * from './mechanics/dugout';
export * from './utils/logging';

// Spécifiquement pour assurer les nouvelles
export { enterSetupPhase, placePlayerInSetup } from './core/game-state';
export type { ExtendedGameState, PreMatchState } from './core/game-state';

// Autres exports si besoin (mechanics, etc.)
export { getLegalMoves, applyMove } from './actions/actions';
export {
  startDodgeResolution,
  resumeDodgeResolution,
  type DodgeResolutionResult,
  type DodgeResolutionStart,
  type DodgeResolutionToken,
} from './resolution/dodge-resolution';
export {
  startBlockResolution,
  startBlockPushResolution,
  startBlockReactionResolution,
  startBlockInjuryResolution,
  resumeBlockResolution,
  resumeLegacyBlockChoice,
  type BlockResolutionResult,
  type BlockResolutionStart,
  type BlockResolutionToken,
} from './resolution/block-resolution';
export { makeRNG } from './utils/rng';
export type { GameState, Position, Move } from './core/types';

// Export des fonctions utilitaires
export * from './utils/rng';
export * from './utils/dice';
export * from './utils/dice-notifications';
export * from './utils/team-value-calculator';
export * from './mechanics/movement';
export * from './mechanics/leap';
export * from './actions/actions';
// Table des faces du de de blocage (source unique)
export {
  BLOCK_DIE_FACES,
  BLOCK_DIE_FACE_INFO,
  blockResultNameFr,
  blockResultNameEn,
  blockResultDescriptionFr,
  type BlockDieFaceInfo,
} from './mechanics/block-dice-faces';

// Export des fonctions de blocage (sans conflit)
export {
  canBlock,
  canBlitz,
  calculateOffensiveAssists,
  calculateDefensiveAssists,
  calculateBlockDiceCount,
  getBlockDiceChooser,
  getPushDirection,
  getPushDirections,
  standardPushDirections,
  pushSkillOptions,
  handlePushWithChoice,
  resolveBlockResult,
  applyChainPush,
} from './mechanics/blocking';

// Export des fonctions de gestion d'état (sans conflit)
export {
  setup,
  setupPreMatch,
  setupPreMatchWithTeams,
  advanceHalfIfNeeded,
  getRulesConfigForState,
  getTurnsPerHalf,
  isSimplifiedMode,
  isMatchEnded,
  canPlayerAct,
  canPlayerMove,
  canPlayerContinueMoving,
  getPlayerAction,
  setPlayerAction,
  clearPlayerActions,
  getTeamBlitzCount,
  canTeamBlitz,
  incrementTeamBlitzCount,
  clearTeamBlitzCounts,
  shouldEndPlayerTurn,
  endPlayerTurn,
  checkPlayerTurnEnd,
  shouldAutoEndTurn,
  handlePlayerSwitch,
  handlePostTouchdown,
} from './core/game-state';

// Export des fonctions de pré-match
export {
  startPreMatchSequence,
  calculateFanFactor,
  determineWeather,
  addJourneymen,
  processInducements,
  processPrayersToNuffle,
  determineKickingTeam,
} from './core/pre-match-sequence';
export type { JourneymanStats } from './core/pre-match-sequence';

// Export du système d'inducements
export {
  INDUCEMENT_CATALOGUE,
  getCompiledInducementCatalogue,
  canPurchaseInducement,
  isWiredInducementSlug,
  getInducementDefinition,
  getInducementMaxQuantity,
  calculatePettyCash,
  getInducementCost,
  qualifiesForInducementDiscount,
  validateInducementSelection,
  applyInducementEffects,
  processInducementsWithSelection,
} from './core/inducements';
export type {
  InducementSlug,
  InducementDefinition,
  InducementCatalogue,
  InducementContext,
  PurchasedInducement,
  InducementSelection,
  InducementValidationResult,
  PettyCashInput,
  PettyCashResult,
} from './core/inducements';

// FR16 — table des Erreurs Coûteuses (séquence d'après-match de ligue)
export {
  EXPENSIVE_MISTAKES_THRESHOLD,
  EXPENSIVE_MISTAKE_LABELS_FR,
  expensiveMistakeBand,
  expensiveMistakeOutcome,
  possibleExpensiveMistakeOutcomes,
  expensiveMistakeLoss,
} from './core/expensive-mistakes';
export type { ExpensiveMistakeOutcome } from './core/expensive-mistakes';

// Export du handler d'inducements
export {
  handleInducementSubmission,
} from './core/inducement-handler';
export type {
  InducementSubmissionParams,
  InducementSubmissionResult,
} from './core/inducement-handler';

// Export des types de météo
export {
  WEATHER_TYPES,
  getWeatherType,
  getWeatherCondition,
  type WeatherType,
  type WeatherTypeDefinition,
  type WeatherCondition,
} from './core/weather-types';

// Export des fonctions de dugout
export { movePlayerToDugoutZone } from './mechanics/dugout';

// Export des prières à Nuffle
export { PRAYERS_TABLE, applyPrayerEffect } from './mechanics/prayers-to-nuffle';
export type { PrayerDefinition, PrayerEffect, PrayerEffectResult } from './mechanics/prayers-to-nuffle';

// Export des fonctions de blessure
export { performInjuryRoll, rollLastingInjuryType } from './mechanics/injury';

// Export des fonctions d'apothecaire
export { applyApothecaryChoice, isApothecaryAvailable } from './mechanics/apothecary';

// Export des fonctions de passe et remise
export {
  executePass,
  passPreview,
  executeHandoff,
  getPassRange,
  getDistance,
  findInterceptors,
  canAttemptPassForRange,
  getPassRangeModifier,
  calculatePassModifiers,
  calculateCatchModifiers,
} from './mechanics/passing';

// Export du Lancer de Coéquipier (Throw Team-Mate)
export { canThrowTeamMate, getThrowRange, throwPreview, executeThrowTeamMate } from './mechanics/throw-team-mate';

// Export de Frenzy (Frénésie)
export { hasFrenzy } from './mechanics/frenzy';

// Export de Multiple Block (Blocage Multiple — BB2020 / BB3)
export {
  hasMultipleBlock,
  canPerformMultipleBlock,
  findMultipleBlockTargets,
  hasUsedMultipleBlockThisTurn,
  markMultipleBlockUsed,
  isMultipleBlockActiveFor,
  MULTIPLE_BLOCK_ST_PENALTY,
} from './mechanics/multiple-block';

// Export du Regard Hypnotique (Hypnotic Gaze)
export { canHypnoticGaze, calculateGazeModifiers, executeHypnoticGaze } from './mechanics/hypnotic-gaze';

// Export du Vomissement Projectile (Projectile Vomit)
export { canProjectileVomit, executeProjectileVomit } from './mechanics/projectile-vomit';

// Export du Poignard (Stab)
export { canStab, executeStab } from './mechanics/stab';

// Export de la Tronçonneuse (Chainsaw)
export { canChainsaw, executeChainsaw } from './mechanics/chainsaw';

// Export du Délestage (Dump-off)
export { canDumpOff, getDumpOffReceivers, executeDumpOff } from './mechanics/dump-off';

// Export de Sur le Ballon (On the Ball)
export {
  canTriggerOnTheBall,
  getOnTheBallReactivePlayers,
  getOnTheBallReachableSquares,
  executeOnTheBallMove,
  hasUsedOnTheBallThisTurn,
  markOnTheBallUsed,
  resetOnTheBallUsage,
} from './mechanics/on-the-ball';

// Export des fonctions de faute
export { foulPreview, canFoul, executeFoul, calculateFoulAssists } from './mechanics/foul';

// Export du système d'armes secrètes
export { expelSecretWeapons, getSecretWeaponPlayers } from './mechanics/secret-weapons';

// Règle spéciale d'équipe "Capitaine" (Saison 3)
export {
  isPlayerOnPitch,
  findCaptainOnPitch,
  findPlaceableCaptain,
} from './mechanics/captain';

// Export du système d'animosité
export { extractLineage, hasAnimosityAgainst, checkAnimosity } from './mechanics/animosity';

// Export des traits négatifs (Bone Head, Really Stupid, Wild Animal, etc.)
export { checkBoneHead, checkReallyStupid, checkWildAnimal, checkAnimalSavagery, checkTakeRoot, checkBloodlust, checkAlwaysHungry, canInstablePerformAction, logInstablePrevention } from './mechanics/negative-traits';
export type { ActivationCheckResult, AlwaysHungryResult } from './mechanics/negative-traits';

// Export du skill Dauntless (applique au blocage)
export { checkDauntless } from './mechanics/dauntless';
export type { DauntlessCheckResult } from './mechanics/dauntless';
export {
  checkBreakTackle,
  hasBreakTackle,
  getBreakTackleModifier,
} from './mechanics/break-tackle';
export type { BreakTackleResult } from './mechanics/break-tackle';

// Export du skill Juggernaut (applique au blocage pendant un blitz)
export {
  hasJuggernaut,
  isJuggernautActiveForBlock,
  shouldConvertBothDownToPushBack,
} from './mechanics/juggernaut';

// Export du skill Stand Firm (applique au blocage pour refuser d'etre pousse)
export {
  hasStandFirm,
  isStandFirmActiveForBlock,
  isStandFirmActiveForChainPush,
} from './mechanics/stand-firm';

// Export du skill Fend (empeche le follow-up de l'attaquant apres une poussee)
export {
  hasFend,
  isFendActiveForFollowUp,
} from './mechanics/fend';

// Export du skill Disturbing Presence (-1 aux passes/catches/intercept des adversaires a <= 3 cases)
export {
  hasDisturbingPresence,
  getDisturbingPresenceModifier,
  DISTURBING_PRESENCE_RANGE,
} from './mechanics/disturbing-presence';

// Export du skill Running Pass (Imperial Thrower, etc.)
export {
  hasRunningPass,
  hasRunningPassHandoffVariant,
  canApplyRunningPass,
  canApplyRunningPassToHandoff,
  hasUsedRunningPassThisTurn,
  markRunningPassUsed,
} from './mechanics/running-pass';

// Export du skill Shadowing (Lizardmen Chameleon Skink, etc.)
export {
  hasShadowing,
  findShadowingCandidates,
  isShadowingPossible,
  rollShadowing,
  tryApplyShadowing,
  resolveShadowingAfterDodge,
  SHADOWING_TARGET,
} from './mechanics/shadowing';
export type {
  ShadowingResult,
  ShadowingAttempt,
} from './mechanics/shadowing';

// Export des effets météo
export {
  getWeatherModifiers,
  applyWeatherDriveEffects,
  isPassRangeAllowed,
  type WeatherModifiers,
} from './mechanics/weather-effects';

// Export des événements de kickoff
export {
  KICKOFF_EVENTS,
  INTERACTIVE_KICKOFF_EVENT_IDS,
  LEGACY_KICKOFF_EVENT_IDS,
  rollKickoffEvent,
  applyKickoffEvent,
  restoreDriveStatModifiers,
  type KickoffEvent,
  type KickoffEventId,
} from './mechanics/kickoff-events';

// Export de la résolution des événements de kickoff UI
export {
  resolveKickoffSolidDefence,
  resolveKickoffHighKick,
  resolveKickoffQuickSnap,
  resolveKickoffBlitz,
} from './mechanics/kickoff-resolution';

// Export du calcul de zones de tacle (heatmap)
export {
  calculateTackleZoneHeatmap,
  isPlayerOpen,
  getTeamTackleZones,
  countTackleZonesAt,
  type TackleZoneCell,
  type TackleZoneHeatmap,
} from './mechanics/tackle-zones';

// Export des indicateurs tactiques (portée mouvement + bandes de passe)
export {
  getReachableCells,
  getPassRangeBands,
  type ReachableCell,
  type PassRangeBand,
} from './mechanics/tactical-indicators';

// Export du simulateur de probabilités
export {
  calculateMoveProbability,
  calculateBlockProbability,
  calculatePassProbability,
  calculateFoulProbability,
  calculateAllProbabilities,
  type ActionProbability,
  type ProbabilityBreakdown,
} from './utils/probability-calculator';

// Export de la configuration des règles
export {
  FULL_RULES,
  SIMPLIFIED_RULES,
  getRulesConfig,
  createCustomRules,
  type RulesMode,
  type RulesConfig,
} from './core/rules-config';

// Export du système de validation (arbitre IA)
export {
  validateMove,
  validateGameState,
  type ValidationResult,
  type ValidationError,
  type ValidationWarning,
} from './utils/referee';

// Export du registre de compétences modulaire
export {
  registerSkill,
  getSkillEffect,
  getAllRegisteredSkills,
  getSkillsForTrigger,
  collectModifiers,
  type SkillEffect,
  type SkillTrigger,
  type SkillContext,
  type SkillModifier,
} from './skills/skill-registry';

// Export du bridge skill-registry → moteur
export {
  getDodgeSkillModifiers,
  getPickupSkillModifiers,
  getArmorSkillContext,
  getInjurySkillModifiers,
  getFoulArmorSkillModifiers,
  canSkillReroll,
  checkGuard,
  checkBlockNegatesBothDown,
  checkDodgeNegatesStumble,
  checkWrestleOnBothDown,
  getMightyBlowBonusFromRegistry,
} from './skills/skill-bridge';

// Export des rosters et positions
export * from './rosters';

// Export du module communautaire (O.9 : match of the week, Discord helpers)
export * from './community';

// Export du module analytics (O.10 : dashboard personnel + global)
export * from './analytics';

// Export des compétences (skills)
export * from './skills';
export * from './skills/skill-effects';
// Haine (X) — acquisition du trait sur blessure (pur : mots-cles + jet).
export {
  HATE_ROLL_TARGET,
  HATE_EXCLUDED_KEYWORDS,
  hateRollSucceeds,
  normalizeKeyword,
  parseKeywordsCsv,
  eligibleHateKeywords,
  pickHateKeyword,
  resolveHateKeyword,
  hateSlugForKeyword,
  isHateSkillSlug,
  buildHateSkillDefinition,
  hateKeywordFromSlug,
  hateSkillLabelFr,
} from './skills/hate-trait';
export * from './skills/random-skill-table-2025';
export * from './skills/skill-prerequisites';

// Enregistrement des règles spéciales des Star Players
export {
  isStarPlayerRuleUsed,
  markStarPlayerRuleUsed,
  STAR_PLAYER_RULE_SLUGS,
  STAR_PLAYER_RULE_CATEGORY,
  isStarPlayerRule,
  isStarPlayerRuleSkill,
  getPlayerStarRules,
} from './skills/star-player-rules';

// Export des utilitaires d'avancements
export {
  getNextAdvancementPspCost,
  calculateAdvancementsSurcharge,
  calculatePlayerCurrentValue,
  surchargeForAdvancement,
  SURCHARGE_PER_ADVANCEMENT,
  CHARACTERISTIC_VALUE_INCREASE,
  ELITE_SKILL_SURCHARGE,
  DEFAULT_ADVANCEMENT_SCHEDULE,
  isRandomAdvancement,
  getCategoryAccessType,
  applyCharacteristicImprovement,
  applyCharacteristicReduction,
  isAtCharacteristicReductionFloor,
  characteristicOptionsForRoll,
  canImproveCharacteristic,
  isAtCharacteristicLimit,
  CHARACTERISTIC_IMPROVE_LIMIT,
  CHARACTERISTIC_REDUCE_LIMIT,
  MAX_CHARACTERISTIC_IMPROVEMENTS,
  type AdvancementType,
  type CharacteristicKind,
  type PlayerAdvancement,
  type PlayerStats,
  type AdvancementSurchargeInput,
  type AdvancementSchedule
} from './utils/advancements';

// Comptabilité du pool de PSP de construction (édition avancée / coupes)
export {
  advancementPspCost,
  standardPspCost,
  poolSpentForPlayer,
  poolSpentForTeam,
  poolRemaining,
  parseAdvancements,
  type AdvancementFunding,
  type FallbackPspCost,
  type PoolFundedAdvancement,
} from './utils/build-psp-pool';

// Accès de catégories par position
export { getPositionCategoryAccess, type CategoryAccess, type SkillCategory } from './utils/skill-access';

// Export du module de replay
export {
  buildReplayFrames,
  type ReplayFrame,
  type ReplayTurnPayload,
} from './core/replay';

// Export du module IA adversaire (N.3) + profils de difficulte (N.4)
export {
  evaluatePosition,
  scoreMove,
  scoreMove2Ply,
  pickBestMove,
  pickBestMove2Ply,
  EVAL_WEIGHTS,
  resolveWeights,
  AI_DIFFICULTY_LEVELS,
  AI_DIFFICULTY_PROFILES,
  DEFAULT_AI_DIFFICULTY,
  getAIDifficultyProfile,
  listAIDifficulties,
  pickAIMove,
  scoreMoveForDifficulty,
  AI_OPPONENT_ALLOWED_ROSTERS,
  isAIOpponentRosterAllowed,
  listAIOpponentAllowedRosters,
  pickAIOpponentRoster,
  autoSetupAITeam,
  buildAISetupPositions,
  pickAIKickoffBallPosition,
} from './ai';
export type {
  EvalWeights,
  EvaluationBreakdown,
  PositionEvaluation,
  AIDifficulty,
  AIDifficultyProfile,
  PickAIMoveOptions,
  AIOpponentRoster,
  PickAIOpponentRosterOptions,
} from './ai';

// Export du module tutoriel (N.1)
export {
  listTutorialScripts,
  findTutorialScript,
  createTutorialProgress,
  advanceTutorialProgress,
  goBackTutorialProgress,
  restartTutorialProgress,
  isTutorialComplete,
  getCurrentStep,
  getProgressRatio,
  getTutorialBadge,
  getRecommendedTeamsForBeginners,
  getMaxTutorialXP,
  getTotalTutorialXP,
  MON_PREMIER_MATCH,
  type TutorialScript,
  type TutorialStep,
  type TutorialStepActionKind,
  type TutorialStepHighlight,
  type TutorialProgress,
  type TutorialDifficulty,
  type TutorialBadge,
  type RecommendedTeam,
} from './tutorial';

export { canSecureBall } from './actions/secure-ball';

export { movementRoutes } from './mechanics/movement-planner';
export { squareKey, type Route as MovementRoute } from './mechanics/route-search';


export { PRO_ACTION_VERSION, isProActionMove, startProActionResolution, resumeProActionResolution,
  type ProActionMove, type ProActionStart } from './resolution/pro-action-resolution';

export { movementRerollOffer } from './actions/skill-choice';
export { getLonerThreshold } from './actions/reroll-choose-handler';
