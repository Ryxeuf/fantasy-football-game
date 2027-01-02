import { lockActiveMatch } from "./match-command";
import { engineSides, ProjectionError, projectEngineResult } from "./engine-sheet";
import {advanceClock, ClockConflict, type ClockCommand} from "./sheet-clock";
import type {SheetClock,SheetClockView} from "@bb/shared-types";
/**
 * Lot G — Service de feuille de match v2.
 *
 * Gere le cycle de vie collaboratif d'une feuille de match :
 *   draft -> submitted_home/away -> both_submitted -> validated
 *   (-> invalidated dans la fenetre de correction).
 *
 * Responsabilites G.1 (ce fichier) :
 *   - createMatchSheet (lazy, a l'ouverture de la feuille) ;
 *   - addEvent / removeEvent (journal) ;
 *   - updatePreMatch (meteo, popularite, inducements, prieres) ;
 *   - submitByCoach / unsubmitByCoach (saisie joueur) ;
 *   - validateByCommissioner (fige le score derive ; l'application des
 *     effets sur le classement est branchee en G.2).
 *
 * L'autorisation fine (coach home/away vs commissaire) est resolue ici
 * en lisant le pairing : owner des teams home/away + creator de la ligue.
 * Le summarizer pur (`league-match-summary`) derive score + blesses.
 */

import { LIVE_FLAG, isEnabled as liveFlagEnabled } from "./featureFlags";
import { prisma } from "../prisma";
import { afterPrismaCommit, inPrismaTransaction } from "../lib/prisma-transaction-context";
import { isDeepStrictEqual } from "node:util";
import { withCompetitionResultLock } from "./competition-result-lock";
import { hasRole, normalizeRoles } from "../utils/roles";
import {
  CASUALTY_RULE_VERSION,
  summarizeMatchSheet,
  isMatchEventKind,
  computeMatchWinnings,
  computeStalledTeams,
  type MatchEventInput,
  type MatchEventTeam,
  type MatchSummary,
  type MatchSummaryOptions,
  type InjurySeverity,
} from "./league-match-summary";
import {
  recordOfflineLeagueResult,
  OFFLINE_MATCH_MODE,
  type OfflinePlayerStatInput,
  type OfflineInjuryInput,
  type OfflineInjuryType,
} from "./league-offline-result";
import {
  parsePurchases,
  type OfflinePurchaseInput,
} from "./league-offline-purchases";
import { calculatePlayerSPP, loadLeagueSPPContext } from "./spp-tracking";
import {
  reverseOfflineLeagueResult,
  type ReverseOfflineSkipReason,
} from "./league-offline-edit";
import {
  buildHateCandidates,
  hateInjuryTriggersRoll,
  buildSheetKeywordMap,
  parseHateRolls,
  type HateInjuryInput,
  type HateRoll,
} from "./league-hate-trait";
import {
  buildJourneymanHire,
  deriveJourneymen,
  deriveMatchJourneymen,
  isJourneymanId,
  journeymanRandomPrimarySeed,
  journeymanSide,
  journeymanSkillAccess,
  journeymenChoiceInput,
  linemanPositionsForRoster,
  type JourneymanSourcePosition,
  parseJourneymenChoice,
  parseJourneymenChoices,
  rebakeFrozenJourneymen,
  splitSkillCsv,
  sumJourneymenValue,
  toFrozenJourneymanEntry,
  withFrozenLegacyOptions,
  type JourneymanPositionOption,
  type SheetJourneyman,
} from "./league-sheet-journeymen";
import { resolveRandomPrimaryDraw } from "./random-primary-pool";
import { parseAccessCsv } from "./skill-access";
import {
  applyPrayerSppBonuses,
  computePrayerSppBonuses,
} from "./league-sheet-prayer-spp";
import {
  buildPurchaseOptions,
  countByPosition,
  EMPTY_PURCHASE_OPTIONS,
  type PurchaseOptions,
} from "./league-sheet-purchase-options";
import {
  deriveSideStarPlayers,
  parseStarPlayerInducements,
  registeredStarPlayerSlugs,
  sheetCompetitionKind,
  isSyntheticSheetPlayerId,
  syntheticSheetPlayerSide,
  type SheetStarPlayer,
} from "./league-sheet-star-players";
import {
  buildRaisedDeadHire,
  canHireRaisedDead,
  deriveRaisedDead,
  eligibleRaiseVictims,
  isRaisedDeadId,
  parseRaisedDeadChoice,
  raiseSourcesFor,
  raisedDeadPositionOptions,
  raisedDeadSide,
  type RaisedDeadChoice,
  type RaiseSource,
  type RaiseVictimCandidate,
  type RaiseVictimSource,
  type SheetRaisedDead,
} from "./league-sheet-raised-dead";
import { recordForfeit } from "./league-forfeit";
import { sendLeagueMatchValidationPush } from "./push-notifications";
import {
  captureRosterSnapshot,
  parseRosterSnapshot,
  type RosterSnapshot,
} from "./cup-roster-snapshot";
import {
  canInvalidateCupMatchSheet,
  revertCupMatchSheet,
  settleCupMatchSheet,
  sheetEventsToLocalMatchActions,
  type CupSheetEvent,
} from "./cup-match-sheet";
import {
  resolveCompetitionPairing,
  sheetWhere,
  type CompetitionKind,
  type CompetitionPairingContext,
  type CompetitionSheetRules,
  type MatchSheetFixtureInfo,
} from "./competition-match-sheet-context";
import {
  FATAL_FLIGHT_SLUG,
  VIOLENT_INNOVATOR_SLUG,
  frozenSkillHolders,
} from "./league-sheet-frozen-skills";
import {
  buildSheetSummaryOptions,
  type SheetSummarySource,
} from "./league-sheet-summary-options";
import {
  resolveSpecialRulesForTeam,
  updateTeamValues,
} from "../utils/team-values";
import { getEliteSkillSlugs } from "./elite-skills";
import { resolveStaffConfigBySlug } from "./roster-staff-config";
import {
  inducementOptionsFor,
  type InducementAllowlistInput,
  type InducementOption,
} from "./inducement-options";
import {
  parseCupAllowedInducements,
  type CupInducementMode,
} from "./cup-inducement-mode";
import {
  parseSnapshotInducements,
  type SnapshotInducement,
} from "./snapshot-inducements";
import { loadAdvancementSchedule } from "./advancement-schedule-repository";
import {
  parseStagedAdvancements,
  applyStagedAdvancements,
  reverseAppliedAdvancements,
  type StagedAdvancement,
} from "./league-sheet-advancements";
import {
  clearAdvancementTrace,
  mergeAdvancementTraces,
  reviewJourneymanAdvancements,
  traceJourneymanAdvancements,
  type JourneymanHireTrace,
} from "./league-sheet-journeyman-advancements";
import { serverLog } from "../utils/server-log";
import {
  CLOSED_PAIRING_STATUSES,
  findBlockingPreviousPairings,
  previousMatchPendingMessage,
  type BlockingPreviousPairing,
} from "./league-sheet-open-guard";
import {
  orphanSheetPlayers,
  referencedSheetPlayerIds,
  snapshotCapturedAt,
  snapshotPlayers,
  staleSnapshotChange,
  type OtherTeamSheet,
  type SheetChangeAfterFreeze,
  type SheetPlayerReferences,
} from "./league-sheet-snapshot-freshness";
import {
  buildHateCandidateViews,
  mergeHateChoices,
  parseHateChoices,
  type HateCandidateView,
} from "./league-sheet-hate-choices";
import {
  computeInducementBudget,
  inducementOverBudgetMessage,
  LEAGUE_UNDERDOG_INDUCEMENT_BONUS,
  restrictInducementPayload,
  sheetInducementSpend,
  sumGoldEntries,
  writableInducementSides,
} from "./league-sheet-inducement-budget";
import {
  ownedSides,
  ownsSide,
  resolveActingSide,
  sameOwner,
  viewerSide,
} from "./league-sheet-sides";
import {
  inducementListChanged,
  inducementOrderState,
  type InducementOrderState,
} from "./league-sheet-inducement-order";
import {
  WEATHER_TYPES,
  INDUCEMENT_CATALOGUE,
  canPurchaseInducement,
  qualifiesForInducementDiscount,
  type InducementContext,
  getNextAdvancementPspCost,
  surchargeForAdvancement,
  type AdvancementSchedule,
  getInducementCost,
  getInducementMaxQuantity,
  getSpecialRulesForTeam,
  resolveTeamRegionalRules,
  DEFAULT_RULESET,
  APOTHECARY_FORBIDDEN_ROSTERS,
  getTeamColors,
  getFormatConstraints,
  isGameFormat,
  TEAM_ROSTERS,
  isRandomSkillCategory,
  rollRandomPrimaryCandidates,
  type AllowedRoster,
  type GameFormat,
  type RandomSkillCategoryCode,
  type Ruleset,
  type TournamentRulesetDefinition,
  KEYWORDS_SEASON3,
  getStarPlayerKeywords,
  normalizeKeyword,
} from "@bb/game-engine";
import {
  resolveCupInducementList,
  resolveLeagueInducementList,
  type CompetitionInducementList,
} from "./tournament-inducements";
import { getTournamentRulesetDefinition } from "./tournament-ruleset-repository";
import { getAvailableStarPlayersDb } from "../utils/star-player-repository";
import { markPairingPredictionsClosed } from "./league-predictions-settlement";
import {
  missingCoachSubmissions,
  missingSubmissionsMessage,
  type SheetSubmissionState,
} from "./sheet-double-validation";
import {
  markCupPairingPredictionsClosed,
  notifyCupRoundPredictionResultsForPairing,
  settleCupPredictionsForResult,
  unsettleCupPredictions,
} from "./cup-predictions-settlement";
import {
  getDeclaredRegionalRules,
  getRosterFromDb,
} from "../utils/roster-helpers";

/**
 * Postes du roster lus EN BASE (`Position`), a injecter dans la derivation
 * des journaliers. Le catalogue compile ne doit plus arbitrer ni leur prix
 * (base de la VEA de match, donc de la cagnotte) ni leur slug (un slug
 * renomme rendait le journalier « paye mais jamais materialise »).
 *
 * Tolerant : base injoignable ou roster absent => `null`, donc repli sur le
 * catalogue, la feuille reste servie.
 */
async function loadJourneymanPositions(teams: {
  home: MatchSheetTeam | null;
  away: MatchSheetTeam | null;
}): Promise<{
  home: readonly JourneymanSourcePosition[] | null;
  away: readonly JourneymanSourcePosition[] | null;
}> {
  const [home, away] = await Promise.all([
    teams.home
      ? journeymanPositionsFor(teams.home.roster, teams.home.ruleset)
      : Promise.resolve(null),
    teams.away
      ? journeymanPositionsFor(teams.away.roster, teams.away.ruleset)
      : Promise.resolve(null),
  ]);
  return { home, away };
}

async function journeymanPositionsFor(
  roster: string,
  ruleset: string | null | undefined,
): Promise<readonly JourneymanSourcePosition[] | null> {
  try {
    const payload = await getRosterFromDb(
      roster,
      "fr",
      (ruleset as Ruleset) ?? DEFAULT_RULESET,
    );
    return payload?.positions ?? null;
  } catch {
    return null;
  }
}

/** Colonnes de la feuille dont dependent les journaliers d'un cote. */
interface SheetJourneymenColumns {
  rosterSnapshotHome?: unknown;
  rosterSnapshotAway?: unknown;
  journeymenHome?: unknown;
  journeymenAway?: unknown;
}

/**
 * Journaliers de la VERSION DU MATCH d'un cote de la feuille : roster fige
 * (ou live tant que la feuille ne l'est pas), choix de postes stockes et
 * postes lus en base. UNE seule derivation pour tous les chemins qui
 * doivent reconnaitre un journalier (appartenance d'une evolution stagee,
 * tirage aleatoire, recrutement) : deux derivations divergentes feraient
 * refuser cote serveur un journalier que la feuille affiche pourtant.
 */
function deriveSideJourneymen(
  team: MatchSheetTeam,
  side: "home" | "away",
  sheet: SheetJourneymenColumns,
  positions: readonly JourneymanSourcePosition[] | null | undefined,
): SheetJourneyman[] {
  return deriveMatchJourneymen({
    side,
    roster: team.roster,
    ruleset: team.ruleset,
    players: team.players,
    ...journeymenChoiceInput(
      side === "home" ? sheet.journeymenHome : sheet.journeymenAway,
    ),
    positions,
    frozenRosterSnapshot:
      side === "home" ? sheet.rosterSnapshotHome : sheet.rosterSnapshotAway,
  });
}

/** Colonnes de la feuille dont depend le mort releve de chaque cote. */
interface SheetRaisedDeadColumns {
  raisedDeadHome?: unknown;
  raisedDeadAway?: unknown;
}

/** Colonnes d'avant-match qui portent les Star Players engages. */
interface SheetInducementColumns {
  inducementsHome?: unknown;
  inducementsAway?: unknown;
  /** Feuille de coupe : les Star Players du roster d'inscription jouent. */
  cupPairingId?: unknown;
}

/** Tout ce dont dependent les trois familles de joueurs synthetiques. */
type SheetSyntheticColumns = SheetJourneymenColumns &
  SheetRaisedDeadColumns &
  SheetInducementColumns;

function otherSide(side: "home" | "away"): "home" | "away" {
  return side === "home" ? "away" : "home";
}

/**
 * Joueurs d'un cote tels que les regles de releve doivent les lire : roster
 * reel, journaliers alignes et Star Players engages — les trois familles qui
 * peuvent mourir sur la feuille (victimes chez l'ADVERSAIRE) ou infliger un
 * blocage contagieux (auteurs chez SOI). Les journaliers et Star Players deja
 * derives sur l'equipe (getMatchSheet) sont reutilises. Les mots-cles du
 * poste (« Rejeton, Gros Bras ») viennent de la base, du catalogue Saison 3
 * en repli, de la table des Star Players pour les engages — `null` quand
 * inconnus, la regle retombant alors sur l'heuristique du moteur.
 */
async function sideSheetPlayers(
  team: MatchSheetTeam,
  side: "home" | "away",
  sheet: SheetSyntheticColumns,
  positions: readonly JourneymanSourcePosition[] | null | undefined,
): Promise<RaiseVictimSource[]> {
  const journeymen =
    team.journeymen ?? deriveSideJourneymen(team, side, sheet, positions);
  const stars =
    team.starPlayersHired ??
    (await deriveSideStarPlayers({
      side,
      inducements:
        side === "home" ? sheet.inducementsHome : sheet.inducementsAway,
      ruleset: team.ruleset,
      frozenSnapshot:
        side === "home" ? sheet.rosterSnapshotHome : sheet.rosterSnapshotAway,
      competitionKind: sheetCompetitionKind(sheet),
    }));
  const keywordsOf = (slug: string): string | null =>
    positions?.find((p) => p.slug === slug)?.keywords ??
    KEYWORDS_SEASON3[slug] ??
    null;
  return [
    ...team.players.map((p) => ({
      id: p.id,
      number: p.number,
      name: p.name,
      positionName: p.positionName,
      stats: p.stats,
      skills: p.skills,
      keywords: keywordsOf(p.position),
    })),
    ...journeymen.map((j) => ({ ...j, keywords: keywordsOf(j.position) })),
    ...stars.map((s) => ({ ...s, keywords: getStarPlayerKeywords(s.slug) })),
  ];
}

/**
 * Pose sur chaque équipe les Star Players qui jouent la rencontre
 * (`deriveSideStarPlayers` : roster d'inscription en coupe + coups de pouce
 * d'avant-match). Le champ est TOUJOURS posé, vide compris : les chemins
 * suivants (relève, Haine, noms des actions de coupe) le relisent au lieu de
 * re-dériver.
 */
async function withSheetStarPlayers(
  teams: { home: MatchSheetTeam | null; away: MatchSheetTeam | null },
  sheet: SheetSyntheticColumns,
): Promise<{ home: MatchSheetTeam | null; away: MatchSheetTeam | null }> {
  const kind = sheetCompetitionKind(sheet);
  const enrich = async (
    team: MatchSheetTeam | null,
    side: "home" | "away",
  ): Promise<MatchSheetTeam | null> => {
    if (!team) return null;
    const starPlayersHired = await deriveSideStarPlayers({
      side,
      inducements:
        side === "home" ? sheet.inducementsHome : sheet.inducementsAway,
      ruleset: team.ruleset,
      frozenSnapshot:
        side === "home" ? sheet.rosterSnapshotHome : sheet.rosterSnapshotAway,
      competitionKind: kind,
    });
    return { ...team, starPlayersHired };
  };
  return {
    home: await enrich(teams.home, "home"),
    away: await enrich(teams.away, "away"),
  };
}

/** Ce que la feuille sait du joueur releve d'un cote. */
interface RaiseDeadSideView {
  /** Regles dont dispose le cote (Maitres de la Non-vie, Contagieux). */
  readonly sources: RaiseSource[];
  readonly victims: RaiseVictimCandidate[];
  readonly positions: JourneymanPositionOption[];
  readonly choice: RaisedDeadChoice | null;
  readonly raised: SheetRaisedDead | null;
}

/**
 * Joueur releve d'un cote : adversaires relevables (tues ce match et acceptes
 * par l'une des regles du cote — Maitres de la Non-vie : Force <= 4 sans
 * Minus, quelle que soit la cause ; Contagieux : blocage d'un porteur du
 * Trait, victime ni Gros Bras, ni Decomposition, ni Regeneration, ni Minus),
 * postes de Trois-quart offerts, choix stocke et Trois-quart DERIVE. UNE
 * seule derivation pour tous les chemins (affichage, choix, appartenance
 * d'une evolution, tirage, recrutement) : deux derivations divergentes
 * feraient refuser cote serveur un releve que la feuille affiche.
 */
async function raiseDeadSideView(input: {
  side: "home" | "away";
  team: MatchSheetTeam;
  opponent: MatchSheetTeam | null;
  sheet: SheetSyntheticColumns;
  summary: MatchSummary;
  positions: {
    home: readonly JourneymanSourcePosition[] | null;
    away: readonly JourneymanSourcePosition[] | null;
  };
  /** Regles du cote et ses joueurs (cf. `sideRaiseSources`). */
  raise: SideRaiseSources;
}): Promise<RaiseDeadSideView> {
  const { side, team, opponent, sheet, summary } = input;
  const opponentSide = otherSide(side);
  const opponents = opponent
    ? await sideSheetPlayers(
        opponent,
        opponentSide,
        sheet,
        opponentSide === "home" ? input.positions.home : input.positions.away,
      )
    : [];
  const victims = eligibleRaiseVictims({
    side,
    injuries: summary.injuries,
    opponents,
    sources: input.raise.sources,
    own: input.raise.own,
  });
  const ownPositions =
    side === "home" ? input.positions.home : input.positions.away;
  const journeymen =
    team.journeymen ?? deriveSideJourneymen(team, side, sheet, ownPositions);
  const choice = parseRaisedDeadChoice(
    side === "home" ? sheet.raisedDeadHome : sheet.raisedDeadAway,
  );
  return {
    sources: input.raise.sources,
    victims,
    positions: raisedDeadPositionOptions(
      team.roster,
      team.ruleset,
      ownPositions,
    ),
    choice,
    raised: deriveRaisedDead({
      side,
      roster: team.roster,
      ruleset: team.ruleset,
      positions: ownPositions,
      choice,
      victims,
      // Le releve prend le numero suivant ceux du roster ET des journaliers.
      takenNumbers: [
        ...team.players.map((p) => p.number),
        ...journeymen.map((j) => j.number),
      ],
    }),
  };
}

/** Regles dont dispose un cote pour relever un joueur, et ses joueurs. */
interface SideRaiseSources {
  readonly sources: RaiseSource[];
  /** Roster, journaliers et Star Players du cote : auteurs possibles d'un blocage contagieux. */
  readonly own: RaiseVictimSource[];
}

/**
 * Regles speciales de l'equipe — lues EN BASE (`Roster.specialRules`),
 * catalogue compile en repli. Tolerant : une base injoignable vaut « aucune
 * regle », la feuille reste servie.
 */
async function teamSpecialRules(team: MatchSheetTeam): Promise<string[]> {
  try {
    const rules = await resolveSpecialRulesForTeam(
      prisma,
      team.roster,
      (team.ruleset as Ruleset) ?? DEFAULT_RULESET,
    );
    return [...rules];
  } catch {
    return [];
  }
}

/**
 * Ce qui permet a un cote de relever un joueur : la regle speciale Maitres
 * de la Non-vie de son roster et/ou un joueur porteur du Trait Contagieux
 * (roster, journalier aligne, Star Player engage). Vide = rien a proposer —
 * et aucun evenement a charger.
 */
async function sideRaiseSources(
  team: MatchSheetTeam,
  side: "home" | "away",
  sheet: SheetSyntheticColumns,
  positions: readonly JourneymanSourcePosition[] | null | undefined,
): Promise<SideRaiseSources> {
  const own = await sideSheetPlayers(team, side, sheet, positions);
  const sources = raiseSourcesFor({
    specialRules: await teamSpecialRules(team),
    players: own,
  });
  return { sources, own };
}

/**
 * Trois-quart releve d'un cote quand l'equipe dispose d'une regle de releve,
 * `null` sinon. Charge les evenements de la feuille si le resume n'est pas
 * deja connu : le releve n'existe que tant que la sortie du mort est
 * consignee.
 */
async function loadSideRaisedDead(input: {
  side: "home" | "away";
  teams: { home: MatchSheetTeam | null; away: MatchSheetTeam | null };
  sheet: SheetSyntheticColumns & { id: string };
  positions: {
    home: readonly JourneymanSourcePosition[] | null;
    away: readonly JourneymanSourcePosition[] | null;
  };
  summary?: MatchSummary;
}): Promise<SheetRaisedDead | null> {
  const team = input.side === "home" ? input.teams.home : input.teams.away;
  if (!team) return null;
  const raise = await sideRaiseSources(
    team,
    input.side,
    input.sheet,
    input.side === "home" ? input.positions.home : input.positions.away,
  );
  if (raise.sources.length === 0) return null;
  const summary =
    input.summary ??
    summarizeMatchSheet(
      ((await prisma.leagueMatchEvent.findMany({
        where: { matchSheetId: input.sheet.id },
        orderBy: { occurredAt: "asc" },
      })) ?? []) as MatchEventInput[],
    );
  const view = await raiseDeadSideView({
    side: input.side,
    team,
    opponent: input.side === "home" ? input.teams.away : input.teams.home,
    sheet: input.sheet,
    summary,
    positions: input.positions,
    raise,
  });
  return view.raised;
}

export type MatchSheetStatus =
  | "draft"
  | "submitted_home"
  | "submitted_away"
  | "both_submitted"
  | "validated"
  | "invalidated";

export class MatchSheetError extends Error {
  constructor(
    public readonly code:
      | "pairing_not_found"
      | "sheet_not_found"
      | "forbidden"
      | "not_a_participant"
      | "already_validated"
      | "not_validated"
      | "invalid_status"
      | "sheet_validation_failed"
      | "sheet_content_changed"
      | "sheet_event_duplicate"
      | "sheet_conflict"
      | "sheet_reload_required"
      | "invalid_event"
      | "event_not_found"
      | "invalidation_window_closed"
      | "invalidation_failed"
      | "inducement_over_budget"
      | "inducement_not_allowed"
      | "inducement_star_already_registered"
      | "inducements_locked"
      | "advancement_wrong_side"
      | "advancement_invalid_player"
      | "journeyman_not_found"
      | "invalid_category"
      | "category_not_primary"
      | "no_candidates"
      | "raise_dead_not_allowed"
      | "raise_dead_wrong_side"
      | "raise_dead_invalid_victim"
      | "raise_dead_invalid_position"
      | "hate_wrong_side"
      | "hate_invalid_candidate"
      | "hate_invalid_keyword"
      | "coach_submissions_missing"
      | "previous_match_pending"
      | "refresh_not_applicable"
      | "refresh_failed"
      | "refresh_orphan_players"
      | "side_required",
    message: string,
    /**
     * Données structurées du refus, servies telles quelles à l'UI (ex. les
     * rencontres antérieures qui bloquent l'ouverture d'une feuille).
     */
    public readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = "MatchSheetError";
  }
}

export type CoachSide = "home" | "away";

interface PairingContext {
  pairingId: string;
  /** Compétition d'origine : une coupe n'applique aucun effet d'après-match. */
  kind: CompetitionKind;
  /** Id de la compétition (ligue OU coupe). */
  leagueId: string;
  /** Nom de la compétition (ligue OU coupe). */
  leagueName: string;
  creatorId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeOwnerId: string;
  awayOwnerId: string;
  rules: CompetitionSheetRules;
  /** Placement de la rencontre (journée / ronde, saison, date prévue). */
  fixture: MatchSheetFixtureInfo;
}

/**
 * Resout le contexte d'autorisation d'un pairing : competition, commissaire,
 * owners des deux equipes. Source unique pour tous les checks de role.
 *
 * POLYMORPHE depuis les coupes : la resolution passe par
 * `resolveCompetitionPairing`, qui tente la ligue puis la coupe. Les champs
 * `leagueId` / `leagueName` gardent leur nom (des dizaines d'appelants) mais
 * portent desormais la COMPETITION, ligue ou coupe.
 */
async function loadPairingContext(pairingId: string): Promise<PairingContext> {
  const ctx: CompetitionPairingContext | null =
    await resolveCompetitionPairing(pairingId);
  if (!ctx) {
    throw new MatchSheetError(
      "pairing_not_found",
      `Pairing introuvable: ${pairingId}`,
    );
  }
  return {
    pairingId: ctx.pairingId,
    kind: ctx.kind,
    leagueId: ctx.competitionId,
    leagueName: ctx.competitionName,
    creatorId: ctx.creatorId,
    homeTeamId: ctx.homeTeamId,
    awayTeamId: ctx.awayTeamId,
    homeOwnerId: ctx.homeOwnerId,
    awayOwnerId: ctx.awayOwnerId,
    rules: ctx.rules,
    fixture: ctx.fixture,
  };
}

/**
 * Determine le cote (home/away) d'un coach, ou null s'il n'est pas joueur.
 * Ne sert qu'à dire « participant ou non » : un coach peut posséder les
 * DEUX équipes, tout contrôle d'appartenance à UN côté passe par `ownsSide`.
 */
function coachSide(ctx: PairingContext, userId: string): CoachSide | null {
  if (userId === ctx.homeOwnerId) return "home";
  if (userId === ctx.awayOwnerId) return "away";
  return null;
}

/**
 * Droit « commissaire » sur une feuille : le créateur de la compétition, ou
 * un ADMINISTRATEUR — c'est ce qui permet la gestion des feuilles depuis la
 * console admin (`/admin/match-sheets`) avec l'éditeur standard.
 *
 * Un admin qui JOUE la rencontre (propriétaire d'une des deux équipes) n'en
 * hérite pas : il resterait seul juge de son propre match. Il garde alors
 * son rôle de coach, comme n'importe qui.
 *
 * Le rôle est relu en base (comme `adminOnly`), jamais dans le JWT. Lookup
 * best-effort : une erreur vaut « pas admin ».
 */
async function isCommissioner(
  ctx: PairingContext,
  userId: string,
): Promise<boolean> {
  if (ctx.kind === "friendly") return false;
  if (userId === ctx.creatorId) return true;
  if (coachSide(ctx, userId)) return false;
  return isAdminUser(userId);
}

async function isAdminUser(userId: string): Promise<boolean> {
  try {
    const user = (await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, roles: true },
    })) as { role?: string | null; roles?: string[] | null } | null;
    if (!user) return false;
    return hasRole(normalizeRoles(user.roles ?? user.role), "admin");
  } catch {
    return false;
  }
}

/**
 * Fige l'ÉTAT COMPLET des DEUX équipes au DÉMARRAGE de la feuille : joueurs
 * (avec compétences, caractéristiques et PSP), staff (relances, pom-pom
 * girls, assistants, apothicaire), VE/VEA, trésorerie et fans dévoués — plus
 * les journaliers alignés. C'est la « version du match » : tout ce qui suit
 * (gains, évolutions, achats, licenciements) fait bouger le roster live mais
 * ne doit JAMAIS rétro-modifier la feuille.
 *
 * Stocké dans `rosterSnapshotHome/Away` (RosterSnapshot sérialisé, cf.
 * `cup-roster-snapshot`). Best-effort : un échec ne bloque pas l'ouverture,
 * et le gel est alors rattrapé à la première lecture ou soumission.
 */
async function captureSideSnapshot(
  team: MatchSheetTeam | null,
  side: "home" | "away",
  journeymenChoiceRaw: unknown,
  /** Valeurs déjà figées à préserver (regel d'une feuille legacy). */
  preserved: ReturnType<typeof parseFrozenTeamValues> = null,
  /**
   * Roster D'INSCRIPTION (coupe, mode résurrection) : quand il existe, c'est
   * LUI la « version du match » — une coupe rejoue le roster inscrit tel
   * quel à chaque ronde, sans jamais partir de l'état live.
   */
  registered: RosterSnapshot | null = null,
  refreshValues = true,
): Promise<string | null> {
  if (!team?.teamId) return null;
  // VE/VEA fraîches AVANT capture : la VEA exclut les joueurs absents
  // (missNextMatch) et la valeur stockée peut être obsolète (blessure
  // appliquée sans recalcul). Best-effort : en cas d'échec, la capture
  // part des valeurs stockées.
  try {
    if (refreshValues) await updateTeamValues(prisma, team.teamId);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.error(
      `[league-match-sheet] refresh VE/VEA avant capture échoué (${side}): ${msg}`,
    );
  }
  // Les joueurs absents (missNextMatch) ne participent pas au match : ils
  // sont exclus de la « version du match » figée. En résurrection, le
  // snapshot d'inscription prime : rien de ce qui s'est passé depuis
  // (blessure, achat, évolution hors compétition) ne doit entrer.
  const snap =
    registered ??
    (await captureRosterSnapshot(team.teamId, {
      excludeMissNextMatch: true,
    }));
  if (!snap) return null;
  const base = {
    ...snap,
    teamValue: preserved?.teamValue ?? snap.teamValue,
    currentValue: preserved?.currentValue ?? snap.currentValue,
    treasury: preserved?.treasury ?? snap.treasury,
    dedicatedFans: preserved?.dedicatedFans ?? snap.dedicatedFans,
    rerolls: preserved?.rerolls ?? snap.rerolls,
    cheerleaders: preserved?.cheerleaders ?? snap.cheerleaders,
    assistants: preserved?.assistants ?? snap.assistants,
    apothecary: preserved?.apothecary ?? snap.apothecary,
  };
  const journeymen = deriveJourneymen({
    side,
    roster: team.roster,
    ruleset: team.ruleset,
    players: team.players,
    ...journeymenChoiceInput(journeymenChoiceRaw),
    positions: await journeymanPositionsFor(team.roster, team.ruleset),
  });
  if (journeymen.length === 0) return JSON.stringify(base);
  // Règle BB : les journaliers alignés comptent dans la VEA du match
  // (CTV des coups de pouce) — leur valeur est figée avec l'en-tête, et
  // stockée À PART (`journeymenValue`) : un changement de poste d'avant-match
  // la remplace sans avoir à re-dériver l'ancienne (cf. `rebakeFrozenJourneymen`).
  const journeymenValue = sumJourneymenValue(journeymen);
  return JSON.stringify({
    ...base,
    currentValue: base.currentValue + journeymenValue,
    journeymenValue,
    players: [...base.players, ...journeymen.map(toFrozenJourneymanEntry)],
  });
}

/**
 * Rosters D'INSCRIPTION des deux équipes d'une rencontre de coupe
 * (`CupParticipant.rosterSnapshot`, posé par `registerTeamToCup`).
 *
 * C'est la traduction littérale de « chaque match se joue avec le roster
 * initial tel quel » : la feuille d'une coupe ne gèle pas l'état live mais
 * l'état inscrit, donc identique d'une ronde à l'autre. Hors résurrection
 * (ligue), la map est vide et le gel part du roster live comme avant.
 *
 * Best-effort : un snapshot absent (participant historique) retombe sur le
 * gel live plutôt que de bloquer l'ouverture de la feuille.
 */
async function registrationSnapshots(
  ctx: PairingContext,
): Promise<Map<string, RosterSnapshot>> {
  const out = new Map<string, RosterSnapshot>();
  if (!ctx.rules.resurrection || ctx.kind !== "cup") return out;
  const teamIds = [ctx.homeTeamId, ctx.awayTeamId].filter(Boolean);
  if (teamIds.length === 0) return out;
  try {
    const rows = (await prisma.cupParticipant.findMany({
      where: { cupId: ctx.leagueId, teamId: { in: teamIds } },
      select: { teamId: true, rosterSnapshot: true },
    })) as Array<{ teamId: string; rosterSnapshot: unknown }>;
    for (const row of rows) {
      const parsed = parseRosterSnapshot(row.rosterSnapshot);
      if (parsed) out.set(row.teamId, parsed);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.error(
      `[league-match-sheet] lecture des rosters d'inscription échouée: ${msg}`,
    );
  }
  return out;
}

/**
 * Gèle les deux côtés d'une feuille. `sheet` porte l'état déjà figé : un
 * côté déjà gelé COMPLET est laissé tel quel ; un gel « en-tête seul »
 * (feuilles antérieures) est complété en préservant ses valeurs.
 * Retourne les colonnes à écrire (vide = rien à faire).
 */
async function captureMatchSnapshots(
  ctx: PairingContext,
  sheet: {
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
    journeymenHome?: unknown;
    journeymenAway?: unknown;
  },
): Promise<Record<string, string>> {
  const data: Record<string, string> = {};
  try {
    const needs = (raw: unknown): boolean => !raw || isHeaderOnlySnapshot(raw);
    const needsHome = needs(sheet.rosterSnapshotHome);
    const needsAway = needs(sheet.rosterSnapshotAway);
    if (!needsHome && !needsAway) return data;
    const teams = await loadSheetTeams(ctx);
    const registeredByTeamId = await registrationSnapshots(ctx);
    if (needsHome) {
      const json = await captureSideSnapshot(
        teams.home,
        "home",
        sheet.journeymenHome,
        parseFrozenTeamValues(sheet.rosterSnapshotHome),
        registeredByTeamId.get(ctx.homeTeamId) ?? null, ctx.kind !== "friendly",
      );
      if (json) data.rosterSnapshotHome = json;
    }
    if (needsAway) {
      const json = await captureSideSnapshot(
        teams.away,
        "away",
        sheet.journeymenAway,
        parseFrozenTeamValues(sheet.rosterSnapshotAway),
        registeredByTeamId.get(ctx.awayTeamId) ?? null, ctx.kind !== "friendly",
      );
      if (json) data.rosterSnapshotAway = json;
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.error(`[league-match-sheet] gel de la feuille échoué: ${msg}`);
    return {};
  }
  return data;
}

/**
 * Snapshot « en-tête seul » posé au démarrage des feuilles ANTÉRIEURES au
 * gel complet : les valeurs (VE/VEA/trésorerie/fans) sont figées mais le
 * roster et les journaliers ne sont PAS bakés dedans. Il est complété (en
 * préservant ses valeurs) à la première occasion.
 */
function isHeaderOnlySnapshot(raw: unknown): boolean {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return false;
    }
  }
  if (!obj || typeof obj !== "object") return false;
  return (obj as { headerOnly?: unknown }).headerOnly === true;
}

/**
 * Crée (ou retourne) la feuille de match d'un pairing. Idempotent :
 * si elle existe deja, on la retourne. Accessible aux 2 coachs + au
 * commissaire. À la création, l'ÉTAT COMPLET des deux équipes est figé
 * (joueurs, staff, VE/VEA, trésorerie, fans) : la feuille garde la
 * « version du match » du DÉMARRAGE de la rencontre.
 */
export async function createMatchSheet(input: {
  pairingId: string;
  userId: string;
  /**
   * Commissaire seulement : ouvre la feuille malgré une rencontre antérieure
   * encore ouverte (journée reportée). Ignoré pour un coach.
   */
  force?: boolean;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = coachSide(ctx, input.userId);
  const commissioner = await isCommissioner(ctx, input.userId);
  if (!side && !commissioner) {
    throw new MatchSheetError(
      "not_a_participant",
      "Seuls les 2 coachs et le commissaire peuvent ouvrir la feuille",
    );
  }
  const existing = await prisma.leagueMatchSheet.findUnique({
    where: sheetWhere(ctx),
  });
  if (existing) return existing;

  // Le gel ci-dessous fige l'état des deux équipes : il ne doit pas partir
  // d'un état auquel manque une rencontre antérieure non encore validée.
  if (ctx.kind === "league") {
    const blocking = await previousPendingPairings(ctx);
    if (blocking.length > 0 && !(commissioner && input.force === true)) {
      throw new MatchSheetError(
        "previous_match_pending",
        previousMatchPendingMessage(blocking, commissioner),
        { blocking, canForce: commissioner },
      );
    }
  }

  const where = sheetWhere(ctx);
  const snapshots = await captureMatchSnapshots(ctx, {});
  try {
    return await prisma.leagueMatchSheet.create({
      data: { ...where, status: "draft", ...snapshots },
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      const concurrent = await prisma.leagueMatchSheet.findUnique({ where });
      if (concurrent) return concurrent;
    }
    throw error;
  }
}

/**
 * Rencontres d'une journée antérieure, dans la même saison, qui impliquent
 * l'une des deux équipes et ne sont pas closes (cf. `league-sheet-open-guard`).
 * Best-effort : une lecture en échec n'empêche pas d'ouvrir la feuille — la
 * garde protège d'un oubli, elle n'est pas une frontière de sécurité.
 */
async function previousPendingPairings(
  ctx: PairingContext,
): Promise<BlockingPreviousPairing[]> {
  try {
    const current = (await prisma.leaguePairing.findUnique({
      where: { id: ctx.pairingId },
      select: {
        id: true,
        round: { select: { seasonId: true, roundNumber: true } },
      },
    })) as {
      id: string;
      round?: { seasonId?: string; roundNumber?: number } | null;
    } | null;
    const seasonId = current?.round?.seasonId;
    const roundNumber = current?.round?.roundNumber;
    if (!current || !seasonId || typeof roundNumber !== "number") return [];
    const teamIds = [...new Set([ctx.homeTeamId, ctx.awayTeamId])].filter(
      Boolean,
    );
    if (teamIds.length === 0) return [];
    const rows = ((await prisma.leaguePairing.findMany({
      where: {
        id: { not: ctx.pairingId },
        status: { notIn: [...CLOSED_PAIRING_STATUSES] },
        round: { seasonId, roundNumber: { lt: roundNumber } },
        OR: [
          { homeParticipant: { teamId: { in: teamIds } } },
          { awayParticipant: { teamId: { in: teamIds } } },
        ],
      },
      select: {
        id: true,
        status: true,
        round: { select: { roundNumber: true, name: true } },
        homeParticipant: {
          select: { teamId: true, team: { select: { name: true } } },
        },
        awayParticipant: {
          select: { teamId: true, team: { select: { name: true } } },
        },
      },
    })) ?? []) as Array<{
      id: string;
      status: string;
      round: { roundNumber: number; name: string | null };
      homeParticipant: { teamId: string; team: { name: string } };
      awayParticipant: { teamId: string; team: { name: string } };
    }>;
    return findBlockingPreviousPairings({
      current: {
        id: ctx.pairingId,
        roundNumber,
        homeTeamId: ctx.homeTeamId,
        awayTeamId: ctx.awayTeamId,
      },
      candidates: rows.map((r) => ({
        id: r.id,
        status: r.status,
        roundNumber: r.round.roundNumber,
        roundName: r.round.name,
        homeTeamId: r.homeParticipant.teamId,
        homeTeamName: r.homeParticipant.team.name,
        awayTeamId: r.awayParticipant.teamId,
        awayTeamName: r.awayParticipant.team.name,
      })),
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.error(
      `[league-match-sheet] garde d'ouverture illisible pairing=${ctx.pairingId}: ${msg}`,
    );
    return [];
  }
}

/** Fraîcheur du gel d'une feuille de ligue en cours de saisie. */
export interface SnapshotFreshness {
  readonly home: SheetChangeAfterFreeze | null;
  readonly away: SheetChangeAfterFreeze | null;
  /** Mise à jour possible maintenant : aucune soumission encore. */
  readonly refreshable: boolean;
}

/**
 * Les autres feuilles de LIGUE des deux équipes validées ou invalidées après
 * le gel (cf. `league-sheet-snapshot-freshness`). Best-effort : une lecture
 * en échec rend `null`, la feuille s'affiche comme avant.
 */
async function loadSnapshotFreshness(
  ctx: PairingContext,
  sheet: {
    id: string;
    status: string;
    createdAt?: Date | string | null;
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
  },
): Promise<SnapshotFreshness | null> {
  // Une coupe rejoue son roster d'inscription ; une feuille validée ou en
  // correction après invalidation garde la version du match JOUÉ.
  if (ctx.kind !== "league") return null;
  if (sheet.status === "validated" || sheet.status === "invalidated") {
    return null;
  }
  try {
    const capturedHome = snapshotCapturedAt(
      sheet.rosterSnapshotHome,
      sheet.createdAt,
    );
    const capturedAway = snapshotCapturedAt(
      sheet.rosterSnapshotAway,
      sheet.createdAt,
    );
    const refreshable = sheet.status === "draft";
    const captures = [capturedHome, capturedAway].filter(
      (t): t is number => t !== null,
    );
    if (captures.length === 0) return { home: null, away: null, refreshable };
    const since = new Date(Math.min(...captures));
    const teamIds = [...new Set([ctx.homeTeamId, ctx.awayTeamId])].filter(
      Boolean,
    );
    const rows = ((await prisma.leagueMatchSheet.findMany({
      where: {
        id: { not: sheet.id },
        pairingId: { not: null },
        OR: [{ validatedAt: { gt: since } }, { invalidatedAt: { gt: since } }],
        pairing: {
          OR: [
            { homeParticipant: { teamId: { in: teamIds } } },
            { awayParticipant: { teamId: { in: teamIds } } },
          ],
        },
      },
      select: {
        validatedAt: true,
        invalidatedAt: true,
        pairing: {
          select: {
            id: true,
            round: { select: { roundNumber: true, name: true } },
            homeParticipant: {
              select: { teamId: true, team: { select: { name: true } } },
            },
            awayParticipant: {
              select: { teamId: true, team: { select: { name: true } } },
            },
          },
        },
      },
    })) ?? []) as Array<{
      validatedAt: Date | null;
      invalidatedAt: Date | null;
      pairing: {
        id: string;
        round: { roundNumber: number; name: string | null };
        homeParticipant: { teamId: string; team: { name: string } };
        awayParticipant: { teamId: string; team: { name: string } };
      } | null;
    }>;
    const sheets: OtherTeamSheet[] = rows
      .filter((r) => r.pairing)
      .map((r) => ({
        pairingId: r.pairing!.id,
        validatedAt: r.validatedAt,
        invalidatedAt: r.invalidatedAt,
        roundNumber: r.pairing!.round.roundNumber,
        roundName: r.pairing!.round.name,
        homeTeamId: r.pairing!.homeParticipant.teamId,
        homeTeamName: r.pairing!.homeParticipant.team.name,
        awayTeamId: r.pairing!.awayParticipant.teamId,
        awayTeamName: r.pairing!.awayParticipant.team.name,
      }));
    const changeFor = (teamId: string, capturedAt: number | null) =>
      teamId
        ? staleSnapshotChange({
            capturedAt,
            teamId,
            currentPairingId: ctx.pairingId,
            sheets,
          })
        : null;
    return {
      home: changeFor(ctx.homeTeamId, capturedHome),
      away: changeFor(ctx.awayTeamId, capturedAway),
      refreshable,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.error(
      `[league-match-sheet] fraîcheur du gel illisible pairing=${ctx.pairingId}: ${msg}`,
    );
    return null;
  }
}

/**
 * Met à jour le gel d'une feuille de LIGUE (« version du match ») depuis
 * l'état courant des deux équipes : la feuille a été ouverte avant qu'une
 * rencontre précédente soit validée, ou celle-ci a été invalidée puis
 * corrigée depuis (retour testeur, oct. 2026).
 *
 * Coachs et commissaire, tant que personne n'a soumis (la soumission vaut
 * « ce que j'ai saisi porte sur cet état »). Les saisies d'avant-match et les
 * choix de postes des journaliers sont gardés. Refus si la saisie cite un
 * joueur que le nouveau gel ne connaît plus (mort, licencié, journalier
 * devenu inutile) : il faut d'abord corriger la saisie.
 */
export async function refreshMatchSheetSnapshots(input: {
  pairingId: string;
  userId: string;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = coachSide(ctx, input.userId);
  if (!side && !(await isCommissioner(ctx, input.userId))) {
    throw new MatchSheetError(
      "not_a_participant",
      "Seuls les 2 coachs et le commissaire peuvent mettre la feuille à jour",
    );
  }
  if (ctx.kind !== "league") {
    throw new MatchSheetError(
      "refresh_not_applicable",
      "Une feuille de coupe rejoue le roster d'inscription : il n'y a rien à mettre à jour",
    );
  }
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    if (sheet.status !== "draft") {
      throw new MatchSheetError(
        "invalid_status",
        sheet.status === "validated"
          ? "Feuille validée : elle garde la version du match joué"
          : "La feuille a déjà été soumise : retirez les soumissions avant de la mettre à jour",
      );
    }
    const columns = sheet as SheetJourneymenColumns & SheetPlayerReferences;
    const fresh = await captureMatchSnapshots(ctx, {
      rosterSnapshotHome: null,
      rosterSnapshotAway: null,
      journeymenHome: columns.journeymenHome,
      journeymenAway: columns.journeymenAway,
    });
    if (!fresh.rosterSnapshotHome || !fresh.rosterSnapshotAway) {
      throw new MatchSheetError(
        "refresh_failed",
        "Mise à jour de la feuille impossible pour le moment : réessayez",
      );
    }

    // Joueurs de chaque gel : roster (ids figés) + journaliers dérivés du gel.
    const teams = await loadSheetTeams(ctx);
    const positions = await loadJourneymanPositions(teams);
    const playersOf = (cols: SheetJourneymenColumns): Map<string, string> => {
      const out = new Map<string, string>();
      for (const s of ["home", "away"] as const) {
        const raw = s === "home" ? cols.rosterSnapshotHome : cols.rosterSnapshotAway;
        for (const [id, label] of snapshotPlayers(raw)) out.set(id, label);
        const team = teams[s];
        if (!team) continue;
        for (const j of deriveSideJourneymen(team, s, cols, positions[s])) {
          out.set(j.id, `n°${j.number} ${j.name}`);
        }
      }
      return out;
    };
    const events = ((await prisma.leagueMatchEvent.findMany({
      where: { matchSheetId: sheet.id },
      select: { actorPlayerId: true, targetPlayerId: true },
    })) ?? []) as Array<{
      actorPlayerId: string | null;
      targetPlayerId: string | null;
    }>;
    const orphans = orphanSheetPlayers({
      referencedIds: referencedSheetPlayerIds(columns, events),
      before: playersOf(columns),
      after: playersOf({ ...columns, ...fresh }),
    });
    if (orphans.length > 0) {
      throw new MatchSheetError(
        "refresh_orphan_players",
        `Mise à jour impossible : la saisie cite des joueurs qui ne joueraient plus ce match (${orphans
          .map((o) => o.label)
          .join(", ")}). Retirez-les de la saisie, puis recommencez.`,
        { players: orphans },
      );
    }

    const spend = sheetInducementSpend(sheet as SheetInducementColumns);
    if (spend.home > 0 || spend.away > 0) {
      const proposed = { ...columns, ...fresh };
      const withNewValue = (side: CoachSide) => withJourneymenValue(
        withFrozenTeamValues(teams[side], side === "home" ? proposed.rosterSnapshotHome : proposed.rosterSnapshotAway),
        side,
        proposed,
        positions[side],
      );
      const { budget } = await buildMatchSheetReference(
        { home: withNewValue("home"), away: withNewValue("away") },
        null, spend, null, new Set(), { kind: "league", inducementMode: "match" },
      );
      assertInducementBudget(spend, budget);
    }

    const updated = await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: { ...fresh, ...contentChange(sheet, [null]) },
    });
    serverLog.info(
      `[league-match-sheet] gel mis à jour pairing=${ctx.pairingId} par=${input.userId}`,
    );
    return updated;
  });
}

async function loadSheetOrThrow(ctx: PairingContext) {
  const sheet = await prisma.leagueMatchSheet.findUnique({
    where: sheetWhere(ctx),
  });
  if (!sheet) {
    throw new MatchSheetError(
      "sheet_not_found",
      "Feuille de match inexistante (ouvrez-la d'abord)",
    );
  }
  return sheet;
}

async function withSheetWrite<T>(ctx: PairingContext, write: (transactional: boolean) => Promise<T>): Promise<T> {
  return inPrismaTransaction(prisma, async (transactional) => {
    if (transactional) {
      // L'UPDATE prend le verrou de la feuille avant les lectures métier.
      const locked = await prisma.leagueMatchSheet.updateMany({
        where: sheetWhere(ctx),
        data: { revision: { increment: 1 } },
      });
      if (locked.count === 0) {
        throw new MatchSheetError("sheet_not_found", "Feuille de match inexistante (ouvrez-la d'abord)");
      }
    }
    return write(transactional);
  });
}

async function withSheetFinalization<T>(ctx: PairingContext, finalize: () => Promise<T>): Promise<T> {
  const kind = ctx.kind;
  if (kind === "friendly") throw new MatchSheetError("forbidden", "Validation réservée aux deux coachs");
  return withSheetWrite(ctx, () => withCompetitionResultLock(kind, ctx.pairingId, finalize));
}

type SheetPatchBase = Record<string, unknown>;
type SheetPatchVersion = { base?: SheetPatchBase; contentRevision?: number };

const preMatchGroups = [
  ["weatherTable", "weather"],
  ["tossWinner", "tossChoice"],
];

function patchSide(field: string): CoachSide | null {
  if (field.startsWith("winningsHome") || field.endsWith("Home")) return "home";
  if (field.startsWith("winningsAway") || field.endsWith("Away")) return "away";
  return null;
}

function parseJsonArray<T>(value: unknown): T[] {
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(value) ? value : [];
}

function normalizePatchValue(field: string, value: unknown): unknown {
  if (field.startsWith("dedicatedFansDelta")) return value ?? 0;
  if (field.startsWith("costlyErrors")) {
    return parseJsonArray<{ cost?: number; reason?: string }>(value)
      .map((entry) => ({ cost: entry.cost ?? 0, reason: entry.reason ?? "" }));
  }
  if (/^(inducements|prayers|sppBonus|firedPlayerIds|purchases|advancements)/.test(field)) {
    return parseJsonArray(value);
  }
  return value ?? null;
}

function checkedSheetPatch<T extends SheetPatchVersion>(
  payload: T,
  current: Record<string, unknown>,
  allowedSides: readonly CoachSide[],
  groups: readonly (readonly string[])[] = [],
): T {
  const { base } = payload;
  if (!base && payload.contentRevision === undefined) return payload;
  const changes = { ...payload };
  delete changes.base;
  delete changes.contentRevision;
  const conflicts: Record<string, unknown> = {};
  const fields = Object.keys(changes).filter((key) => changes[key as keyof T] !== undefined);
  for (const field of fields) {
    const side = patchSide(field);
    if (side && !allowedSides.includes(side)) {
      throw new MatchSheetError("forbidden", "Vous ne pouvez modifier que les données de votre équipe");
    }
    if (!base) continue;
    const keys = groups.find((group) => group.includes(field)) ?? [field];
    if (keys.some((key) => !Object.hasOwn(base, key))) {
      throw new MatchSheetError("sheet_reload_required", "Rechargez la feuille avant de reprendre la saisie");
    }
    if (isDeepStrictEqual(normalizePatchValue(field, changes[field as keyof T]), normalizePatchValue(field, current[field]))) {
      delete changes[field as keyof T];
    } else {
      for (const key of keys) {
        const previous = normalizePatchValue(key, base[key]);
        const saved = normalizePatchValue(key, current[key]);
        const proposed = normalizePatchValue(key, payload[key as keyof T]);
        if (!isDeepStrictEqual(previous, saved) &&
          (!fields.includes(key) || !isDeepStrictEqual(proposed, saved))) {
          conflicts[key] = saved;
        }
      }
    }
  }
  if (Object.keys(conflicts).length) {
    throw new MatchSheetError("sheet_conflict", "La feuille a été modifiée pendant votre saisie", { fields: conflicts });
  }
  return changes;
}

function contentChange(
  sheet: SheetSubmissionState & { status: string },
  sides: readonly (CoachSide | null)[],
) {
  if (sides.length === 0) return {};
  const shared = sides.includes(null);
  const clearHome = shared || sides.includes("home");
  const clearAway = shared || sides.includes("away");
  return {
    contentRevision: { increment: 1 },
    ...(clearHome && { submittedByHomeAt: null }),
    ...(clearAway && { submittedByAwayAt: null }),
    ...(sheet.status !== "invalidated" && {
      status: submissionStatus(clearHome ? null : sheet.submittedByHomeAt, clearAway ? null : sheet.submittedByAwayAt),
    }),
  };
}

function ensureEditable(status: string): void {
  if (status === "validated") {
    throw new MatchSheetError(
      "already_validated",
      "Feuille validee : editez via invalidation (commissaire)",
    );
  }
}

function eventComparableMeta(raw: unknown) {
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  const { half, turn, stat, kickoffEvent, eliminated } =
    (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { half, turn, stat, kickoffEvent, eliminated };
}

function checkContentRevision(expected: number | undefined, current: number): void {
  if (expected !== undefined && expected !== current) {
    throw new MatchSheetError(
      "sheet_content_changed",
      "La feuille a changé. Vérifiez la dernière saisie avant de valider.",
      { contentRevision: current },
    );
  }
}

function requireSheetVersion(payload: SheetPatchVersion, required: boolean | undefined): void {
  if (required && payload.contentRevision === undefined && !payload.base) {
    throw new MatchSheetError("sheet_reload_required", "Rechargez la feuille avant de reprendre la saisie");
  }
}

/** Ajoute un evenement au journal. Coachs + commissaire, avant validation. */
export async function addEvent(input: {
  pairingId: string;
  userId: string;
  event: MatchEventInput & {
    offlineBase?: { sheetId: string; userId: string; revision: number };
    mutationId?: string;
    confirmDuplicateOf?: string;
    meta?: Record<string, unknown> | null;
    /** Mi-temps (1|2) — fusionnee dans meta.half. */
    half?: number | null;
    /** Tour (1..16) — fusionne dans meta.turn. */
    turn?: number | null;
  };
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = coachSide(ctx, input.userId);
  if (!side && !(await isCommissioner(ctx, input.userId))) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  if (input.event.kind === "ko" || input.event.kind === "ko_return") {
    if (!(await liveFlagEnabled(LIVE_FLAG, input.userId))) throw new MatchSheetError("forbidden", "Mode Live désactivé");
    if (!input.event.actorPlayerId || !input.event.team || input.event.injurySeverity || input.event.targetPlayerId)
      throw new MatchSheetError("invalid_event", "Choisissez un joueur pour le KO ou le retour");
  }
  if (!isMatchEventKind(input.event.kind)) {
    throw new MatchSheetError(
      "invalid_event",
      `Type d'evenement invalide: ${String(input.event.kind)}`,
    );
  }
  const { event } = input;
  const meta = {
    ...event.meta,
    ...(event.half != null && { half: event.half }),
    ...(event.turn != null && { turn: event.turn }),
  };
  const identity = {
    kind: event.kind,
    team: event.team ?? null,
    actorPlayerId: event.actorPlayerId ?? null,
    targetPlayerId: event.targetPlayerId ?? null,
    causeDetail: event.causeDetail ?? null,
    injurySeverity: event.injurySeverity ?? null,
  };

  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    requireFinishedImport(sheet);
    const base = event.offlineBase;
    if (base && (!event.mutationId || base.userId !== input.userId || base.sheetId !== sheet.id)) {
      throw new MatchSheetError("sheet_content_changed", "La feuille ou le compte a changé.");
    }
    const request = event.mutationId ? {
      matchSheetId: sheet.id,
      userId: input.userId,
      mutationId: event.mutationId,
    } : undefined;
    if (request) {
      const previous = await prisma.leagueMatchEventRequest.findUnique({
        where: { matchSheetId_userId_mutationId: request },
      });
      if (previous) {
        const original = await prisma.leagueMatchEvent.findUnique({ where: { id: previous.eventId } });
        if (original) return original;
        throw new MatchSheetError("event_not_found", "Cet évènement a déjà été retiré du journal");
      }
    }
    ensureEditable(sheet.status);

    // Vérifier après la déduplication, sous le verrou. Une signature seule
    // ne change pas la révision et ne doit jamais être effacée par la file.
    if (base) {
      checkContentRevision(base.revision, sheet.contentRevision);
      if (sheet.submittedByHomeAt || sheet.submittedByAwayAt) {
        throw new MatchSheetError("sheet_content_changed", "Feuille signée. Retirez la validation avant toute modification.");
      }
    }
    const candidates = (await prisma.leagueMatchEvent.findMany({
      where: {
        matchSheetId: sheet.id,
        ...identity,
        ...(meta.half == null || meta.turn == null
          ? { occurredAt: { gte: new Date(Date.now() - 90_000) } }
          : {}),
      },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
      select: { id: true, kind: true, team: true, occurredAt: true, meta: true },
    })) ?? [];
    const duplicate = candidates.find((candidate: { meta?: unknown }) =>
      isDeepStrictEqual(eventComparableMeta(candidate.meta), eventComparableMeta(meta)),
    );
    if (duplicate && duplicate.id !== event.confirmDuplicateOf) {
      throw new MatchSheetError(
        "sheet_event_duplicate",
        "Un évènement similaire figure déjà dans le journal",
        { event: duplicate },
      );
    }

    const created = await prisma.leagueMatchEvent.create({
      data: {
        matchSheetId: sheet.id,
        ...identity,
        meta: Object.keys(meta).length ? meta : undefined,
      },
    });
    if (request) {
      await prisma.leagueMatchEventRequest.create({ data: { ...request, eventId: created.id } });
    }
    await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: contentChange(sheet, [null]),
    });
    // Le premier évènement clôt la rencontre aux pronostics.
    if (ctx.kind === "league") await markPairingPredictionsClosed(ctx.pairingId);
    else if (ctx.kind === "cup") await markCupPairingPredictionsClosed(ctx.pairingId);
    return created;
  });
}

/** Supprime un evenement (correction de saisie). */
export async function removeEvent(input: {
  pairingId: string;
  userId: string;
  eventId: string;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  if (!coachSide(ctx, input.userId) && !(await isCommissioner(ctx, input.userId))) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    const event = await prisma.leagueMatchEvent.findUnique({
      where: { id: input.eventId },
      select: { id: true, matchSheetId: true },
    });
    if (!event) return { deleted: true };
    if (event.matchSheetId !== sheet.id) {
      throw new MatchSheetError("event_not_found", "Evenement introuvable");
    }
    ensureEditable(sheet.status);
    await prisma.leagueMatchEvent.delete({ where: { id: input.eventId } });
    await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: contentChange(sheet, [null]),
    });
    return { deleted: true };
  });
}

export interface PreMatchPayload extends SheetPatchVersion {
  weatherTable?: string | null;
  weather?: string | null;
  popularityHome?: number | null;
  popularityAway?: number | null;
  forfeitSide?: "home" | "away" | null;
  tossWinner?: "home" | "away" | null;
  tossChoice?: "kick" | "receive" | null;
  inducementsHome?: unknown;
  inducementsAway?: unknown;
  prayersHome?: unknown;
  prayersAway?: unknown;
  /**
   * Journaliers — poste de lineman choisi (slug) pour TOUS les journaliers
   * du cote, null = defaut. Forme historique, conservee pour les clients
   * qui ne connaissent pas le choix par rang.
   */
  journeymenChoiceHome?: string | null;
  journeymenChoiceAway?: string | null;
  /**
   * Journaliers — poste de CHAQUE journalier, par rang (`[i]` = journalier
   * `i`). `null` sur un rang = repli sur le choix global puis sur le
   * lineman de base. Prioritaire sur `journeymenChoiceHome/Away`.
   */
  journeymenChoicesHome?: readonly (string | null)[] | null;
  journeymenChoicesAway?: readonly (string | null)[] | null;
}

/** Met a jour les infos d'avant-match. */
export async function updatePreMatch(input: {
  pairingId: string;
  userId: string;
  payload: PreMatchPayload;
  requireVersion?: boolean;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const commissioner = await isCommissioner(ctx, input.userId);
  if (!coachSide(ctx, input.userId) && !commissioner) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    ensureEditable(sheet.status);
    requireSheetVersion(input.payload, input.requireVersion);

    // Les anciens clients sans version renvoient aussi la liste adverse périmée.
    const sides = input.payload.base || input.payload.contentRevision !== undefined
      ? (["home", "away"] as const)
      : writableInducementSides({
          commissioner,
          ownsHome: input.userId === ctx.homeOwnerId,
          ownsAway: input.userId === ctx.awayOwnerId,
        });
    checkContentRevision(input.payload.contentRevision, sheet.contentRevision);
    const p = restrictInducementPayload(
      checkedSheetPatch(input.payload, sheet, sides, preMatchGroups),
      sides,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = {};
    const sheetColumns = sheet as SheetJourneymenColumns;

    // Équipes live + postes lus en base, chargés au plus une fois (journaliers
    // ET budget de coups de pouce en ont besoin).
    let loaded: {
      teams: Awaited<ReturnType<typeof loadSheetTeams>>;
      positions: Awaited<ReturnType<typeof loadJourneymanPositions>>;
    } | null = null;
    const loadTeamsAndPositions = async () => {
      if (!loaded) {
        const teams = await loadSheetTeams(ctx);
        loaded = { teams, positions: await loadJourneymanPositions(teams) };
      }
      return loaded;
    };

    // Journaliers : postes de lineman choisis. La colonne porte les deux
    // formes — `{ position }` (choix global, historique) et `{ positions }`
    // (choix par rang). Un PATCH qui ne touche qu'une des deux PRESERVE
    // l'autre : sans ca, choisir le poste du 2e journalier effacerait le
    // choix global deja pose (et inversement).
    const mergeJourneymenChoice = (
      current: unknown,
      position: string | null | undefined,
      positions: readonly (string | null)[] | null | undefined,
    ): { position?: string; positions?: (string | null)[] } | null => {
      const previous = parseJourneymenChoices(current);
      const nextPosition = position !== undefined ? position : previous.position;
      const nextPositions =
        positions !== undefined ? (positions ?? []) : previous.positions;
      const merged: { position?: string; positions?: (string | null)[] } = {};
      if (nextPosition) merged.position = nextPosition;
      if (nextPositions.some((slug) => slug !== null)) {
        merged.positions = [...nextPositions];
      }
      return Object.keys(merged).length > 0 ? merged : null;
    };
    // Le gel bake les journaliers (poste, stats, compétences) ET leur valeur
    // dans la VEA figée : un changement de poste doit RE-GELER le côté, sinon
    // ni la VEA affichée et budgétée ni le roster « version du match » ne
    // suivent le choix — seuls les pickers d'évènements le faisaient.
    const rebakeSide = async (
      side: "home" | "away",
      previousChoice: unknown,
      nextChoice: unknown,
    ): Promise<void> => {
      const frozenRaw =
        side === "home"
          ? sheetColumns.rosterSnapshotHome
          : sheetColumns.rosterSnapshotAway;
      // Pas de gel complet : les journaliers sont dérivés en live à la lecture.
      if (!frozenRaw || isHeaderOnlySnapshot(frozenRaw)) return;
      const { teams, positions } = await loadTeamsAndPositions();
      const team = side === "home" ? teams.home : teams.away;
      if (!team) return;
      const derive = (choiceRaw: unknown): SheetJourneyman[] =>
        deriveSideJourneymen(
          team,
          side,
          {
            rosterSnapshotHome: sheetColumns.rosterSnapshotHome,
            rosterSnapshotAway: sheetColumns.rosterSnapshotAway,
            journeymenHome: side === "home" ? choiceRaw : undefined,
            journeymenAway: side === "away" ? choiceRaw : undefined,
          },
          side === "home" ? positions.home : positions.away,
        );
      const json = rebakeFrozenJourneymen({
        raw: frozenRaw,
        previous: derive(previousChoice),
        next: derive(nextChoice),
        // Postes du roster : relisent ce qui est réellement BAKÉ quand le
        // snapshot ne porte pas encore `journeymenValue`.
        roster: team.roster,
        ruleset: team.ruleset,
        positions: side === "home" ? positions.home : positions.away,
      });
      if (json) {
        data[side === "home" ? "rosterSnapshotHome" : "rosterSnapshotAway"] =
          json;
      }
    };
    if (
      p.journeymenChoiceHome !== undefined ||
      p.journeymenChoicesHome !== undefined
    ) {
      data.journeymenHome = mergeJourneymenChoice(
        sheetColumns.journeymenHome,
        p.journeymenChoiceHome,
        p.journeymenChoicesHome,
      );
      await rebakeSide("home", sheetColumns.journeymenHome, data.journeymenHome);
    }
    if (
      p.journeymenChoiceAway !== undefined ||
      p.journeymenChoicesAway !== undefined
    ) {
      data.journeymenAway = mergeJourneymenChoice(
        sheetColumns.journeymenAway,
        p.journeymenChoiceAway,
        p.journeymenChoicesAway,
      );
      await rebakeSide("away", sheetColumns.journeymenAway, data.journeymenAway);
    }

    // Coups de pouce : on borne la depense au budget officiel (petty cash +
    // tresorerie). Le petty cash depend des 2 CTV -> on charge les equipes et
    // calcule le budget une seule fois si une selection est presente. Les
    // CTV/tresoreries sont figees au debut du match si le roster l'est deja —
    // sur l'état RE-FIGÉ par ce même PATCH le cas échéant.
    const savedSpend = sheetInducementSpend(sheet as SheetInducementColumns);
    const affectsBudget =
      p.inducementsHome !== undefined || p.inducementsAway !== undefined ||
      ((data.journeymenHome !== undefined || data.journeymenAway !== undefined) &&
        (savedSpend.home > 0 || savedSpend.away > 0));
    if (affectsBudget) {
      // Coupe en `build` (coups de pouce achetés à la création) ou `none` :
      // l'avant-match ne vend rien. Une liste VIDE n'est pas une sélection —
      // un client qui renvoie l'avant-match entier ne doit pas être refusé.
      const hasSelection = (raw: unknown): boolean =>
        Array.isArray(raw) ? raw.length > 0 : raw !== undefined && raw !== null;
      if (
        ctx.rules.inducementMode !== "match" &&
        (hasSelection(p.inducementsHome) || hasSelection(p.inducementsAway))
      ) {
        throw new MatchSheetError(
          "inducements_locked",
          ctx.rules.inducementMode === "build"
            ? "Cette coupe vend ses coups de pouce à la création des équipes : aucun achat d'avant-match."
            : "Cette coupe se joue sans coups de pouce.",
        );
      }
      const { teams: teamsLive, positions: journeymanPositions } =
        await loadTeamsAndPositions();
      const snapForBudget: SheetJourneymenColumns = {
        rosterSnapshotHome:
          data.rosterSnapshotHome ?? sheetColumns.rosterSnapshotHome,
        rosterSnapshotAway:
          data.rosterSnapshotAway ?? sheetColumns.rosterSnapshotAway,
        journeymenHome:
          data.journeymenHome !== undefined
            ? data.journeymenHome
            : sheetColumns.journeymenHome,
        journeymenAway:
          data.journeymenAway !== undefined
            ? data.journeymenAway
            : sheetColumns.journeymenAway,
      };
      // CTV du match = valeurs figées (ou live) + journaliers si la feuille
      // n'est pas encore figée (les snapshots portent déjà les journaliers).
      const teams = {
        home: withJourneymenValue(
          withFrozenTeamValues(teamsLive.home, snapForBudget.rosterSnapshotHome),
          "home",
          snapForBudget,
          journeymanPositions.home,
        ),
        away: withJourneymenValue(
          withFrozenTeamValues(teamsLive.away, snapForBudget.rosterSnapshotAway),
          "away",
          snapForBudget,
          journeymanPositions.away,
        ),
      };
      // A55 — le budget de l'underdog inclut la dépense adverse : on évalue
      // les deux sélections (payload prioritaire, sinon valeur déjà stockée).
      const { list: inducementList, pack } = await loadLeagueInducementRules(input.pairingId);
      const { budget, inducements } = await buildMatchSheetReference(
        teams,
        inducementList,
        sheetInducementSpend(sheet as SheetInducementColumns, p),
        pack,
        new Set(),
        { kind: ctx.kind === "friendly" ? "cup" : ctx.kind, inducementMode: ctx.rules.inducementMode },
      );
      // FR17 — enforcement à la soumission : aucun coup de pouce hors allowlist
      // ligue. Les Star Players (slug "star_player") sont exemptés (ils
      // dépendent des rosters / règles régionales, pas de l'allowlist).
      // Liste RÉSOLUE de la compétition : en ligue, celle du règlement bornée
      // par l'allowlist ; en coupe, celle du commissaire (ajouts compris).
      assertQuantities(p.inducementsHome, inducements.home);
      assertQuantities(p.inducementsAway, inducements.away);
      assertInducementsAllowed(
        p.inducementsHome,
        inducementList.allowed,
        "domicile",
      );
      assertInducementsAllowed(
        p.inducementsAway,
        inducementList.allowed,
        "extérieur",
      );
      // Coupe : un Star Player du roster d'inscription joue déjà la rencontre.
      // L'engager aussi en avant-match le ferait payer deux fois pour un seul
      // joueur sur le terrain.
      const competitionKind = sheetCompetitionKind(sheet as SheetSyntheticColumns);
      assertStarsNotRegistered(
        p.inducementsHome,
        registeredStarPlayerSlugs({
          frozenSnapshot: snapForBudget.rosterSnapshotHome,
          competitionKind,
        }),
        "domicile",
      );
      assertStarsNotRegistered(
        p.inducementsAway,
        registeredStarPlayerSlugs({
          frozenSnapshot: snapForBudget.rosterSnapshotAway,
          competitionKind,
        }),
        "extérieur",
      );
      assertInducementBudget(sheetInducementSpend(sheet as SheetInducementColumns, p), budget);
    }

    if (p.weatherTable !== undefined) data.weatherTable = p.weatherTable;
    if (p.weather !== undefined) data.weather = p.weather;
    if (p.forfeitSide !== undefined) {
      if (p.forfeitSide) requireFinishedImport(sheet);
      data.forfeitSide = p.forfeitSide;
    }
    if (p.tossWinner !== undefined) data.tossWinner = p.tossWinner;
    if (p.tossChoice !== undefined) data.tossChoice = p.tossChoice;
    if (p.popularityHome !== undefined) data.popularityHome = p.popularityHome;
    if (p.popularityAway !== undefined) data.popularityAway = p.popularityAway;
    // A63 — gains auto : (pop dom + pop ext) × 10k / 2 + 10k par TD de
    // l'equipe. La popularite change ici, les TD via les events : on
    // recalcule les deux gains avec l'etat courant (override manuel
    // toujours possible cote post-match).
    if (p.popularityHome !== undefined || p.popularityAway !== undefined) {
      const events = ((await prisma.leagueMatchEvent.findMany({
        where: { matchSheetId: sheet.id },
        orderBy: { occurredAt: "asc" },
      })) ?? []) as MatchEventInput[];
      const summary = summarizeMatchSheet(events);
      const stalled = computeStalledTeams(events);
      const winnings = computeMatchWinnings({
        popularityHome:
          p.popularityHome !== undefined
            ? p.popularityHome
            : ((sheet as { popularityHome?: number | null }).popularityHome ??
              null),
        popularityAway:
          p.popularityAway !== undefined
            ? p.popularityAway
            : ((sheet as { popularityAway?: number | null }).popularityAway ??
              null),
        scoreHome: summary.scoreHome,
        scoreAway: summary.scoreAway,
        stalledHome: stalled.home,
        stalledAway: stalled.away,
      });
      data.winningsHome = winnings.home;
      data.winningsAway = winnings.away;
    }
    if (p.inducementsHome !== undefined)
      data.inducementsHome = p.inducementsHome ?? [];
    if (p.inducementsAway !== undefined)
      data.inducementsAway = p.inducementsAway ?? [];
    // Ordre d'achat : un côté qui MODIFIE sa liste n'a plus « fini ses
    // achats » — l'outsider doit pouvoir s'y fier. Renvoyer la même liste ne
    // retire rien.
    const storedInducements = sheet as SheetInducementColumns;
    if (
      p.inducementsHome !== undefined &&
      inducementListChanged(storedInducements.inducementsHome, p.inducementsHome)
    ) {
      data.inducementsDoneHomeAt = null;
    }
    if (
      p.inducementsAway !== undefined &&
      inducementListChanged(storedInducements.inducementsAway, p.inducementsAway)
    ) {
      data.inducementsDoneAwayAt = null;
    }
    if (p.prayersHome !== undefined)
      data.prayersHome = p.prayersHome ?? [];
    if (p.prayersAway !== undefined)
      data.prayersAway = p.prayersAway ?? [];
    const changedSides = Object.keys(p).filter((key) => key !== "base").map(patchSide);
    if (Object.keys(data).length === 0) return sheet;
    return prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: { ...data, ...contentChange(sheet, changedSides) },
    });
  });
}

/**
 * Ordre d'achat des coups de pouce — « J'ai fini mes achats » (ou son
 * retrait, `done: false`). Coach participant ou commissaire, feuille non
 * validée. Un coach qui possède les deux équipes désigne le côté ; un coach
 * d'un seul côté peut l'omettre. Aucun verrou : la confirmation ne sert
 * qu'à dire à l'outsider que son budget est définitif.
 */
export async function setInducementsDone(input: {
  pairingId: string;
  userId: string;
  side?: CoachSide;
  done: boolean;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const commissioner = await isCommissioner(ctx, input.userId);
  const owned = ownedSides(ctx, input.userId);
  if (owned.length === 0 && !commissioner) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  const side =
    input.side ?? (owned.length === 1 && !commissioner ? owned[0] : null);
  if (!side) {
    throw new MatchSheetError(
      "side_required",
      "Précisez le côté (domicile ou extérieur) concerné.",
    );
  }
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    ensureEditable(sheet.status);
    const at = input.done ? new Date() : null;
    return prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data:
        side === "home"
          ? { inducementsDoneHomeAt: at }
          : { inducementsDoneAwayAt: at },
    });
  });
}

/**
 * Haine (X) — retient le Mot-clé haï pour un joueur blessé de la feuille.
 *
 * Le CHOIX est stocké, le candidat reste DÉRIVÉ : on revalide donc l'entrée
 * contre les candidats du moment (l'auteur de la sortie a pu être corrigé
 * depuis). `keyword: null` retire le choix — retour au premier mot-clé.
 *
 * Les choix sont fusionnés avec les
 * choix déjà posés — écraser la colonne effacerait celui de l'adversaire.
 */
export async function updateHateChoices(input: {
  pairingId: string;
  userId: string;
  choices: ReadonlyArray<{ victimPlayerId: string; keyword: string | null }>;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = coachSide(ctx, input.userId);
  const commissioner = await isCommissioner(ctx, input.userId);
  if (!side && !commissioner) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    ensureEditable(sheet.status);

    const { hateCandidates } = await getMatchSheet({
      pairingId: input.pairingId,
      userId: input.userId,
    });
    const byVictim = new Map(hateCandidates.map((c) => [c.victimPlayerId, c]));

    for (const entry of input.choices) {
      const candidate = byVictim.get(entry.victimPlayerId);
      if (!candidate) {
        throw new MatchSheetError(
          "hate_invalid_candidate",
          `Le joueur ${entry.victimPlayerId} n'est pas candidat au jet de Haine sur cette feuille`,
        );
      }
      if (entry.keyword === null) continue;
      const known = candidate.keywords.some(
        (k) => normalizeKeyword(k) === normalizeKeyword(entry.keyword as string),
      );
      if (!known) {
        throw new MatchSheetError(
          "hate_invalid_keyword",
          `« ${entry.keyword} » n'est pas un Mot-cle de l'adversaire qui a blesse ce joueur`,
        );
      }
    }

    const merged = mergeHateChoices({
      current: parseHateChoices((sheet as { hateChoices?: unknown }).hateChoices),
      incoming: input.choices,
      allowedVictimIds: new Set(byVictim.keys()),
    });
    return prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      // Chaine JSON : compatible colonne Json (PG) et miroir SQLite.
      data: {
        hateChoices: merged.length > 0 ? JSON.stringify(merged) : null,
        ...contentChange(sheet, input.choices.map(({ victimPlayerId }) => byVictim.get(victimPlayerId)!.side)),
      },
    });
  });
}

/**
 * Maitres de la Non-vie — le coach RELEVE un mort (ou y renonce).
 *
 * `victimId` designe l'adversaire tue a relever (`null` = annuler le
 * releve) ; `position` le Trois-quart choisi quand la fiche en offre
 * plusieurs (Morts-Vivants : Zombie ou Squelette), defaut = Trois-quart de
 * base. Le serveur verifie : une regle de releve du cote (Maitres de la
 * Non-vie lue base d'abord, ou un porteur du Trait Contagieux),
 * l'eligibilite du mort selon la regle et le poste. Une fois par
 * match : la feuille ne stocke qu'UN choix par cote — un second releve le
 * remplace.
 *
 * Le Trois-quart releve n'est pas persiste ici : il est DERIVE a chaque
 * lecture (`raiseDeadSideView`), et embauche a la validation si le coach le
 * recrute (achat `raised_dead`) — gratuitement ou au prix du poste selon la
 * regle qui l'a fait naitre.
 */
export async function updateRaisedDead(input: {
  pairingId: string;
  userId: string;
  side: "home" | "away";
  victimId: string | null;
  position?: string | null;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = coachSide(ctx, input.userId);
  const commissioner = await isCommissioner(ctx, input.userId);
  if (!side && !commissioner) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    ensureEditable(sheet.status);

    const teams = await loadSheetTeams(ctx);
    const team = input.side === "home" ? teams.home : teams.away;
    const positions = await loadJourneymanPositions(teams);
    const raise = team
      ? await sideRaiseSources(
          team,
          input.side,
          sheet as SheetSyntheticColumns,
          input.side === "home" ? positions.home : positions.away,
        )
      : null;
    if (!team || !raise || raise.sources.length === 0) {
      throw new MatchSheetError(
        "raise_dead_not_allowed",
        `${team?.name ?? "Cette equipe"} n'a ni la regle speciale Maitres de la Non-vie ni de joueur Contagieux`,
      );
    }
    const column = input.side === "home" ? "raisedDeadHome" : "raisedDeadAway";
    if (input.victimId === null) {
      return prisma.leagueMatchSheet.update({
        where: { id: sheet.id },
        data: { [column]: null, ...contentChange(sheet, [input.side]) },
      });
    }

    const events = ((await prisma.leagueMatchEvent.findMany({
      where: { matchSheetId: sheet.id },
      orderBy: { occurredAt: "asc" },
    })) ?? []) as MatchEventInput[];
    const view = await raiseDeadSideView({
      side: input.side,
      team,
      opponent: input.side === "home" ? teams.away : teams.home,
      sheet: sheet as SheetSyntheticColumns,
      summary: summarizeMatchSheet(events),
      positions,
      raise,
    });
    const victim = view.victims.find((v) => v.id === input.victimId);
    if (!victim) {
      throw new MatchSheetError(
        "raise_dead_invalid_victim",
        `Le joueur ${input.victimId} n'est pas un adversaire tue relevable (resultat Mort consigne ; Maitres de la Non-vie : Force 4 ou moins, sans Minus ; Contagieux : tue sur un blocage d'un porteur du Trait, ni Gros Bras, ni Decomposition, ni Regeneration, ni Minus)`,
      );
    }
    const position = input.position ?? null;
    if (position && !view.positions.some((o) => o.slug === position)) {
      throw new MatchSheetError(
        "raise_dead_invalid_position",
        `${position} n'est pas un Trois-quart de la fiche ${team.raceName}`,
      );
    }
    const choice: RaisedDeadChoice = { victimId: victim.id, position };
    return prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: { [column]: choice, ...contentChange(sheet, [input.side]) },
    });
  });
}

export interface PostMatchPayload extends SheetPatchVersion {
  motmHome?: string | null;
  motmAway?: string | null;
  sppBonusHome?: ReadonlyArray<{ playerId: string; spp: number }>;
  sppBonusAway?: ReadonlyArray<{ playerId: string; spp: number }>;
  firedPlayerIdsHome?: readonly string[];
  firedPlayerIdsAway?: readonly string[];
  /** Override manuel du gain de tresorerie (prioritaire sur l'auto). */
  winningsHomeManual?: number | null;
  winningsAwayManual?: number | null;
  /** Variation de fans devoues (-1/0/+1 typiquement, clampe a la validation). */
  dedicatedFansDeltaHome?: number | null;
  dedicatedFansDeltaAway?: number | null;
  /** Bonus au classement (points) accorde par le commissaire. */
  rankingBonusHome?: number | null;
  rankingBonusAway?: number | null;
  /** SPP bonus "Nuffle" par joueur : [{ playerId, spp }]. */
  sppBonus?: unknown;
  /** Erreurs couteuses : [{ playerId?, cost, reason }]. */
  costlyErrorsHome?: unknown;
  costlyErrorsAway?: unknown;
  /** Achats post-match : [{ kind, name, cost }]. */
  purchasesHome?: unknown;
  purchasesAway?: unknown;
  /** Joueurs du match (MVP) : [playerId]. */
  motmPlayerIds?: readonly string[];
  /** Licenciements de fin de match : [teamPlayerId]. */
  firedPlayerIds?: readonly string[] | null;
  /**
   * Évolutions stagées par coach (appliquées aux rosters uniquement à
   * la validation commissaire). Un coach ne peut saisir que son côté.
   */
  advancementsHome?: readonly StagedAdvancement[] | null;
  advancementsAway?: readonly StagedAdvancement[] | null;
}

type PlayerSides = ReadonlyMap<string, CoachSide>;
const postMatchPlayerLists = [
  { column: "motmPlayerIds", home: "motmHome", away: "motmAway", single: true },
  { column: "sppBonus", home: "sppBonusHome", away: "sppBonusAway", single: false },
  { column: "firedPlayerIds", home: "firedPlayerIdsHome", away: "firedPlayerIdsAway", single: false },
] as const;

async function postMatchPlayerSides(
  ctx: PairingContext,
  sheet: SheetJourneymenColumns,
  payload: PostMatchPayload,
): Promise<PlayerSides> {
  const sides = new Map<string, CoachSide>();
  if (!postMatchPlayerLists.some((list) =>
    payload[list.home] !== undefined || payload[list.away] !== undefined ||
    (payload.contentRevision !== undefined && payload[list.column] !== undefined),
  )) {
    return sides;
  }
  if (!payload.base && payload.contentRevision === undefined) {
    throw new MatchSheetError("sheet_reload_required", "Rechargez la feuille avant de reprendre la saisie");
  }
  const teams = await loadSheetTeams(ctx);
  for (const side of ["home", "away"] as const) {
    const snapshot = side === "home" ? sheet.rosterSnapshotHome : sheet.rosterSnapshotAway;
    for (const player of teams[side]?.players ?? []) sides.set(player.id, side);
    for (const id of snapshotPlayers(snapshot).keys()) sides.set(id, side);
  }
  return sides;
}

function expandPostMatchFields(
  payload: PostMatchPayload,
  sheet: Record<string, unknown>,
  players: PlayerSides,
) {
  const current = { ...sheet };
  type Entry = string | { playerId: string; spp: number };
  const playerSide = (entry: Entry) => {
    const id = typeof entry === "string" ? entry : entry.playerId;
    return players.get(id) ?? syntheticSheetPlayerSide(id);
  };
  const lists = postMatchPlayerLists.flatMap((list) => {
    if (payload[list.home] === undefined && payload[list.away] === undefined) return [];
    if (payload[list.column] !== undefined) {
      throw new MatchSheetError("sheet_reload_required", "Rechargez la feuille avant de reprendre la saisie");
    }
    const stored = parseJsonArray<Entry>(sheet[list.column]);
    for (const side of ["home", "away"] as const) {
      const entries = stored.filter((entry) => playerSide(entry) === side);
      current[list[side]] = list.single ? entries[0] ?? null : entries;
    }
    return [{ ...list, stored }];
  });
  return {
    current,
    apply(patch: PostMatchPayload) {
      const data: Record<string, Entry[]> = {};
      for (const list of lists) {
        let next = list.stored;
        for (const side of ["home", "away"] as const) {
          const value = patch[list[side]];
          if (value === undefined) continue;
          const entries = typeof value === "string" ? [value] : value ?? [];
          if (entries.some((entry) => playerSide(entry) !== side)) {
            throw new MatchSheetError("forbidden", "Le joueur doit appartenir à l’équipe concernée");
          }
          next = [...next.filter((entry) => playerSide(entry) !== side), ...entries];
          data[list.column] = next;
        }
      }
      return data;
    },
  };
}

/**
 * Polish — Met a jour les infos d'apres-match (override tresorerie,
 * fans, erreurs couteuses, achats, MVP). Coachs + commissaire, avant
 * validation.
 */
export async function updatePostMatch(input: {
  pairingId: string;
  userId: string;
  payload: PostMatchPayload;
  requireVersion?: boolean;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = coachSide(ctx, input.userId);
  const commissioner = await isCommissioner(ctx, input.userId);
  if (!side && !commissioner) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    ensureEditable(sheet.status);

    const { payload } = input;
    requireSheetVersion(payload, input.requireVersion);
    checkContentRevision(payload.contentRevision, sheet.contentRevision);
    if (payload.base && postMatchPlayerLists.some((list) => payload[list.column] !== undefined)) {
      throw new MatchSheetError("sheet_reload_required", "Rechargez la feuille avant de reprendre la saisie");
    }
    const sides = ["home", "away"] as const;
    const players = await postMatchPlayerSides(ctx, sheet, payload);
    const scoped = expandPostMatchFields(payload, sheet, players);
    const p = checkedSheetPatch(payload, scoped.current, sides);

    if (
      !commissioner &&
      (p.rankingBonusHome !== undefined || p.rankingBonusAway !== undefined)
    ) {
      throw new MatchSheetError(
        "forbidden",
        "Seul le commissaire peut modifier le bonus au classement",
      );
    }

    // Évolutions stagées : chaque coach ne saisit QUE son côté (le
    // commissaire peut corriger les deux) et chaque playerId doit
    // appartenir à l'équipe du côté visé.
    if (p.advancementsHome !== undefined || p.advancementsAway !== undefined) {
      if (
        p.advancementsHome !== undefined &&
        !commissioner &&
        !ownsSide(ctx, input.userId, "home")
      ) {
        throw new MatchSheetError(
          "advancement_wrong_side",
          "Chaque coach ne peut saisir que les évolutions de sa propre équipe",
        );
      }
      if (
        p.advancementsAway !== undefined &&
        !commissioner &&
        !ownsSide(ctx, input.userId, "away")
      ) {
        throw new MatchSheetError(
          "advancement_wrong_side",
          "Chaque coach ne peut saisir que les évolutions de sa propre équipe",
        );
      }
      const teams = await loadSheetTeams(ctx);
      // Un JOURNALIER joue le match et peut prendre une évolution à l'étape 3
      // (matérialisée s'il est recruté) : il appartient au côté qui l'aligne,
      // sans avoir de ligne TeamPlayer. On le reconnaît par la même
      // dérivation que celle qui l'affiche sur la feuille — sinon l'API
      // refusait « Joueur journeyman-away-1 hors de l'équipe extérieur ».
      // Meme regle pour le mort RELEVE (Maitres de la Non-vie) : il joue le
      // match, peut evoluer a l'etape 3 (materialise s'il est recrute), et
      // n'existe que sur la feuille — sa derivation fait foi.
      const stagesSynthetic = [
        ...(p.advancementsHome ?? []),
        ...(p.advancementsAway ?? []),
      ].some((e) => isJourneymanId(e.playerId) || isRaisedDeadId(e.playerId));
      const journeymanPositions = stagesSynthetic
        ? await loadJourneymanPositions(teams)
        : { home: null, away: null };
      const sheetColumns = sheet as SheetSyntheticColumns & { id: string };
      const assertOwnership = async (
        entries: readonly StagedAdvancement[] | null | undefined,
        team: MatchSheetTeam | null,
        side: "home" | "away",
        label: string,
      ): Promise<void> => {
        if (!entries || entries.length === 0) return;
        const ids = new Set((team?.players ?? []).map((pl) => pl.id));
        if (team && stagesSynthetic) {
          for (const j of deriveSideJourneymen(
            team,
            side,
            sheetColumns,
            side === "home" ? journeymanPositions.home : journeymanPositions.away,
          )) {
            ids.add(j.id);
          }
          if (entries.some((e) => isRaisedDeadId(e.playerId))) {
            const raised = await loadSideRaisedDead({
              side,
              teams,
              sheet: sheetColumns,
              positions: journeymanPositions,
            });
            if (raised) ids.add(raised.id);
          }
        }
        for (const e of entries) {
          if (!ids.has(e.playerId)) {
            throw new MatchSheetError(
              "advancement_invalid_player",
              `Joueur ${e.playerId} hors de l'équipe ${label}`,
            );
          }
        }
      };
      await assertOwnership(p.advancementsHome, teams.home, "home", "domicile");
      await assertOwnership(p.advancementsAway, teams.away, "away", "extérieur");
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data: any = {};
    if (p.winningsHomeManual !== undefined)
      data.winningsHomeManual = p.winningsHomeManual;
    if (p.winningsAwayManual !== undefined)
      data.winningsAwayManual = p.winningsAwayManual;
    if (p.dedicatedFansDeltaHome !== undefined)
      data.dedicatedFansDeltaHome = p.dedicatedFansDeltaHome;
    if (p.dedicatedFansDeltaAway !== undefined)
      data.dedicatedFansDeltaAway = p.dedicatedFansDeltaAway;
    if (p.rankingBonusHome !== undefined)
      data.rankingBonusHome = p.rankingBonusHome;
    if (p.rankingBonusAway !== undefined)
      data.rankingBonusAway = p.rankingBonusAway;
    if (p.sppBonus !== undefined) data.sppBonus = p.sppBonus ?? [];
    if (p.costlyErrorsHome !== undefined)
      data.costlyErrorsHome = p.costlyErrorsHome ?? [];
    if (p.costlyErrorsAway !== undefined)
      data.costlyErrorsAway = p.costlyErrorsAway ?? [];
    if (p.purchasesHome !== undefined)
      data.purchasesHome = p.purchasesHome ?? [];
    if (p.purchasesAway !== undefined)
      data.purchasesAway = p.purchasesAway ?? [];
    if (p.motmPlayerIds !== undefined) data.motmPlayerIds = [...p.motmPlayerIds];
    if (p.firedPlayerIds !== undefined)
      data.firedPlayerIds = [...(p.firedPlayerIds ?? [])];
    if (p.advancementsHome !== undefined)
      data.advancementsHome = [...(p.advancementsHome ?? [])];
    if (p.advancementsAway !== undefined)
      data.advancementsAway = [...(p.advancementsAway ?? [])];

    Object.assign(data, scoped.apply(p));
    if (!commissioner && payload.contentRevision !== undefined) {
      for (const { column } of postMatchPlayerLists) {
        if (p[column] === undefined) continue;
        const sideOf = (entry: string | { playerId: string }) => {
          const id = typeof entry === "string" ? entry : entry.playerId;
          return players.get(id) ?? syntheticSheetPlayerSide(id);
        };
        const playerSideIsWritable = (entry: string | { playerId: string }) => {
          const side = sideOf(entry);
          return side !== null && side !== undefined && sides.includes(side);
        };
        const incoming = parseJsonArray<string | { playerId: string }>(p[column]);
        if (incoming.some((entry) => !playerSideIsWritable(entry))) {
          throw new MatchSheetError("forbidden", "Vous ne pouvez modifier que les données de votre équipe");
        }
        data[column] = [
          ...parseJsonArray<string | { playerId: string }>(sheet[column]).filter((entry) => !playerSideIsWritable(entry)),
          ...incoming,
        ];
      }
    }
    if (Object.keys(data).length === 0) return sheet;
    return prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: {
        ...data,
        ...contentChange(sheet, Object.keys(p).filter((key) => key !== "base").map(patchSide)),
      },
    });
  });
}

/**
 * Tirage « Compétence Principale au hasard » (livre p.121) pour un
 * JOURNALIER de la feuille : catégorie choisie → 2 candidats, le coach en
 * garde une et la stage comme une évolution `random-primary`.
 *
 * Un journalier n'a pas de ligne TeamPlayer : l'endpoint d'équipe
 * (`/team/:teamId/players/:playerId/advancement/roll-random-primary`) ne
 * peut pas le servir. Même contrat que lui — tirage AUTORITAIRE côté
 * serveur et DÉTERMINISTE (seed = feuille + journalier + poste + catégorie,
 * cf. `journeymanRandomPrimarySeed`), catégorie limitée aux Principales du
 * poste, compétences déjà possédées exclues, pool filtré en base. La
 * validation re-dérive les deux candidats et refuse une compétence qui n'en
 * fait pas partie : impossible de s'offrir n'importe quelle Principale au
 * tarif du hasard.
 */
export async function rollJourneymanRandomPrimary(input: {
  pairingId: string;
  userId: string;
  journeymanId: string;
  category: string;
}): Promise<{
  rolled: true;
  category: RandomSkillCategoryCode;
  candidates: string[];
}> {
  const ctx = await loadPairingContext(input.pairingId);
  const side = coachSide(ctx, input.userId);
  const commissioner = await isCommissioner(ctx, input.userId);
  if (!side && !commissioner) {
    throw new MatchSheetError("forbidden", "Action reservee aux participants");
  }
  // Le mort RELEVE (Maitres de la Non-vie) tire par le meme chemin : lui
  // non plus n'a pas de ligne TeamPlayer.
  const journeymanSideOf =
    journeymanSide(input.journeymanId) ?? raisedDeadSide(input.journeymanId);
  if (!journeymanSideOf) {
    throw new MatchSheetError(
      "journeyman_not_found",
      `Journalier ${input.journeymanId} inconnu de cette feuille`,
    );
  }
  if (!commissioner && !ownsSide(ctx, input.userId, journeymanSideOf)) {
    throw new MatchSheetError(
      "advancement_wrong_side",
      "Chaque coach ne tire que pour les journaliers de sa propre équipe",
    );
  }
  if (!isRandomSkillCategory(input.category)) {
    throw new MatchSheetError(
      "invalid_category",
      `Catégorie de compétence inconnue : ${input.category}`,
    );
  }
  const category: RandomSkillCategoryCode = input.category;
  const sheet = await loadSheetOrThrow(ctx);
  ensureEditable(sheet.status);

  const teams = await loadSheetTeams(ctx);
  const team = journeymanSideOf === "home" ? teams.home : teams.away;
  const positions = team
    ? await journeymanPositionsFor(team.roster, team.ruleset)
    : null;
  const journeyman: SheetJourneyman | null | undefined = !team
    ? undefined
    : isRaisedDeadId(input.journeymanId)
      ? await loadSideRaisedDead({
          side: journeymanSideOf,
          teams,
          sheet: sheet as SheetSyntheticColumns & { id: string },
          positions: {
            home: journeymanSideOf === "home" ? positions : null,
            away: journeymanSideOf === "away" ? positions : null,
          },
        })
      : deriveSideJourneymen(
          team,
          journeymanSideOf,
          sheet as SheetJourneymenColumns,
          positions,
        ).find((j) => j.id === input.journeymanId);
  if (!team || !journeyman) {
    throw new MatchSheetError(
      "journeyman_not_found",
      `Journalier ${input.journeymanId} inconnu de cette feuille`,
    );
  }

  // La catégorie doit être Principale pour le poste du journalier — quand
  // l'accès est renseigné (Saison 3) ; sinon rien n'est imposé, comme pour
  // un joueur du roster.
  const access = journeymanSkillAccess(journeyman.position, positions);
  if (access.primary != null && !parseAccessCsv(access.primary).has(category)) {
    throw new MatchSheetError(
      "category_not_primary",
      `La catégorie ${category} n'est pas Principale pour ${journeyman.positionName}`,
    );
  }

  const candidates = rollRandomPrimaryCandidates({
    category,
    ownedSlugs: splitSkillCsv(journeyman.skills),
    seed: journeymanRandomPrimarySeed(sheet.id, journeyman, category),
    // Même pool (filtré en base) que le tirage d'équipe et que la
    // vérification à la validation.
    ...(await resolveRandomPrimaryDraw(
      category,
      team.ruleset,
      splitSkillCsv(journeyman.skills),
    )),
  });
  if (candidates.length === 0) {
    throw new MatchSheetError(
      "no_candidates",
      "Aucune compétence tirable dans cette catégorie pour ce journalier",
    );
  }
  return { rolled: true, category, candidates };
}

/**
 * Côté pour lequel un coach agit (cf. `resolveActingSide`), ou l'erreur
 * typée correspondante : 403 hors participant / côté d'autrui, 400 quand un
 * double propriétaire omet le côté.
 */
function actingSideOrThrow(
  ctx: PairingContext,
  userId: string,
  requested: CoachSide | undefined,
  messages: Record<"not_a_participant" | "side_required" | "forbidden", string>,
): CoachSide {
  const out = resolveActingSide(ownedSides(ctx, userId), requested);
  if (!out.ok) throw new MatchSheetError(out.code, messages[out.code]);
  return out.side;
}

function submissionStatus(home: unknown, away: unknown): MatchSheetStatus {
  if (home && away) return "both_submitted";
  if (home) return "submitted_home";
  if (away) return "submitted_away";
  return "draft";
}

/**
 * Un coach valide sa saisie. Met a jour `submittedByHomeAt/AwayAt` et
 * transitionne le status. Quand les 2 ont valide -> `both_submitted`
 * (le commissaire sera notifie en G.H/Lot H).
 */
export async function submitByCoach(input: {
  pairingId: string;
  userId: string;
  /**
   * Côté soumis. Obligatoire pour un coach qui possède les DEUX équipes
   * (il soumet chaque côté à son tour) ; sinon déduit, et refusé s'il ne
   * désigne pas l'équipe du coach.
   */
  side?: CoachSide;
  contentRevision?: number;
  requireVersion?: boolean;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = actingSideOrThrow(ctx, input.userId, input.side, {
    not_a_participant: "Seuls les 2 coachs peuvent soumettre leur saisie",
    side_required:
      "Vous possédez les deux équipes : précisez le côté que vous soumettez.",
    forbidden: "Vous ne pouvez soumettre que le côté de votre équipe.",
  });
  const { updated, notify } = await withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    requireFinishedImport(sheet);
    ensureEditable(sheet.status);
    requireSheetVersion(input, input.requireVersion);
    checkContentRevision(input.contentRevision, sheet.contentRevision);
    const home = sheet.submittedByHomeAt ?? (side === "home" ? new Date() : null);
    const away = sheet.submittedByAwayAt ?? (side === "away" ? new Date() : null);
    const next = submissionStatus(home, away);
    const alreadySubmitted = side === "home" ? sheet.submittedByHomeAt : sheet.submittedByAwayAt;
    if (alreadySubmitted && sheet.status === next) return { updated: sheet, notify: false };

    const snapshotData = await captureMatchSnapshots(ctx, sheet);
    const updated = await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: {
        status: next,
        ...(side === "home" ? { submittedByHomeAt: home } : { submittedByAwayAt: away }),
        ...snapshotData,
      },
    });
    // Même verrou et même transaction que la deuxième signature.
    if (ctx.kind === "friendly" && next === "both_submitted") {
      await validateLockedSheet(ctx, input);
      return { updated: await loadSheetOrThrow(ctx), notify: false };
    }
    return { updated, notify: next === "both_submitted" && sheet.status !== next };
  });

  // Une saisie soumise vaut match joué : les pronostics se ferment (couvre
  // les coachs qui remplissent la feuille après coup). Best-effort.
  if (ctx.kind === "league") {
    await markPairingPredictionsClosed(ctx.pairingId);
  } else if (ctx.kind === "cup") {
    await markCupPairingPredictionsClosed(ctx.pairingId);
  }

  // Lot H — quand les 2 coachs ont soumis, alerte le commissaire
  // (fire-and-forget, non-bloquant). On a deja `ctx` (creator + teams).
  if (notify) {
    notifyCommissionerSheetReady(ctx).catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : "unknown";
      serverLog.error(
        `[league-match-sheet] notify commissioner failed: ${msg}`,
      );
    });
  }

  return updated;
}

/**
 * Lot H — Resout les noms d'equipe et declenche le push commissaire.
 * Isole pour rester testable / non-bloquant.
 */
async function notifyCommissionerSheetReady(
  ctx: PairingContext,
): Promise<void> {
  // Une feuille de COUPE : les équipes se lisent sur la rencontre de coupe
  // (la rencontre de ligue n'existe pas — d'où un « ? vs ? ») et le lien
  // pointe la coupe.
  if (ctx.kind === "cup") {
    const cupPairing = (await prisma.cupPairing.findUnique({
      where: { id: ctx.pairingId },
      select: {
        homeTeam: { select: { name: true } },
        awayTeam: { select: { name: true } },
      },
    })) as {
      homeTeam: { name: string } | null;
      awayTeam: { name: string } | null;
    } | null;
    sendLeagueMatchValidationPush({
      commissionerUserId: ctx.creatorId,
      leagueId: ctx.leagueId,
      pairingId: ctx.pairingId,
      homeTeamName: cupPairing?.homeTeam?.name ?? "?",
      awayTeamName: cupPairing?.awayTeam?.name ?? "?",
      competitionKind: "cup",
    });
    return;
  }
  const pairing = (await prisma.leaguePairing.findUnique({
    where: { id: ctx.pairingId },
    select: {
      homeParticipant: { select: { team: { select: { name: true } } } },
      awayParticipant: { select: { team: { select: { name: true } } } },
    },
  })) as {
    homeParticipant: { team: { name: string } } | null;
    awayParticipant: { team: { name: string } } | null;
  } | null;
  sendLeagueMatchValidationPush({
    commissionerUserId: ctx.creatorId,
    leagueId: ctx.leagueId,
    pairingId: ctx.pairingId,
    homeTeamName: pairing?.homeParticipant?.team.name ?? "?",
    awayTeamName: pairing?.awayParticipant?.team.name ?? "?",
  });
}

/** Un coach retire sa soumission (revient en arriere). */
export async function unsubmitByCoach(input: {
  pairingId: string;
  userId: string;
  /** Côté retiré : obligatoire pour un double propriétaire (cf. submit). */
  side?: CoachSide;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  const side = actingSideOrThrow(ctx, input.userId, input.side, {
    not_a_participant: "Reserve aux coachs",
    side_required:
      "Vous possédez les deux équipes : précisez le côté dont vous retirez la soumission.",
    forbidden: "Vous ne pouvez retirer que la soumission de votre équipe.",
  });
  return withSheetWrite(ctx, async () => {
    const sheet = await loadSheetOrThrow(ctx);
    ensureEditable(sheet.status);
    const home = side === "home" ? null : sheet.submittedByHomeAt;
    const away = side === "away" ? null : sheet.submittedByAwayAt;
    if (sheet.status === "invalidated" && !home && !away) return sheet;
    return prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: {
        status: submissionStatus(home, away),
        ...(side === "home" ? { submittedByHomeAt: null } : { submittedByAwayAt: null }),
      },
    });
  });
}

/**
 * Lot G.2 — Mappe la severite du summarizer vers le type de blessure
 * du pipeline offline. `badly_hurt` n'a pas d'effet durable (BB) ⇒
 * non mappe. `stat_loss` necessite la carac visee : on la lit dans
 * `meta.stat` (ma/st/ag/pa/av), sinon la blessure est ignoree.
 */
function mapInjurySeverity(
  severity: InjurySeverity,
  metaStat: string | null,
): OfflineInjuryType | null {
  switch (severity) {
    case "mng":
      return "mng";
    case "niggling":
      return "niggling";
    case "dead":
      return "dead";
    case "stat_loss": {
      const stat = (metaStat ?? "").toLowerCase();
      if (
        stat === "ma" ||
        stat === "st" ||
        stat === "ag" ||
        stat === "pa" ||
        stat === "av"
      ) {
        return stat as OfflineInjuryType;
      }
      return null;
    }
    case "badly_hurt":
    default:
      return null;
  }
}

/**
 * Lot G.2 — Construit l'input du pipeline offline a partir du summary
 * derive + des champs de la feuille (winnings override, fans, MVP).
 * Pur (testable). Les statLines portent deja le `side` ; le pipeline
 * offline resout l'equipe via le teamPlayerId.
 */
/**
 * Somme tolerante des couts (or) d'une liste JSON `[{ cost, qty? }]`
 * (coups de pouce / erreurs couteuses / achats). Accepte array natif (PG)
 * ou string serialisee (sqlite mirror). Ignore les entrees illisibles.
 */
function assertInducementBudget(
  spend: { home: number; away: number },
  budget: Awaited<ReturnType<typeof buildMatchSheetReference>>["budget"],
): void {
  for (const side of ["home", "away"] as const) {
    if (spend[side] > budget[side].maxBudget) {
      throw new MatchSheetError(
        "inducement_over_budget",
        inducementOverBudgetMessage(side === "home" ? "domicile" : "extérieur", spend[side], budget[side]),
      );
    }
  }
}

function sumGold(raw: unknown): number {
  return sumGoldEntries(raw);
}

/**
 * A138 — écart de trésorerie entre les achats SAISIS et les achats ENRICHIS
 * par le serveur. Le prix d'un journalier recruté (poste + évolution de
 * l'étape 3, surcoût Élite, barème de l'édition) est recalculé à la
 * validation (`enrichJourneymanPurchases`) : c'est LUI qui doit être débité,
 * le montant saisi sur la feuille n'étant qu'un pré-remplissage. Les autres
 * achats sont rendus tels quels par l'enrichissement, l'écart ne porte donc
 * que sur les journaliers. Pur.
 */
export function purchasesGoldDelta(
  raw: readonly OfflinePurchaseInput[],
  enriched: readonly OfflinePurchaseInput[],
): number {
  return sumGold(enriched) - sumGold(raw);
}

/**
 * Joueurs de la feuille porteurs d'un slug de POSTE : le roster réel plus
 * les journaliers alignés (dérivés du même catalogue de positions). Sert à
 * résoudre leurs Mots-clés pour l'acquisition de Haine (X).
 */
function collectPositionedSheetPlayers(
  team: MatchSheetTeam | null,
  side: "home" | "away",
  journeymenChoiceRaw: unknown,
  positions?: readonly JourneymanSourcePosition[] | null,
  frozenRosterSnapshot?: unknown,
): Array<{ id: string; position: string }> {
  if (!team) return [];
  const out = team.players.map((p) => ({ id: p.id, position: p.position }));
  for (const j of deriveMatchJourneymen({
    side,
    roster: team.roster,
    ruleset: team.ruleset,
    players: team.players,
    ...journeymenChoiceInput(journeymenChoiceRaw),
    positions,
    frozenRosterSnapshot,
  })) {
    out.push({ id: j.id, position: j.position });
  }
  return out;
}

/**
 * Mots-clés par id de joueur de la feuille, à partir des équipes DÉJÀ
 * dérivées (roster, journaliers alignés, Star Players engagés, joueur
 * relevé). C'est la variante « lecture » de la construction faite à la
 * validation : celle-ci repart des colonnes brutes parce qu'elle n'a pas
 * encore dérivé les équipes, celle-là réutilise ce que `getMatchSheet` a
 * déjà en main. Même source de mots-clés dans les deux cas
 * (`buildSheetKeywordMap` : base d'abord, moteur en repli).
 *
 * Best-effort : une résolution en échec ne fait perdre que la PROPOSITION
 * des mots-clés, jamais l'affichage de la feuille.
 */
async function keywordMapFromDerivedTeams(
  teams: MatchSheetTeamsBySide,
): Promise<ReadonlyMap<string, string>> {
  const positionedPlayers: Array<{ id: string; position: string }> = [];
  const starPlayerIds: string[] = [];
  for (const team of [teams.home, teams.away]) {
    if (!team) continue;
    for (const p of team.players) {
      positionedPlayers.push({ id: p.id, position: p.position });
    }
    for (const j of team.journeymen ?? []) {
      positionedPlayers.push({ id: j.id, position: j.position });
    }
    if (team.raisedDead) {
      positionedPlayers.push({
        id: team.raisedDead.id,
        position: team.raisedDead.position,
      });
    }
    for (const sp of team.starPlayersHired ?? []) starPlayerIds.push(sp.id);
  }
  try {
    return await buildSheetKeywordMap({ positionedPlayers, starPlayerIds });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.warn(
      `[league-match-sheet] mots-cles (Haine) indisponibles a la lecture: ${msg}`,
    );
    return new Map();
  }
}

/**
 * Blessures persistables de la feuille, et candidats au jet de Haine.
 *
 * UNE seule dérivation, partagée par la VALIDATION (qui les applique) et par
 * la LECTURE (qui propose les mots-clés de Haine au choix) : deux dérivations
 * finiraient par diverger, et un coach verrait un candidat que la validation
 * ignore — ou l'inverse.
 *
 * La sévérité de la feuille (`badly_hurt` / `mng` / `niggling` / `stat_loss`
 * / `dead`) devient un type de blessure officiel via le `meta.stat` de
 * l'évènement source ; les victimes SYNTHÉTIQUES (journaliers, Star Players,
 * relevé) en sont exclues — elles n'ont pas de ligne `TeamPlayer`. L'AUTEUR,
 * lui, peut être synthétique : se faire sortir par un Star Player donne un
 * ennemi comme un autre.
 */
export function buildSheetInjuryInputs(
  summary: MatchSummary,
  eventsForMeta: ReadonlyArray<MatchEventInput & { meta?: unknown }>,
): {
  injuries: OfflineInjuryInput[];
  /** Victime + auteur + côté, avant filtrage du type (fait par `buildHateCandidates`). */
  hateInjuries: Array<HateInjuryInput & { side: MatchEventTeam }>;
} {
  const injuries: OfflineInjuryInput[] = [];
  const hateInjuries: Array<HateInjuryInput & { side: MatchEventTeam }> = [];
  for (const inj of summary.injuries) {
    if (isSyntheticSheetPlayerId(inj.playerId)) continue;
    // A62 — la victime d'un other_elim est portee par actorPlayerId
    // (auto-elimination sans cible) : on matche acteur OU cible.
    const src = eventsForMeta.find(
      (e) =>
        (e.targetPlayerId === inj.playerId ||
          e.actorPlayerId === inj.playerId) &&
        (e.injurySeverity as string | null) === inj.severity,
    );
    const metaStat =
      src && src.meta && typeof src.meta === "object"
        ? (((src.meta as Record<string, unknown>).stat as string | undefined) ??
          null)
        : null;
    const type = mapInjurySeverity(inj.severity, metaStat);
    if (!type) continue;
    injuries.push({ teamPlayerId: inj.playerId, type });
    hateInjuries.push({
      victimPlayerId: inj.playerId,
      causerPlayerId: inj.causedByPlayerId ?? null,
      injuryType: type,
      side: inj.side,
    });
  }
  return { injuries, hateInjuries };
}

export function buildOfflineInputFromSummary(
  pairingId: string,
  summary: MatchSummary,
  sheet: {
    motmPlayerIds?: unknown;
    /** Polish — gain auto calcule (depuis popularite). */
    winningsHome?: number | null;
    winningsAway?: number | null;
    /** Override manuel commissaire (prioritaire). */
    winningsHomeManual?: number | null;
    winningsAwayManual?: number | null;
    dedicatedFansDeltaHome?: number | null;
    dedicatedFansDeltaAway?: number | null;
    /** Bonus au classement (points) commissaire. */
    rankingBonusHome?: number | null;
    rankingBonusAway?: number | null;
    /** SPP bonus "Nuffle" par joueur : [{ playerId, spp }]. */
    sppBonus?: unknown;
    /** Prieres a Nuffle achetees en coup de pouce (D16). */
    prayersHome?: unknown;
    prayersAway?: unknown;
    /** Depenses post/avant-match (debit treasury). */
    inducementsHome?: unknown;
    inducementsAway?: unknown;
    costlyErrorsHome?: unknown;
    costlyErrorsAway?: unknown;
    purchasesHome?: unknown;
    purchasesAway?: unknown;
    /** Licenciements de fin de match : [teamPlayerId]. */
    firedPlayerIds?: unknown;
    /** Haine (X) — mot-cle retenu par joueur blesse. */
    hateChoices?: unknown;
  },
  eventsForMeta: ReadonlyArray<MatchEventInput & { meta?: unknown }>,
  /**
   * Petty cash recu par chaque equipe (regles BB). Les coups de pouce sont
   * d'abord payes avec le petty cash : seul l'excedent debite la tresorerie.
   * Defaut 0/0 (retro-compat) : tout le cout des coups de pouce debite alors
   * la tresorerie comme avant.
   */
  pettyCash: { home: number; away: number } = { home: 0, away: 0 },
  /**
   * Haine (X) — CSV de Mots-cles par id de joueur de la feuille (roster
   * reel, journaliers, Star Players engages). Vide => aucun candidat, la
   * validation se comporte comme avant.
   */
  keywordsByPlayerId: ReadonlyMap<string, string> = new Map(),
) {
  const motm = parseStringArray(sheet.motmPlayerIds);
  const motmSet = new Set(motm);

  // Les journaliers ET les Star Players engagés sont des joueurs
  // SYNTHETIQUES de la feuille (aucune ligne TeamPlayer) : leurs
  // stats/blessures/bonus restent visibles sur la feuille mais ne doivent
  // PAS partir en persistance post-match (updates Prisma sur des ids
  // inexistants).
  const playerStats: OfflinePlayerStatInput[] = summary.playerStats
    .filter((p) => !isSyntheticSheetPlayerId(p.playerId))
    .map((p) => ({
      teamPlayerId: p.playerId,
      touchdowns: p.touchdowns,
      casualties: p.casualtiesInflicted,
      completions: p.completions,
      interceptions: p.interceptions,
      ttmLandings: p.ttmLandings,
      safeThrows: p.safeThrows,
      mvp: motmSet.has(p.playerId),
    }));

  // Les MVP sans stat-line (joueur primé sans event) doivent quand meme
  // recevoir le flag mvp -> on les ajoute.
  for (const id of motm) {
    if (isSyntheticSheetPlayerId(id)) continue;
    if (!playerStats.some((p) => p.teamPlayerId === id)) {
      playerStats.push({ teamPlayerId: id, mvp: true });
    }
  }

  // Map stat de blessure via meta de l'event source (best-effort : on
  // associe par targetPlayerId+severity au 1er event matchant).
  const { injuries, hateInjuries } = buildSheetInjuryInputs(
    summary,
    eventsForMeta,
  );

  return {
    pairingId,
    scoreHome: summary.scoreHome,
    scoreAway: summary.scoreAway,
    casualtiesHome: summary.casualtiesHome,
    casualtiesAway: summary.casualtiesAway,
    playerStats,
    // Polish — override manuel prioritaire, sinon gain auto-calcule.
    winningsHome: sheet.winningsHomeManual ?? sheet.winningsHome ?? undefined,
    winningsAway: sheet.winningsAwayManual ?? sheet.winningsAway ?? undefined,
    // Depenses = coups de pouce + erreurs couteuses + achats -> debit treasury.
    // Les coups de pouce sont d'abord couverts par le petty cash : seul
    // l'excedent debite la tresorerie (regle officielle BB).
    treasuryDebitHome:
      Math.max(0, sumGold(sheet.inducementsHome) - pettyCash.home) +
      sumGold(sheet.costlyErrorsHome) +
      sumGold(sheet.purchasesHome),
    treasuryDebitAway:
      Math.max(0, sumGold(sheet.inducementsAway) - pettyCash.away) +
      sumGold(sheet.costlyErrorsAway) +
      sumGold(sheet.purchasesAway),
    dedicatedFansDeltaHome: sheet.dedicatedFansDeltaHome ?? undefined,
    dedicatedFansDeltaAway: sheet.dedicatedFansDeltaAway ?? undefined,
    rankingBonusHome: sheet.rankingBonusHome ?? undefined,
    rankingBonusAway: sheet.rankingBonusAway ?? undefined,
    // SPP bonus persistes = saisie manuelle du commissaire + PSP dus aux
    // Prieres a Nuffle. Les deux passent par le meme canal, donc par la
    // meme reversion a l'invalidation. Les joueurs SYNTHETIQUES (journaliers,
    // Star Players) en sont exclus : ils n'ont pas de ligne TeamPlayer — les
    // PSP d'un journalier ne comptent qu'a son recrutement, via
    // `computeSheetSpp`, qui applique les memes prieres.
    sppBonus: [
      ...parseSppBonus(sheet.sppBonus),
      ...computePrayerSppBonuses({
        summary,
        prayersHome: sheet.prayersHome,
        prayersAway: sheet.prayersAway,
      }).map((b) => ({ teamPlayerId: b.playerId, spp: b.spp })),
    ].filter((b) => !isSyntheticSheetPlayerId(b.teamPlayerId)),
    injuries,
    // Achats -> materialisation roster (le debit treasury est deja porte
    // par treasuryDebit ci-dessus : pas de double-debit).
    purchasesHome: parsePurchases(sheet.purchasesHome),
    purchasesAway: parsePurchases(sheet.purchasesAway),
    // Licenciements -> firedAt (retire du roster actif, reversible).
    firedPlayerIds: parseStringArray(sheet.firedPlayerIds).filter(
      (id) => !isSyntheticSheetPlayerId(id),
    ),
    // Haine (X) : le D6 est jete a l'application (cf. league-hate-trait). Le
    // mot-cle hai est celui CHOISI sur la feuille quand il est encore
    // eligible ; sinon le premier mot-cle de l'auteur, comme avant.
    hateCandidates: buildHateCandidates({
      injuries: hateInjuries,
      keywordsByPlayerId,
      choices: parseHateChoices(sheet.hateChoices),
    }),
  };
}

/**
 * Parse tolerant du SPP bonus stocke (array PG / string sqlite) :
 * [{ playerId, spp }] -> [{ teamPlayerId, spp }].
 */
function parseSppBonus(
  raw: unknown,
): Array<{ teamPlayerId: string; spp: number }> {
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(arr)) return [];
  const out: Array<{ teamPlayerId: string; spp: number }> = [];
  for (const e of arr) {
    if (!e || typeof e !== "object") continue;
    const id = (e as { playerId?: unknown }).playerId;
    const spp = (e as { spp?: unknown }).spp;
    if (
      typeof id === "string" &&
      typeof spp === "number" &&
      Number.isFinite(spp)
    ) {
      out.push({ teamPlayerId: id, spp: Math.floor(spp) });
    }
  }
  return out;
}

function parseStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((s): s is string => typeof s === "string");
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((s): s is string => typeof s === "string")
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Le commissaire valide la feuille.
 *
 * Lot G.2 — Applique les effets via `recordOfflineLeagueResult`
 * (classement W/D/L + points + bonus Lot E, SPP + level-up, blessures
 * durables, tresorerie, fans devoues, pairing -> played). Le pipeline
 * est idempotent : si le match a deja ete compte (skip), on marque
 * quand meme la feuille validee.
 *
 * Si l'application des effets echoue (throw), la feuille reste en
 * `both_submitted` et l'erreur est propagee — pas de validation
 * partielle.
 */
/**
 * Étape 4 de la séquence BB (EMBAUCHES) — matérialise les recrutements de
 * journaliers saisis sur la feuille.
 *
 * La saisie du coach ne porte que l'id synthétique du journalier : le
 * serveur redérive le journalier (poste, compétences, stats), ses PSP
 * officiels du match et l'évolution stagée pour lui à l'étape 3, puis
 * calcule le prix (coût du poste + surcoût de l'évolution) et l'état du
 * TeamPlayer à créer. Un id inconnu, un journalier absent ou un doublon
 * sont ignorés (l'achat retombe en « dépense diverse » : la trésorerie est
 * débitée, aucun joueur créé).
 */
function enrichJourneymanPurchases(input: {
  purchases: readonly OfflinePurchaseInput[];
  side: "home" | "away";
  team: MatchSheetTeam | null;
  choiceRaw: unknown;
  staged: readonly StagedAdvancement[];
  computedSpp: Record<string, number>;
  positions?: readonly JourneymanSourcePosition[] | null;
  /** Slugs Elite du ruleset : +10 000 po de valeur par competence Elite. */
  eliteSlugs?: ReadonlySet<string>;
  /**
   * Lot 6.2 — barème de l'édition de l'équipe (coût PSP et surcoût de VE de
   * l'évolution du journalier). Absent ⇒ barème compilé.
   */
  schedule?: AdvancementSchedule;
  /** Roster figé de ce côté : les journaliers RECRUTABLES sont ceux du match. */
  frozenRosterSnapshot?: unknown;
  /**
   * Trois-quart relevé pendant ce match, s'il y en a un (mort relevé par
   * Maîtres de la Non-vie, ou Contaminé). Recrutable par un achat
   * `raised_dead` : le serveur fixe le coût d'après sa source — 0 pour un
   * mort relevé, prix du poste plus surcoût d'évolution pour un Contaminé —
   * et redérive PSP et évolution comme pour un journalier.
   */
  raisedDead?: SheetRaisedDead | null;
  /**
   * Le relevé peut encore être embauché : il n'est pas mort à son tour, et
   * la liste d'équipe ne compte pas déjà 16 joueurs — « sinon, il est
   * perdu ». Défaut : oui.
   */
  raisedDeadHireable?: boolean;
}): {
  purchases: OfflinePurchaseInput[];
  /** Journaliers recrutés qui avaient une évolution stagée : ce qu'elle est devenue. */
  hires: Map<string, JourneymanHireTrace>;
} {
  const { purchases, side, team, staged, computedSpp } = input;
  const hires = new Map<string, JourneymanHireTrace>();
  if (
    !purchases.some((p) => p.kind === "journeyman" || p.kind === "raised_dead")
  ) {
    return { purchases: [...purchases], hires };
  }
  /** Coût PSP et surcoût de valeur d'une évolution stagée (1er palier). */
  const advancementFor = (entry: StagedAdvancement | undefined) =>
    entry
      ? {
          type: entry.type,
          skillSlug: entry.skillSlug,
          stat: entry.stat,
          d8: entry.d8,
          pspCost: getNextAdvancementPspCost(0, entry.type, input.schedule),
          valueSurcharge: surchargeForAdvancement(
            {
              type: entry.type,
              stat: entry.stat ?? undefined,
              isElite:
                !!entry.skillSlug &&
                (input.eliteSlugs?.has(entry.skillSlug) ?? false),
            },
            input.schedule,
          ),
        }
      : null;
  let raisedHired = false;
  const journeymen = team
    ? deriveMatchJourneymen({
        side,
        roster: team.roster,
        ruleset: team.ruleset,
        players: team.players,
        ...journeymenChoiceInput(input.choiceRaw),
        positions: input.positions,
        frozenRosterSnapshot: input.frozenRosterSnapshot,
      })
    : [];
  const byId = new Map(journeymen.map((j) => [j.id, j]));
  const hired = new Set<string>();

  const out = purchases.map((p) => {
    if (p.kind === "raised_dead") {
      // Joueur relevé : une seule fois, au prix fixé par sa source (0 pour
      // un mort relevé, prix du poste pour un Contaminé — le montant saisi
      // est ignoré dans les deux cas), et seulement s'il existe encore
      // (sortie du mort consignée) et peut être embauché. Sinon la ligne
      // retombe en « dépense diverse » à 0 : rien n'est créé, rien n'est
      // débité.
      const raised = input.raisedDead ?? null;
      if (!raised || raisedHired || input.raisedDeadHireable === false) {
        serverLog.warn(
          `[league-match-sheet] recrutement du mort relevé ignoré (${side}) : ${
            !raised ? "aucun relevé" : raisedHired ? "doublon" : "liste pleine ou relevé mort"
          }`,
        );
        return { ...p, kind: "other" as const, cost: 0 };
      }
      raisedHired = true;
      const entry = staged.find((e) => e.playerId === raised.id);
      const hire = buildRaisedDeadHire({
        raised,
        earnedSpp: computedSpp[raised.id] ?? 0,
        advancement: advancementFor(entry),
      });
      if (entry) {
        hires.set(raised.id, {
          advancementTaken: hire.advancementTaken,
          pspCost: getNextAdvancementPspCost(0, entry.type, input.schedule),
        });
      }
      return {
        ...p,
        cost: hire.cost,
        position: raised.position,
        name: p.name || raised.name,
        spp: hire.spp,
        skills: hire.skills,
        advancements: hire.advancements,
        stats: hire.stats,
      };
    }
    if (p.kind !== "journeyman") return p;
    const journeyman = p.journeymanId ? byId.get(p.journeymanId) : undefined;
    if (!journeyman || hired.has(journeyman.id)) {
      serverLog.warn(
        `[league-match-sheet] recrutement de journalier ignoré (${side}) : id="${p.journeymanId ?? ""}"`,
      );
      return { ...p, kind: "other" as const };
    }
    hired.add(journeyman.id);
    const entry = staged.find((e) => e.playerId === journeyman.id);
    const hire = buildJourneymanHire({
      journeyman,
      earnedSpp: computedSpp[journeyman.id] ?? 0,
      // Un journalier n'a jamais d'avancement : 1er palier. `isElite` etait
      // omis : les 10 000 po de surcout d'une competence Elite manquaient au
      // prix de recrutement du journalier (donc a la VE de l'equipe et au
      // debit).
      advancement: advancementFor(entry),
    });
    if (entry) {
      hires.set(journeyman.id, {
        advancementTaken: hire.advancementTaken,
        pspCost: getNextAdvancementPspCost(0, entry.type, input.schedule),
      });
    }
    return {
      ...p,
      cost: hire.cost,
      position: journeyman.position,
      name: p.name || journeyman.name,
      spp: hire.spp,
      skills: hire.skills,
      advancements: hire.advancements,
      stats: hire.stats,
    };
  });
  return { purchases: out, hires };
}

/**
 * Resolution `playerId -> nom` pour la materialisation d'une feuille de
 * coupe. Couvre le roster, les journaliers et les Star Players engages : le
 * classement individuel d'une coupe affiche un NOM, et un id synthetique
 * (journalier, star) n'a aucune ligne `TeamPlayer` a interroger.
 */
function cupPlayerNameResolver(
  teams: {
    home: MatchSheetTeam | null;
    away: MatchSheetTeam | null;
  },
  raisedDead: {
    home: SheetRaisedDead | null;
    away: SheetRaisedDead | null;
  } = { home: null, away: null },
): (playerId: string) => string | null {
  const names = new Map<string, string>();
  for (const team of [teams.home, teams.away]) {
    if (!team) continue;
    for (const p of team.players ?? []) names.set(p.id, p.name);
    for (const j of team.journeymen ?? []) names.set(j.id, j.name);
    for (const sp of team.starPlayersHired ?? []) names.set(sp.id, sp.name);
  }
  for (const raised of [raisedDead.home, raisedDead.away]) {
    if (raised) names.set(raised.id, raised.name);
  }
  return (playerId: string) => names.get(playerId) ?? null;
}

/**
 * Double validation (réglage de coupe) : le commissaire ne valide qu'une
 * feuille soumise par les deux coachs — hors coach forfaitaire. Sans
 * l'option, rien n'est attendu (comportement historique). Les noms
 * d'équipe ne sont lus que pour le message de refus.
 */
async function ensureCoachSubmissions(
  ctx: PairingContext,
  sheet: SheetSubmissionState,
): Promise<void> {
  if (!ctx.rules.doubleValidation) return;
  const missing = missingCoachSubmissions(sheet);
  if (missing.length === 0) return;
  const teams = (await prisma.team.findMany({
    where: { id: { in: [ctx.homeTeamId, ctx.awayTeamId] } },
    select: { id: true, name: true },
  })) as Array<{ id: string; name: string }>;
  const nameOf = (teamId: string) =>
    teams.find((t) => t.id === teamId)?.name ?? null;
  throw new MatchSheetError(
    "coach_submissions_missing",
    missingSubmissionsMessage(missing, {
      home: nameOf(ctx.homeTeamId),
      away: nameOf(ctx.awayTeamId),
    }),
  );
}

interface ValidateMatchSheetInput {
  pairingId: string;
  userId: string;
  contentRevision?: number;
  requireVersion?: boolean;
}

export async function validateByCommissioner(input: ValidateMatchSheetInput) {
  const ctx = await loadPairingContext(input.pairingId);
  if (!(await isCommissioner(ctx, input.userId))) {
    throw new MatchSheetError(
      "forbidden",
      "Seul le commissaire peut valider la feuille",
    );
  }
  return withSheetFinalization(ctx, () => validateLockedSheet(ctx, input));
}

async function validateLockedSheet(ctx: PairingContext, input: ValidateMatchSheetInput): Promise<{
  sheet: unknown;
  summary: MatchSummary;
  effects: { applied: boolean; reason?: string };
  hateRolls: readonly HateRoll[];
}> {
  const sheet = await loadSheetOrThrow(ctx);
  requireFinishedImport(sheet);
  if (sheet.status === "validated") {
    throw new MatchSheetError("already_validated", "Feuille deja validee");
  }
  requireSheetVersion(input, input.requireVersion);
  checkContentRevision(input.contentRevision, sheet.contentRevision);
  await ensureCoachSubmissions(ctx, sheet as SheetSubmissionState);

  const events = (await prisma.leagueMatchEvent.findMany({
    where: { matchSheetId: sheet.id },
    orderBy: { occurredAt: "asc" },
  })) as Array<MatchEventInput & { meta?: unknown }>;
  // Ce qui compte comme sortie (et rapporte des PSP) dépend des
  // compétences du COUP D'ENVOI et des Prières de la feuille : la
  // validation et la lecture doivent créditer exactement les mêmes joueurs
  // (cf. `sheetSummaryOptions`).
  // Star Players qui jouent la rencontre (roster d'inscription en coupe +
  // coups de pouce d'avant-match) : derives UNE fois, ils alimentent la
  // releve, les mots-cles de Haine et les noms des actions de coupe.
  const teamsForBudgetLive = await withSheetStarPlayers(
    await loadSheetTeams(ctx),
    sheet as SheetSyntheticColumns,
  );
  const summary = summarizeMatchSheet(
    events,
    sheetSummaryOptions(teamsForBudgetLive, sheet as SheetSummarySource),
  );

  const forfeitSide = (sheet as { forfeitSide?: string | null }).forfeitSide;

  // Postes du roster lus en base : ils arbitrent journaliers ET mort releve.
  const journeymanPositions = await loadJourneymanPositions(teamsForBudgetLive);
  // Maitres de la Non-vie — le Trois-quart RELEVE de chaque cote, s'il y en a
  // un : il a joue le match (nom dans les actions d'une coupe, Mots-cles de
  // Haine) et peut etre recrute GRATUITEMENT a l'etape 4.
  const sheetSyntheticForValidation = sheet as SheetSyntheticColumns & {
    id: string;
  };
  const raisedBySide = {
    home: await loadSideRaisedDead({
      side: "home",
      teams: teamsForBudgetLive,
      sheet: sheetSyntheticForValidation,
      positions: journeymanPositions,
      summary,
    }),
    away: await loadSideRaisedDead({
      side: "away",
      teams: teamsForBudgetLive,
      sheet: sheetSyntheticForValidation,
      positions: journeymanPositions,
      summary,
    }),
  };

  // Petty cash par equipe (regles BB) : sert a ne debiter la tresorerie que
  // de l'excedent de coups de pouce au-dela du petty cash recu. A55 — la
  // cagnotte de l'underdog inclut la depense adverse. Les CTV/tresoreries
  // utilisees sont FIGEES au debut du match (snapshot 1re soumission).
  const sheetSnapForBudget = sheet as {
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
  };
  const sheetJourneymenForBudget = sheet as {
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
    journeymenHome?: unknown;
    journeymenAway?: unknown;
  };
  const teamsForBudget = {
    home: withJourneymenValue(
      withFrozenTeamValues(
        teamsForBudgetLive.home,
        sheetSnapForBudget.rosterSnapshotHome,
      ),
      "home",
      sheetJourneymenForBudget,
      journeymanPositions.home,
    ),
    away: withJourneymenValue(
      withFrozenTeamValues(
        teamsForBudgetLive.away,
        sheetSnapForBudget.rosterSnapshotAway,
      ),
      "away",
      sheetJourneymenForBudget,
      journeymanPositions.away,
    ),
  };
  const { budget } = await buildMatchSheetReference(
    teamsForBudget,
    null,
    sheetInducementSpend(sheet as SheetInducementColumns),
    null,
    new Set(),
    { kind: ctx.kind === "friendly" ? "cup" : ctx.kind, inducementMode: ctx.rules.inducementMode },
  );

  if (!forfeitSide && ctx.rules.inducementMode === "match") {
    assertInducementBudget(sheetInducementSpend(sheet as SheetInducementColumns), budget);
  }

  // Coupe : aucun effet d'apres-match. Le resultat est materialise en match
  // local (le classement d'une coupe en derive), et RIEN n'est ecrit sur les
  // equipes — ni PSP, ni blessure, ni or, ni evolution (cf. CUP_SHEET_RULES).
  if (ctx.kind === "friendly") {
    const result = await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: {
        status: "validated", validatedAt: new Date(), validatedById: input.userId,
        scoreHome: forfeitSide === "home" ? 0 : forfeitSide === "away" ? 2 : summary.scoreHome,
        scoreAway: forfeitSide === "away" ? 0 : forfeitSide === "home" ? 2 : summary.scoreAway,
      },
    });
    return { sheet: result, summary, effects: { applied: false }, hateRolls: [] };
  }
  if (ctx.kind === "cup") {
    const scoreHome =
      forfeitSide === "home" ? 0 : forfeitSide === "away" ? 2 : summary.scoreHome;
    const scoreAway =
      forfeitSide === "away" ? 0 : forfeitSide === "home" ? 2 : summary.scoreAway;
    const nameOf = cupPlayerNameResolver(teamsForBudgetLive, raisedBySide);
    const settled = await settleCupMatchSheet({
      cupId: ctx.leagueId,
      cupPairingId: ctx.pairingId,
      homeTeamId: ctx.homeTeamId,
      awayTeamId: ctx.awayTeamId,
      creatorId: ctx.creatorId,
      scoreHome,
      scoreAway,
      // Un forfait n'a ni geste ni statistique : seul le score compte.
      actions: forfeitSide
        ? []
        : sheetEventsToLocalMatchActions(events as CupSheetEvent[], nameOf),
    });
    const updatedCup = await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: {
        status: "validated",
        validatedAt: new Date(),
        validatedById: input.userId,
        scoreHome,
        scoreAway,
      },
    });
    // Pronostics : l'issue et le score réel sont copiés (un forfait est
    // réglé « void »), puis, si la ronde vient de se compléter, chaque
    // pronostiqueur reçoit son bilan. Best-effort, ne lèvent jamais.
    await settleCupPredictionsForResult({
      cupPairingId: ctx.pairingId,
      scoreHome,
      scoreAway,
      forfeit: forfeitSide === "home" || forfeitSide === "away",
    });
    if (settled.roundCompleted) {
      await afterPrismaCommit(prisma, () => notifyCupRoundPredictionResultsForPairing(ctx.pairingId));
    }
    serverLog.info(
      `[cup-match-sheet] validated pairing=${ctx.pairingId} match=${settled.localMatchId}`,
    );
    return {
      sheet: updatedCup,
      summary,
      effects: { applied: true },
      // Haine (X) est une acquisition de competence : hors sujet en coupe.
      hateRolls: [],
    };
  }

  // Forfait declare a l'avant-match : on route vers recordForfeit (le cote
  // adverse gagne 2-0, bareme forfeit) au lieu de la saisie normale. Pas de
  // SPP/tresorerie : un match forfait n'a pas de stats.
  if (forfeitSide === "home" || forfeitSide === "away") {
    const ff = await recordForfeit({
      pairingId: input.pairingId,
      side: forfeitSide,
    });
    if ("skipped" in ff) {
      throw new MatchSheetError("sheet_validation_failed", "La rencontre a déjà un résultat ou ne peut plus être marquée forfait.");
    }
    const updatedFf = await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: {
        status: "validated",
        validatedAt: new Date(),
        validatedById: input.userId,
        scoreHome: forfeitSide === "home" ? 0 : 2,
        scoreAway: forfeitSide === "away" ? 0 : 2,
        casualtyRuleVersion: CASUALTY_RULE_VERSION,
      },
    });
    return {
      sheet: updatedFf,
      summary,
      effects: { applied: true },
      // Un forfait n'a ni sortie ni blessure : aucun jet de Haine.
      hateRolls: [],
    };
  }

  // A63 — les gains auto dependent du score final (10k/TD) et du bonus
  // « sans temporisation » (+10k si aucun event stalling pour l'equipe) :
  // on les recalcule a la validation avec le summary derive des events,
  // plutot que de faire confiance a la valeur stockee au pre-match.
  const sheetPop = sheet as {
    popularityHome?: number | null;
    popularityAway?: number | null;
  };
  const stalledAtValidation = computeStalledTeams(events);
  const autoWinnings = computeMatchWinnings({
    popularityHome: sheetPop.popularityHome ?? null,
    popularityAway: sheetPop.popularityAway ?? null,
    scoreHome: summary.scoreHome,
    scoreAway: summary.scoreAway,
    stalledHome: stalledAtValidation.home,
    stalledAway: stalledAtValidation.away,
  });

  // Haine (X) — mots-cles des joueurs POUVANT avoir cause une sortie :
  // roster reel, journaliers alignes et Star Players engages. Best-effort :
  // une resolution en echec ne fait perdre que l'acquisition du trait.
  let keywordsByPlayerId: ReadonlyMap<string, string> = new Map();
  try {
    keywordsByPlayerId = await buildSheetKeywordMap({
      positionedPlayers: [
        ...collectPositionedSheetPlayers(
          teamsForBudget.home,
          "home",
          sheetJourneymenForBudget.journeymenHome,
          journeymanPositions.home,
          sheetSnapForBudget.rosterSnapshotHome,
        ),
        ...collectPositionedSheetPlayers(
          teamsForBudget.away,
          "away",
          sheetJourneymenForBudget.journeymenAway,
          journeymanPositions.away,
          sheetSnapForBudget.rosterSnapshotAway,
        ),
        // Un mort releve porte un poste de la fiche : il peut lui aussi
        // infliger une sortie qui donne un ennemi (Haine).
        ...[raisedBySide.home, raisedBySide.away]
          .filter((r): r is SheetRaisedDead => r !== null)
          .map((r) => ({ id: r.id, position: r.position })),
      ],
      starPlayerIds: [
        ...(teamsForBudget.home?.starPlayersHired ?? []),
        ...(teamsForBudget.away?.starPlayersHired ?? []),
      ].map((sp) => sp.id),
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.error(
      `[league-match-sheet] resolution des mots-cles (Haine) echouee: ${msg}`,
    );
  }

  // Applique les effets (peut throw -> on ne valide pas).
  const offlineInput = buildOfflineInputFromSummary(
    input.pairingId,
    summary,
    {
      ...(sheet as Record<string, unknown>),
      winningsHome: autoWinnings.home,
      winningsAway: autoWinnings.away,
    } as {
      motmPlayerIds?: unknown;
      winningsHome?: number | null;
      winningsAway?: number | null;
      winningsHomeManual?: number | null;
      winningsAwayManual?: number | null;
      dedicatedFansDeltaHome?: number | null;
      dedicatedFansDeltaAway?: number | null;
      rankingBonusHome?: number | null;
      rankingBonusAway?: number | null;
      sppBonus?: unknown;
      // Prieres a Nuffle : « Passe Parfaite » et « Reception Etourdissante »
      // creditent des PSP a la validation, via `sppBonus`.
      prayersHome?: unknown;
      prayersAway?: unknown;
      inducementsHome?: unknown;
      inducementsAway?: unknown;
      costlyErrorsHome?: unknown;
      costlyErrorsAway?: unknown;
      purchasesHome?: unknown;
      purchasesAway?: unknown;
      firedPlayerIds?: unknown;
      hateChoices?: unknown;
    },
    events,
    { home: budget.home.pettyCash, away: budget.away.pettyCash },
    keywordsByPlayerId,
  );

  // Évolutions stagées par les coachs pendant la saisie. Séquence BB de
  // fin de match (livre p.68) : elles s'appliquent à l'ÉTAPE 3, donc
  // APRÈS l'attribution des PSP/blessures et AVANT les embauches de
  // l'étape 4 — une compétence gagnée ici change le prix de recrutement
  // d'un journalier et la VE de l'équipe au moment des achats.
  // `recordOfflineLeagueResult` déclenche le hook au bon moment ; les
  // entrées sont réécrites enrichies ({ applied, cost } / { applied:
  // false, skipReason }) — trace pour l'UI + support du reversal à
  // l'invalidation. Tolérant : une entrée refusée (PSP insuffisants,
  // accès, candidats du tirage…) ne bloque pas la validation.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const advData: any = {};
  const sheetAdv = sheet as {
    advancementsHome?: unknown;
    advancementsAway?: unknown;
  };
  const stagedHome = parseStagedAdvancements(sheetAdv.advancementsHome);
  const stagedAway = parseStagedAdvancements(sheetAdv.advancementsAway);
  // Un JOURNALIER n'a pas de ligne TeamPlayer : son évolution ne peut pas
  // passer par `applyStagedAdvancements`. Elle est matérialisée à l'étape 4
  // s'il est RECRUTÉ (cf. `enrichJourneymanPurchases`), sinon perdue avec
  // lui — il quitte l'équipe à la fin du match.
  const rosterStaged = (entries: readonly StagedAdvancement[]) =>
    entries.filter((e) => !isSyntheticSheetPlayerId(e.playerId));
  const applyAdvancements = async (): Promise<void> => {
    const rosterHome = rosterStaged(stagedHome);
    const rosterAway = rosterStaged(stagedAway);
    if (rosterHome.length > 0 && teamsForBudget.home?.teamId) {
      advData.advancementsHome = await applyStagedAdvancements({
        teamId: teamsForBudget.home.teamId,
        entries: rosterHome,
      });
    }
    if (rosterAway.length > 0 && teamsForBudget.away?.teamId) {
      advData.advancementsAway = await applyStagedAdvancements({
        teamId: teamsForBudget.away.teamId,
        entries: rosterAway,
      });
    }
  };

  // Étape 4 — EMBAUCHES : un journalier recruté est matérialisé avec ce
  // qu'il a gagné au match (PSP + évolution de l'étape 3, qui renchérit son
  // prix). Le serveur redérive tout (PSP officiels, coût du poste) : la
  // saisie du coach ne porte que l'id du journalier.
  const sheetPrayers = sheet as {
    prayersHome?: unknown;
    prayersAway?: unknown;
  };
  const computedSppForHire = await computeSheetSpp({
    summary,
    motmPlayerIds: (sheet as { motmPlayerIds?: unknown }).motmPlayerIds,
    teams: teamsForBudget,
    prayersHome: sheetPrayers.prayersHome,
    prayersAway: sheetPrayers.prayersAway,
  });
  const sheetJourneymenChoice = sheet as {
    journeymenHome?: unknown;
    journeymenAway?: unknown;
  };
  const eliteSlugsForHire = await getEliteSkillSlugs(
    prisma,
    teamsForBudget.home?.ruleset ?? teamsForBudget.away?.ruleset ?? null,
  );
  // Lot 6.2 — barème de l'édition de CHAQUE équipe : le prix d'un journalier
  // recruté inclut le surcoût de VE de son évolution, qui n'est pas le même
  // en Saison 2 et en Saison 3.
  const [scheduleHome, scheduleAway] = await Promise.all([
    loadAdvancementSchedule(
      (teamsForBudget.home?.ruleset as Ruleset) ?? undefined,
    ),
    loadAdvancementSchedule(
      (teamsForBudget.away?.ruleset as Ruleset) ?? undefined,
    ),
  ]);
  // Évolutions des JOURNALIERS : vérifiées ICI (pas de ligne TeamPlayer,
  // donc pas d'`applyAdvancementChoice`) avant d'alimenter le recrutement —
  // compétence possédée, candidats du tirage « Hasard », accès du poste. Une
  // entrée refusée est écartée et tracée, jamais bloquante.
  const journeymenOf = (side: "home" | "away"): SheetJourneyman[] => {
    const team = side === "home" ? teamsForBudget.home : teamsForBudget.away;
    if (!team) return [];
    return deriveSideJourneymen(
      team,
      side,
      sheetJourneymenForBudget,
      side === "home" ? journeymanPositions.home : journeymanPositions.away,
    );
  };
  // Le mort releve evolue et se recrute par le meme chemin qu'un journalier.
  const sheetPlayersOf = (side: "home" | "away"): SheetJourneyman[] => {
    const raised = raisedBySide[side];
    return raised ? [...journeymenOf(side), raised] : journeymenOf(side);
  };
  // « Tant que votre Liste d'Equipe ne compte pas deja 16 joueurs, sinon il
  // est perdu » — et un releve tue a son tour n'a plus rien a rejoindre.
  const deadNow = deadThisMatch(summary);
  const raisedHireable = (side: "home" | "away"): boolean => {
    const team = side === "home" ? teamsForBudget.home : teamsForBudget.away;
    const raised = raisedBySide[side];
    if (!team || !raised || deadNow.has(raised.id)) return false;
    const format: GameFormat = isGameFormat(team.format) ? team.format : "bb11";
    return canHireRaisedDead({
      activePlayerCount: team.players.filter(
        (p) => !p.dead && !deadNow.has(p.id),
      ).length,
      maxPlayers: getFormatConstraints(format).maxPlayers,
    });
  };
  const [reviewHome, reviewAway] = await Promise.all([
    reviewJourneymanAdvancements({
      sheetId: sheet.id,
      ruleset: teamsForBudget.home?.ruleset ?? DEFAULT_RULESET,
      journeymen: sheetPlayersOf("home"),
      positions: journeymanPositions.home,
      staged: stagedHome,
    }),
    reviewJourneymanAdvancements({
      sheetId: sheet.id,
      ruleset: teamsForBudget.away?.ruleset ?? DEFAULT_RULESET,
      journeymen: sheetPlayersOf("away"),
      positions: journeymanPositions.away,
      staged: stagedAway,
    }),
  ]);
  const enrichedPurchases = {
    home: enrichJourneymanPurchases({
      purchases: offlineInput.purchasesHome,
      side: "home",
      team: teamsForBudget.home,
      choiceRaw: sheetJourneymenChoice.journeymenHome,
      staged: reviewHome.staged,
      computedSpp: computedSppForHire,
      positions: journeymanPositions.home,
      eliteSlugs: eliteSlugsForHire,
      schedule: scheduleHome,
      frozenRosterSnapshot: sheetSnapForBudget.rosterSnapshotHome,
      raisedDead: raisedBySide.home,
      raisedDeadHireable: raisedHireable("home"),
    }),
    away: enrichJourneymanPurchases({
      purchases: offlineInput.purchasesAway,
      side: "away",
      team: teamsForBudget.away,
      choiceRaw: sheetJourneymenChoice.journeymenAway,
      staged: reviewAway.staged,
      computedSpp: computedSppForHire,
      positions: journeymanPositions.away,
      eliteSlugs: eliteSlugsForHire,
      schedule: scheduleAway,
      frozenRosterSnapshot: sheetSnapForBudget.rosterSnapshotAway,
      raisedDead: raisedBySide.away,
      raisedDeadHireable: raisedHireable("away"),
    }),
  };

  const outcome = await recordOfflineLeagueResult({
    ...offlineInput,
    purchasesHome: enrichedPurchases.home.purchases,
    purchasesAway: enrichedPurchases.away.purchases,
    // A138 — le débit suit le prix RECALCULÉ des journaliers recrutés, pas
    // le montant saisi par le coach (sinon le joueur rejoignait le roster à
    // sa vraie valeur sans que la trésorerie ne la paie).
    treasuryDebitHome:
      (offlineInput.treasuryDebitHome ?? 0) +
      purchasesGoldDelta(
        offlineInput.purchasesHome,
        enrichedPurchases.home.purchases,
      ),
    treasuryDebitAway:
      (offlineInput.treasuryDebitAway ?? 0) +
      purchasesGoldDelta(
        offlineInput.purchasesAway,
        enrichedPurchases.away.purchases,
      ),
    ...(rosterStaged(stagedHome).length > 0 ||
    rosterStaged(stagedAway).length > 0
      ? { applyAdvancements }
      : {}),
  });

  let effects: { applied: boolean; reason?: string };
  let hateRolls: readonly HateRoll[] = [];
  if ("recorded" in outcome && outcome.recorded) {
    effects = { applied: true };
    hateRolls = outcome.hateRolls;
    // Trace des évolutions de journaliers (refusée / non recruté / PSP
    // insuffisants / appliquée), fusionnée avec celle du roster dans
    // l'ORDRE de la saisie. Sans ça, les entrées de journaliers étaient
    // perdues (liste réécrite = roster seul) ou « en attente » à jamais.
    if (stagedHome.length > 0) {
      advData.advancementsHome = mergeAdvancementTraces(
        stagedHome,
        advData.advancementsHome,
        traceJourneymanAdvancements({
          staged: stagedHome,
          review: reviewHome,
          hires: enrichedPurchases.home.hires,
        }),
      );
    }
    if (stagedAway.length > 0) {
      advData.advancementsAway = mergeAdvancementTraces(
        stagedAway,
        advData.advancementsAway,
        traceJourneymanAdvancements({
          staged: stagedAway,
          review: reviewAway,
          hires: enrichedPurchases.away.hires,
        }),
      );
    }
  } else {
    throw new MatchSheetError(
      "sheet_validation_failed",
      "Le résultat du match n’a pas pu être enregistré. Vérifiez si la rencontre a déjà un résultat.",
      { reason: "skipped" in outcome ? outcome.reason : "unknown" },
    );
  }

  const updated = await prisma.leagueMatchSheet.update({
    where: { id: sheet.id },
    data: {
      status: "validated",
      validatedAt: new Date(),
      validatedById: input.userId,
      scoreHome: summary.scoreHome,
      scoreAway: summary.scoreAway,
      // Sorties ecrites sous la regle COURANTE : cette feuille n'a pas a
      // etre rattrapee (cf. league-season-casualty-heal).
      casualtyRuleVersion: CASUALTY_RULE_VERSION,
      ...advData,
    },
  });
  return { sheet: updated, summary, effects, hateRolls };
}

/**
 * Polish — Determine si la feuille validee peut encore etre invalidee.
 *
 * Regle : invalidation autorisee TANT QUE les 2 equipes n'ont pas
 * chacune rejoue un autre match (pairing `played`/`forfeit_*` a un
 * round ULTERIEUR). Des que les DEUX equipes ont enchaine, la fenetre
 * se ferme (le classement aval depend de ce resultat).
 *
 * Retourne `{ ok: true }` ou `{ ok: false, reason }`.
 */
export async function canInvalidateMatchSheet(input: {
  pairingId: string;
}): Promise<{ ok: boolean; reason?: string }> {
  // Coupe : rien n'a ete applique aux equipes, il n'y a donc rien a
  // « deconsommer ». La seule borne est le palmarese de la coupe.
  const cupPairing = (await prisma.cupPairing.findUnique({
    where: { id: input.pairingId },
    select: { round: { select: { cupId: true } } },
  })) as { round: { cupId: string } } | null;
  if (cupPairing) {
    return canInvalidateCupMatchSheet({ cupId: cupPairing.round.cupId });
  }

  const pairing = (await prisma.leaguePairing.findUnique({
    where: { id: input.pairingId },
    select: {
      id: true,
      homeParticipantId: true,
      awayParticipantId: true,
      round: { select: { seasonId: true, roundNumber: true } },
    },
  })) as {
    id: string;
    homeParticipantId: string;
    awayParticipantId: string;
    round: { seasonId: string; roundNumber: number };
  } | null;
  if (!pairing) return { ok: false, reason: "pairing_not_found" };

  const TERMINAL_PLAYED = ["played", "forfeit_home", "forfeit_away"];
  const laterPlayedFor = async (participantId: string): Promise<number> =>
    prisma.leaguePairing.count({
      where: {
        id: { not: pairing.id },
        status: { in: TERMINAL_PLAYED },
        round: {
          seasonId: pairing.round.seasonId,
          roundNumber: { gt: pairing.round.roundNumber },
        },
        OR: [
          { homeParticipantId: participantId },
          { awayParticipantId: participantId },
        ],
      },
    });

  const [homeLater, awayLater] = await Promise.all([
    laterPlayedFor(pairing.homeParticipantId),
    laterPlayedFor(pairing.awayParticipantId),
  ]);

  // Fenetre fermee uniquement si LES DEUX equipes ont rejoue.
  if (homeLater > 0 && awayLater > 0) {
    return { ok: false, reason: "both_teams_played_later" };
  }
  return { ok: true };
}

/**
 * Polish — Invalide une feuille validee (commissaire). Reverse les
 * effets via `reverseOfflineLeagueResult` (classement/SPP/treso/fans)
 * puis repasse la feuille en `invalidated` pour permettre une
 * correction. Respecte la fenetre `canInvalidateMatchSheet`.
 */
/**
 * Explication lisible d'un refus de reversion. Le commissaire voyait un
 * code brut (« Reversion impossible: playoffs-generated ») sans savoir ce
 * qu'il pouvait y faire.
 */
function reversionRefusalMessage(reason: ReverseOfflineSkipReason): string {
  switch (reason) {
    case "season-completed":
      return "la saison est cloturee, son classement final est fige";
    case "playoffs-generated":
      return "les playoffs sont generes : le classement de la phase reguliere est fige (un match DE playoff, lui, reste invalidable)";
    case "playoff-round-advanced":
      return "le tour suivant du bracket a deja demarre : invalidez-le d'abord";
    case "advancement-consumed":
      return "un joueur a deja depense les PSP de ce match";
    case "purchase-consumed":
      return "un joueur achete apres ce match a deja joue ou progresse";
    case "match-missing":
    case "not-offline-match":
    case "not-scored":
    case "snapshot-missing":
    case "pairing-missing":
      return "le resultat enregistre est introuvable ou incomplet";
  }
}

interface InvalidateMatchSheetInput {
  pairingId: string;
  userId: string;
  reason?: string;
  /**
   * Deblocage `advancement-consumed` : retire aussi les evolutions
   * consommees APRES ce match (PSP rembourses, competence/carac
   * retiree) au lieu de refuser l'invalidation. Opt-in explicite du
   * commissaire, confirme cote UI.
   */
  removeConsumedAdvancements?: boolean;
}

export async function invalidateMatchSheet(input: InvalidateMatchSheetInput) {
  const ctx = await loadPairingContext(input.pairingId);
  if (!(await isCommissioner(ctx, input.userId))) {
    throw new MatchSheetError(
      "forbidden",
      "Seul le commissaire peut invalider la feuille",
    );
  }
  return withSheetFinalization(ctx, () => invalidateLockedSheet(ctx, input));
}

async function invalidateLockedSheet(ctx: PairingContext, input: InvalidateMatchSheetInput) {
  const sheet = await loadSheetOrThrow(ctx);
  if (sheet.status !== "validated") {
    throw new MatchSheetError(
      "not_validated",
      "Seule une feuille validee peut etre invalidee",
    );
  }

  const window = await canInvalidateMatchSheet({ pairingId: input.pairingId });
  if (!window.ok) {
    throw new MatchSheetError(
      "invalidation_window_closed",
      ctx.kind === "cup"
        ? "Coupe terminee : son palmares est fige"
        : "Fenetre de correction fermee : les 2 equipes ont deja rejoue",
    );
  }

  // Coupe : la validation n'a ecrit qu'un match local synthetique. Le
  // retirer suffit — le classement, entierement derive, revient de lui-meme.
  if (ctx.kind === "cup") {
    await revertCupMatchSheet({ cupPairingId: ctx.pairingId });
    // Les pronostics redeviennent en attente ; la rencontre reste fermée.
    await unsettleCupPredictions(ctx.pairingId);
    const updatedCup = await prisma.leagueMatchSheet.update({
      where: { id: sheet.id },
      data: {
        status: "invalidated",
        contentRevision: { increment: 1 },
        submittedByHomeAt: null,
        submittedByAwayAt: null,
        invalidatedAt: new Date(),
        invalidationReason: input.reason ?? null,
      },
    });
    serverLog.info(
      `[cup-match-sheet] invalidated pairing=${ctx.pairingId} by=${input.userId}`,
    );
    return { sheet: updatedCup };
  }

  // Retrouve le Match offline synthetique du pairing pour le reverser.
  const match = (await prisma.match.findFirst({
    where: { leaguePairingId: input.pairingId, leagueScoredAt: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  })) as { id: string } | null;

  const sheetAdv = sheet as {
    advancementsHome?: unknown;
    advancementsAway?: unknown;
  };
  const stagedHome = parseStagedAdvancements(sheetAdv.advancementsHome);
  const stagedAway = parseStagedAdvancements(sheetAdv.advancementsAway);

  // Evolutions appliquees PAR CETTE FEUILLE (elles seront reversees
  // juste apres) : le garde-fou `advancement-consumed` de la reversion
  // les deduit du compte courant, sinon toute feuille validee avec une
  // evolution choisie serait a jamais non-invalidable.
  const sheetAppliedAdvancements = new Map<string, number>();
  for (const entry of [...stagedHome, ...stagedAway]) {
    if (entry.applied !== true) continue;
    // L'évolution d'un journalier vit sur le joueur RECRUTÉ, que la
    // reversion des achats retire : rien à déduire sur le roster.
    if (isSyntheticSheetPlayerId(entry.playerId)) continue;
    sheetAppliedAdvancements.set(
      entry.playerId,
      (sheetAppliedAdvancements.get(entry.playerId) ?? 0) + 1,
    );
  }

  if (match) {
    const reversed = await reverseOfflineLeagueResult(match.id, {
      sheetAppliedAdvancements,
      removeConsumedAdvancements: input.removeConsumedAdvancements === true,
    });
    if ("skipped" in reversed) {
      // Reversion impossible (mort, saison cloturee, playoffs...) :
      // on refuse l'invalidation pour ne pas laisser un etat incoherent.
      // Le code brut reste dans le message : l'UI s'en sert pour proposer
      // le deblocage `advancement-consumed` (cf. invalidate-consumed.ts).
      throw new MatchSheetError(
        "invalidation_failed",
        `Reversion impossible: ${reversed.reason} — ${reversionRefusalMessage(reversed.reason)}`,
      );
    }
  }

  // Reverse les évolutions appliquées à la validation (PSP remboursés,
  // compétence/carac retirée, VE décrémentée) et nettoie les marqueurs
  // `applied` pour qu'une re-validation ré-applique proprement.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const advData: any = {};
  // Les journaliers n'ont pas de ligne TeamPlayer à reverser : leur
  // évolution part avec le recrutement que la reversion offline retire. On
  // ne nettoie que leurs marqueurs, pour qu'une re-validation les ré-évalue.
  const reverseSide = async (
    teamId: string,
    staged: readonly StagedAdvancement[],
  ): Promise<StagedAdvancement[]> => {
    const roster = staged.filter((e) => !isSyntheticSheetPlayerId(e.playerId));
    const reversed =
      roster.length > 0
        ? await reverseAppliedAdvancements({ teamId, entries: roster })
        : [];
    const byId = new Map(reversed.map((e) => [e.playerId, e]));
    return staged.map((e) => byId.get(e.playerId) ?? clearAdvancementTrace(e));
  };
  if (stagedHome.length > 0 || stagedAway.length > 0) {
    const teams = await loadSheetTeams(ctx);
    if (stagedHome.length > 0 && teams.home?.teamId) {
      advData.advancementsHome = await reverseSide(
        teams.home.teamId,
        stagedHome,
      );
    }
    if (stagedAway.length > 0 && teams.away?.teamId) {
      advData.advancementsAway = await reverseSide(
        teams.away.teamId,
        stagedAway,
      );
    }
  }

  const updated = await prisma.leagueMatchSheet.update({
    where: { id: sheet.id },
    data: {
      status: "invalidated",
      contentRevision: { increment: 1 },
      submittedByHomeAt: null,
      submittedByAwayAt: null,
      invalidatedAt: new Date(),
      invalidationReason: input.reason ?? null,
      ...advData,
    },
  });
  serverLog.info(
    `[league-match-sheet] invalidated pairing=${input.pairingId} by=${input.userId}`,
  );
  return { sheet: updated };
}

/**
 * Lot H — Liste des feuilles de match en attente de validation pour
 * un commissaire (status `both_submitted`). Source de la cloche de
 * notification + page "Matchs a valider".
 *
 * Couvre les DEUX competitions : une feuille de coupe attend sa validation
 * comme une feuille de ligue, et le commissaire n'a qu'une seule boite.
 * `kind` dit d'ou vient la rencontre pour que l'UI pointe la bonne page ;
 * `seasonId` / `seasonName` restent servis pour la ligue (une coupe n'a pas
 * de saison : la « journee » est le numero de ronde).
 */
export interface PendingValidationItem {
  readonly kind: CompetitionKind;
  readonly pairingId: string;
  readonly matchSheetId: string;
  readonly leagueId: string;
  readonly leagueName: string;
  readonly seasonId: string;
  readonly seasonName: string;
  readonly roundNumber: number;
  readonly homeTeamName: string;
  readonly awayTeamName: string;
  readonly bothSubmittedAt: Date | null;
}

const pendingSubmissionFilter = {
  OR: [
    { status: "both_submitted" },
    {
      status: { in: ["submitted_home", "submitted_away"] },
      submittedByHomeAt: { not: null },
      submittedByAwayAt: { not: null },
    },
  ],
};

export async function listPendingValidationsForCommissioner(
  userId: string,
): Promise<PendingValidationItem[]> {
  const sheets = (await prisma.leagueMatchSheet.findMany({
    where: {
      ...pendingSubmissionFilter,
      pairing: {
        round: { season: { league: { creatorId: userId } } },
      },
    },
    orderBy: { updatedAt: "asc" },
    select: {
      id: true,
      pairingId: true,
      submittedByHomeAt: true,
      submittedByAwayAt: true,
      pairing: {
        select: {
          round: {
            select: {
              roundNumber: true,
              season: {
                select: {
                  id: true,
                  name: true,
                  league: { select: { id: true, name: true } },
                },
              },
            },
          },
          homeParticipant: { select: { team: { select: { name: true } } } },
          awayParticipant: { select: { team: { select: { name: true } } } },
        },
      },
    },
  })) as Array<{
    id: string;
    pairingId: string;
    submittedByHomeAt: Date | null;
    submittedByAwayAt: Date | null;
    pairing: {
      round: {
        roundNumber: number;
        season: {
          id: string;
          name: string;
          league: { id: string; name: string };
        };
      };
      homeParticipant: { team: { name: string } } | null;
      awayParticipant: { team: { name: string } } | null;
    };
  }>;

  const bothSubmittedAt = (row: {
    submittedByHomeAt: Date | null;
    submittedByAwayAt: Date | null;
  }): Date | null => {
    const bothMs = Math.max(
      row.submittedByHomeAt?.getTime() ?? 0,
      row.submittedByAwayAt?.getTime() ?? 0,
    );
    return bothMs > 0 ? new Date(bothMs) : null;
  };

  const leagueItems: PendingValidationItem[] = sheets
    .filter((s) => Boolean(s.pairing) && Boolean(s.pairingId))
    .map((s) => ({
    kind: "league" as const,
    pairingId: s.pairingId ?? "",
    matchSheetId: s.id,
    leagueId: s.pairing.round.season.league.id,
    leagueName: s.pairing.round.season.league.name,
    seasonId: s.pairing.round.season.id,
    seasonName: s.pairing.round.season.name,
    roundNumber: s.pairing.round.roundNumber,
    homeTeamName: s.pairing.homeParticipant?.team.name ?? "?",
    awayTeamName: s.pairing.awayParticipant?.team.name ?? "?",
    bothSubmittedAt: bothSubmittedAt(s),
  }));

  const cupSheets = (await prisma.leagueMatchSheet.findMany({
    where: {
      ...pendingSubmissionFilter,
      cupPairing: { round: { cup: { creatorId: userId } } },
    },
    orderBy: { updatedAt: "asc" },
    select: {
      id: true,
      cupPairingId: true,
      submittedByHomeAt: true,
      submittedByAwayAt: true,
      cupPairing: {
        select: {
          round: {
            select: {
              roundNumber: true,
              cup: { select: { id: true, name: true } },
            },
          },
          homeTeam: { select: { name: true } },
          awayTeam: { select: { name: true } },
        },
      },
    },
  })) as Array<{
    id: string;
    cupPairingId: string | null;
    submittedByHomeAt: Date | null;
    submittedByAwayAt: Date | null;
    cupPairing: {
      round: { roundNumber: number; cup: { id: string; name: string } };
      homeTeam: { name: string } | null;
      awayTeam: { name: string } | null;
    };
  }>;

  const cupItems: PendingValidationItem[] = cupSheets
    // Le filtre Prisma garantit deja la relation ; le narrow evite qu'une
    // ligne incomplete (rencontre supprimee entre-temps) fasse tomber
    // TOUTE la boite du commissaire pour une seule feuille.
    .filter((s) => Boolean(s.cupPairing) && Boolean(s.cupPairingId))
    .map((s) => ({
      kind: "cup" as const,
      pairingId: s.cupPairingId ?? "",
      matchSheetId: s.id,
      leagueId: s.cupPairing.round.cup.id,
      leagueName: s.cupPairing.round.cup.name,
      // Une coupe n'a pas de saison : on ne fabrique pas d'id fantome.
      seasonId: "",
      seasonName: "",
      roundNumber: s.cupPairing.round.roundNumber,
      homeTeamName: s.cupPairing.homeTeam?.name ?? "?",
      awayTeamName: s.cupPairing.awayTeam?.name ?? "?",
      bothSubmittedAt: bothSubmittedAt(s),
    }));

  return [...leagueItems, ...cupItems].sort(
    (a, b) =>
      (a.bothSubmittedAt?.getTime() ?? 0) - (b.bothSubmittedAt?.getTime() ?? 0),
  );
}

/**
 * Lecture de la feuille + summary derive (pour l'UI). Accessible aux
 * 2 coachs + commissaire. Le summary est recalcule a chaque read
 * (cheap, pur) pour refleter l'etat courant des events.
 */
export interface MatchSheetPlayer {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  /** Slug technique de la position (ex: "gnome_belluaire_gnome"). */
  readonly position: string;
  /** Nom d'affichage lisible de la position (ex: "Belluaire Gnome"). */
  readonly positionName: string;
  readonly dead: boolean;
  readonly missNextMatch: boolean;
  /** SPP courant + level brut (pour surfacer les level-up en attente). */
  readonly spp: number;
  /** Compétences actuelles (CSV de slugs) — staging des évolutions. */
  readonly skills: string | null;
  /** Nombre d'avancements déjà pris (coût du prochain palier). */
  readonly advancementsTaken: number;
  /** Caractéristiques courantes (fiche joueur du staging). */
  readonly stats: {
    readonly ma: number;
    readonly st: number;
    readonly ag: number;
    readonly pa: number | null;
    readonly av: number;
  };
  /** Image uploadée par le coach (null => initiales côté UI). */
  readonly imageUrl: string | null;
}

export interface MatchSheetTeam {
  readonly teamId: string;
  readonly name: string;
  readonly roster: string;
  /** Logo uploade par le coach (null => logo derive du roster cote UI). */
  readonly logoUrl: string | null;
  /** Ruleset de l'équipe (catalogue de compétences du staging). */
  readonly ruleset: string;
  /** Format de l'equipe (bb11, sevens...) : plafond d'effectif a l'embauche. */
  readonly format: string;
  /** Libelle de la race (ex: "Skavens"), resolu depuis le roster slug. */
  readonly raceName: string;
  /** Nom du coach (owner de l'equipe). */
  readonly coachName: string;
  /** VE — Valeur d'Equipe. */
  readonly teamValue: number;
  /** VEA — Valeur d'Equipe Actuelle (= CTV pour le calcul du petty cash). */
  readonly currentValue: number;
  /** Tresorerie (cagnotte) en po. */
  readonly treasury: number;
  /**
   * Ligue regionale choisie a la creation (slug). Conditionne les Star
   * Players recrutables et les Coups de Pouce accessibles. `null` = aucun
   * choix enregistre (equipe anterieure a la regle) : union historique des
   * regles regionales du roster.
   */
  readonly regionalLeague: string | null;
  /**
   * Fans devoues de l'equipe (1-6). Sert a afficher la formule officielle
   * du facteur de popularite (1D3 + fans devoues) et la regle post-match
   * de variation des fans (D6 vs fans).
   */
  readonly dedicatedFans: number;
  /**
   * Staff de l'équipe FIGÉ au début du match (relances, pom-pom girls,
   * assistants, apothicaire). Comme la VE/VEA et la trésorerie, il est lu
   * dans le snapshot de la feuille dès qu'il existe.
   */
  readonly staff: {
    readonly rerolls: number;
    readonly cheerleaders: number;
    readonly assistants: number;
    readonly apothecary: boolean;
  };
  readonly players: readonly MatchSheetPlayer[];
  /**
   * Journaliers derives (equipe a moins de 11 joueurs disponibles).
   * Renseignes par getMatchSheet (necessite le choix stocke sur la
   * feuille) ; vides sinon.
   */
  readonly journeymen?: readonly SheetJourneyman[];
  /** Postes de lineman offerts au choix du coach (>= 12 max). */
  readonly journeymenOptions?: readonly JourneymanPositionOption[];
  /** Choix GLOBAL courant ({ position } sur la feuille), null = defaut. */
  readonly journeymenChoice?: string | null;
  /**
   * Poste EFFECTIF de chaque journalier, dans l'ordre de `journeymen`.
   * C'est ce que l'UI pre-selectionne dans le picker de chaque journalier.
   */
  readonly journeymenChoices?: readonly string[];
  /**
   * Star Players ENGAGÉS en coup de pouce sur cette feuille. Ils jouent le
   * match : proposés comme acteurs / cibles d'évènement, exclus de la
   * persistance post-match. Renseignés par getMatchSheet.
   */
  readonly starPlayersHired?: readonly SheetStarPlayer[];
  /**
   * Coupe en mode `build` : coups de pouce achetés à la création, figés au
   * roster d'inscription. Rappel en LECTURE SEULE (aucun achat d'avant-match).
   */
  readonly registeredInducements?: readonly SnapshotInducement[];
  /**
   * « Relever le Mort » (Maitres de la Non-vie) et Trait Contagieux.
   * Renseigne par getMatchSheet pour une equipe qui dispose d'au moins une
   * des deux regles : les regles (`sources`), les adversaires tues ce match
   * qu'elle peut relever (chacun avec la regle qui l'y autorise), les postes
   * de Trois-quart au choix, le choix stocke sur la feuille, et si l'embauche
   * de fin de match est encore possible (liste d'equipe < 16 une fois les
   * morts de ce match retires).
   */
  readonly raiseDead?: {
    readonly sources: readonly RaiseSource[];
    readonly victims: readonly RaiseVictimCandidate[];
    readonly positions: readonly JourneymanPositionOption[];
    readonly choice: RaisedDeadChoice | null;
    readonly canHire: boolean;
  };
  /**
   * Trois-quart RELEVE pendant ce match (en reserve) : mort releve ou
   * Contamine. Il joue le match comme un journalier : acteur / cible
   * d'evenement, Joueur du Match, PSP, evolution de l'etape 3 — et peut etre
   * recrute a l'etape 4, gratuitement (Maitres) ou au prix du poste
   * (Contagieux, `hireCost`). Renseigne par getMatchSheet.
   */
  readonly raisedDead?: SheetRaisedDead | null;
}

/** Libelle de race depuis un roster slug (fallback : le slug brut). */
function raceNameForRoster(roster: string): string {
  const def = (TEAM_ROSTERS as Record<string, { name?: string }>)[roster];
  return def?.name ?? roster;
}

/**
 * Map slug de position -> nom d'affichage pour un roster donne (ex:
 * "gnome_belluaire_gnome" -> "Belluaire Gnome"). Permet d'afficher des
 * libelles lisibles dans les pickers de l'UI plutot que le slug technique.
 * Fallback : le slug lui-meme si le roster/position est introuvable.
 */
function positionNamesForRoster(roster: string): Map<string, string> {
  const def = (
    TEAM_ROSTERS as Record<
      string,
      { positions?: ReadonlyArray<{ slug: string; displayName: string }> }
    >
  )[roster];
  const map = new Map<string, string>();
  for (const p of def?.positions ?? []) {
    map.set(p.slug, p.displayName);
  }
  return map;
}

/**
 * Charge les 2 equipes d'un pairing + leurs joueurs (pour alimenter les
 * pickers de l'UI : joueur du match, acteur/cible d'un event…). Les joueurs
 * morts sont inclus mais flagges (`dead`) pour l'affichage.
 */
export async function loadSheetTeams(
  ctx: Pick<PairingContext, "homeTeamId" | "awayTeamId">,
): Promise<{ home: MatchSheetTeam | null; away: MatchSheetTeam | null }> {
  const teamIds = [ctx.homeTeamId, ctx.awayTeamId].filter((id): id is string =>
    Boolean(id),
  );

  if (teamIds.length === 0) return { home: null, away: null };

  const teams = (await prisma.team.findMany({
    where: { id: { in: teamIds } },
    select: {
      id: true,
      name: true,
      roster: true,
      logoUrl: true,
      ruleset: true,
      // Plafond d'effectif de l'equipe (BB11 16, Sevens 11) : borne les
      // postes proposes a l'embauche d'apres-match.
      format: true,
      teamValue: true,
      currentValue: true,
      treasury: true,
      dedicatedFans: true,
      regionalLeague: true,
      rerolls: true,
      cheerleaders: true,
      assistants: true,
      apothecary: true,
      owner: { select: { coachName: true } },
      players: {
        // Les joueurs licencies (firedAt) ne font plus partie du roster
        // actif : on les exclut des pickers (comme un retrait definitif). Les
        // MORTS restent inclus (flagges `dead`, filtres cote UI) alors qu'ils
        // portent eux aussi `firedAt` depuis que la mort sort du roster : ils
        // figurent aux evenements de la feuille qui les a tues, dont les
        // libelles seraient sinon reduits a des ids bruts.
        where: { OR: [{ firedAt: null }, { dead: true }] },
        orderBy: { number: "asc" },
        select: {
          id: true,
          number: true,
          name: true,
          position: true,
          dead: true,
          missNextMatch: true,
          spp: true,
          // Staging des évolutions (fiche joueur + coût du prochain palier).
          skills: true,
          advancements: true,
          ma: true,
          st: true,
          ag: true,
          pa: true,
          av: true,
          imageUrl: true,
        },
      },
    },
  })) as Array<{
    id: string;
    name: string;
    roster: string;
    logoUrl?: string | null;
    ruleset?: string | null;
    format?: string | null;
    teamValue?: number | null;
    currentValue?: number | null;
    treasury?: number | null;
    dedicatedFans?: number | null;
    regionalLeague?: string | null;
    rerolls?: number | null;
    cheerleaders?: number | null;
    assistants?: number | null;
    apothecary?: boolean | null;
    owner?: { coachName?: string | null } | null;
    players: Array<{
      id: string;
      number: number;
      name: string;
      position: string;
      dead: boolean;
      missNextMatch: boolean;
      spp: number;
      skills: string | null;
      advancements: string | null;
      ma: number;
      st: number;
      ag: number;
      pa: number | null;
      av: number;
      imageUrl?: string | null;
    }>;
  }>;

  const countAdvancements = (raw: string | null): number => {
    try {
      const parsed = JSON.parse(raw ?? "[]");
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  };

  const byId = new Map(teams.map((t) => [t.id, t]));
  const toTeam = (teamId?: string): MatchSheetTeam | null => {
    if (!teamId) return null;
    const t = byId.get(teamId);
    if (!t) return null;
    const positionNames = positionNamesForRoster(t.roster);
    return {
      teamId: t.id,
      name: t.name,
      roster: t.roster,
      logoUrl: t.logoUrl ?? null,
      ruleset: t.ruleset ?? "season_3",
      format: t.format ?? "bb11",
      raceName: raceNameForRoster(t.roster),
      coachName: t.owner?.coachName ?? "",
      teamValue: t.teamValue ?? 0,
      currentValue: t.currentValue ?? 0,
      treasury: t.treasury ?? 0,
      regionalLeague: t.regionalLeague ?? null,
      // Defaut BB : toute equipe demarre avec 1 fan devoue.
      dedicatedFans: t.dedicatedFans ?? 1,
      staff: {
        rerolls: t.rerolls ?? 0,
        cheerleaders: t.cheerleaders ?? 0,
        assistants: t.assistants ?? 0,
        apothecary: t.apothecary ?? false,
      },
      players: t.players.map((p) => ({
        id: p.id,
        number: p.number,
        name: p.name,
        position: p.position,
        dead: p.dead,
        missNextMatch: p.missNextMatch,
        spp: p.spp,
        skills: p.skills,
        advancementsTaken: countAdvancements(p.advancements),
        stats: { ma: p.ma, st: p.st, ag: p.ag, pa: p.pa, av: p.av },
        positionName: positionNames.get(p.position) ?? p.position,
        imageUrl: p.imageUrl ?? null,
      })),
    };
  };
  return {
    home: toTeam(ctx.homeTeamId),
    away: toTeam(ctx.awayTeamId),
  };
}

/**
 * Valeurs d'en-tête d'équipe FIGÉES au début du match, lues depuis le
 * snapshot de roster (1re soumission). Une fois le snapshot posé, la
 * feuille affiche (et budgète) les valeurs du match — les valeurs live
 * bougent ensuite (gains, évolutions, licenciements) et ne doivent plus
 * changer l'en-tête ni les budgets de coups de pouce.
 */
function parseFrozenTeamValues(raw: unknown): {
  teamValue?: number;
  currentValue?: number;
  treasury?: number;
  dedicatedFans?: number;
  rerolls?: number;
  cheerleaders?: number;
  assistants?: number;
  apothecary?: boolean;
} | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const o = obj as Record<string, unknown>;
  const num = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined;
  return {
    teamValue: num(o.teamValue),
    currentValue: num(o.currentValue),
    treasury: num(o.treasury),
    dedicatedFans: num(o.dedicatedFans),
    rerolls: num(o.rerolls),
    cheerleaders: num(o.cheerleaders),
    assistants: num(o.assistants),
    apothecary: typeof o.apothecary === "boolean" ? o.apothecary : undefined,
  };
}

/**
 * Ids des joueurs (des 2 équipes) ayant la compétence « Innovateur
 * Violent ». Le summarizer ne crédite les PSP d'une Élimination sur
 * Action Spéciale (`special_elim`) qu'à ces joueurs (règle BB S3).
 *
 * Les compétences lues sont celles du COUP D'ENVOI (snapshot gelé de la
 * feuille), pas celles du roster live : une compétence gagnée à l'étape 3
 * de la séquence de fin de match (p.68) ne doit pas rétro-modifier les PSP
 * affichés sur les feuilles déjà jouées. Sans snapshot exploitable
 * (feuille antérieure au gel complet), on retombe sur le roster live.
 */
export function collectViolentInnovators(
  teams: MatchSheetTeamsBySide,
  frozen?: MatchSheetFrozenBySide,
): Set<string> {
  return collectSkillHolders(teams, VIOLENT_INNOVATOR_SLUG, frozen);
}

/**
 * Ids des joueurs (des 2 équipes) ayant la compétence « Vol Fatal ». Le
 * summarizer ne crédite les PSP d'une Élimination infligée en atterrissant
 * sur un adversaire lors d'un Lancer de Coéquipier (`ttm_landing`) qu'à
 * ces joueurs (règle BB S3).
 *
 * Mêmes règles de lecture que `collectViolentInnovators` : compétences du
 * COUP D'ENVOI.
 */
export function collectFatalFlighters(
  teams: MatchSheetTeamsBySide,
  frozen?: MatchSheetFrozenBySide,
): Set<string> {
  return collectSkillHolders(teams, FATAL_FLIGHT_SLUG, frozen);
}

export interface MatchSheetTeamsBySide {
  home: MatchSheetTeam | null;
  away: MatchSheetTeam | null;
}

export type { SheetSummarySource };

/**
 * Options du summarizer pour UNE feuille : compétences du COUP D'ENVOI
 * (Innovateur Violent, Vol Fatal — relues dans le gel) et Prières à Nuffle
 * de chaque côté (Frénésie d'Agression). La validation, la lecture, les
 * classements de saison et la resynchronisation d'une feuille validée
 * passent tous par `buildSheetSummaryOptions` : ce qui est compté comme
 * sortie ne peut pas diverger d'un chemin à l'autre.
 */
export function sheetSummaryOptions(
  teams: MatchSheetTeamsBySide,
  sheet: SheetSummarySource,
): MatchSummaryOptions {
  return buildSheetSummaryOptions(
    { home: teams.home?.players ?? [], away: teams.away?.players ?? [] },
    sheet,
  );
}

/** Snapshots gelés de la feuille (« version du match »). */
interface MatchSheetFrozenBySide {
  home?: unknown;
  away?: unknown;
}

/**
 * Ids des joueurs des 2 équipes portant un slug de compétence, lu dans les
 * compétences du COUP D'ENVOI (cf. `frozenSkillHolders`, qui porte la
 * tolérance d'orthographe des CSV).
 */
function collectSkillHolders(
  teams: MatchSheetTeamsBySide,
  slug: string,
  frozen?: MatchSheetFrozenBySide,
): Set<string> {
  const out = new Set<string>();
  for (const side of ["home", "away"] as const) {
    const team = teams[side];
    if (!team) continue;
    for (const id of frozenSkillHolders(team.players, frozen?.[side], slug)) {
      out.add(id);
    }
  }
  return out;
}

/** Applique les valeurs figées du snapshot sur une équipe chargée live. */
function withFrozenTeamValues(
  team: MatchSheetTeam | null,
  raw: unknown,
): MatchSheetTeam | null {
  if (!team) return null;
  const frozen = parseFrozenTeamValues(raw);
  if (!frozen) return team;
  return {
    ...team,
    teamValue: frozen.teamValue ?? team.teamValue,
    currentValue: frozen.currentValue ?? team.currentValue,
    treasury: frozen.treasury ?? team.treasury,
    dedicatedFans: frozen.dedicatedFans ?? team.dedicatedFans,
    staff: {
      rerolls: frozen.rerolls ?? team.staff.rerolls,
      cheerleaders: frozen.cheerleaders ?? team.staff.cheerleaders,
      assistants: frozen.assistants ?? team.staff.assistants,
      apothecary: frozen.apothecary ?? team.staff.apothecary,
    },
  };
}

/**
 * CTV « du match » : règle BB, les journaliers alignés comptent dans la
 * VEA de la feuille (affichage + petty cash des coups de pouce). Quand
 * l'en-tête est FIGÉ (rosterSnapshot présent), la valeur figée porte
 * déjà les journaliers (bake à la capture) — on ne retouche rien. Pour
 * une feuille encore en saisie, on ajoute la valeur des journaliers
 * dérivés du roster live.
 */
function withJourneymenValue(
  team: MatchSheetTeam | null,
  side: "home" | "away",
  sheet: {
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
    journeymenHome?: unknown;
    journeymenAway?: unknown;
  },
  positions?: readonly JourneymanSourcePosition[] | null,
): MatchSheetTeam | null {
  if (!team) return null;
  const frozen =
    side === "home" ? sheet.rosterSnapshotHome : sheet.rosterSnapshotAway;
  // Un gel « en-tête seul » (démarrage) ne bake PAS les journaliers : on
  // les ajoute en live, comme pour une feuille non figée. Seul le snapshot
  // E11 complet (1re soumission) les porte déjà.
  if (frozen && !isHeaderOnlySnapshot(frozen)) return team;
  const journeymen = deriveJourneymen({
    side,
    roster: team.roster,
    ruleset: team.ruleset,
    players: team.players,
    ...journeymenChoiceInput(
      side === "home" ? sheet.journeymenHome : sheet.journeymenAway,
    ),
    positions,
  });
  if (journeymen.length === 0) return team;
  const journeymenValue = journeymen.reduce((s, j) => s + j.cost, 0);
  return { ...team, currentValue: team.currentValue + journeymenValue };
}

/** Une condition meteo d'une table (resultat 2..12). */
export interface MatchSheetWeatherResult {
  readonly roll: number;
  readonly condition: string;
  readonly description: string;
}

export interface MatchSheetWeatherTable {
  readonly id: string;
  readonly name: string;
  readonly results: readonly MatchSheetWeatherResult[];
}

/** Entree du catalogue officiel de coups de pouce (hors star players). */
/** Option de coup de pouce servie à la feuille (cf. `inducement-options`). */
export type MatchSheetInducementOption = InducementOption;

export interface MatchSheetStarPlayerOption {
  readonly slug: string;
  readonly name: string;
  readonly cost: number;
  readonly specialRule?: string;
}

/** Couleurs (hex) d'une equipe, derivees du roster. */
export interface MatchSheetTeamColors {
  readonly primary: string;
  readonly secondary: string;
}

/** Budget d'inducements d'une equipe (regles officielles BB). */
export interface MatchSheetTeamBudget {
  /** CTV = Valeur d'Equipe Actuelle. */
  readonly ctv: number;
  readonly treasury: number;
  /** Petty cash recu (difference de CTV si equipe la moins chere). */
  readonly pettyCash: number;
  /** Budget total dépensable = petty cash + tresorerie. */
  readonly maxBudget: number;
  /** Écart de VEA reçu (outsider seulement). */
  readonly ctvGap: number;
  /** Dépense adverse STOCKÉE ajoutée à la Petite Monnaie (outsider de ligue). */
  readonly opponentSpent: number;
  /** Trésorerie mobilisable (plafonnée à 50 000 po pour l'outsider). */
  readonly treasuryAllowance: number;
}

/**
 * Donnees de reference (catalogues) attachees a la feuille pour piloter
 * les selecteurs cote UI : tables meteo, catalogue de coups de pouce,
 * star players disponibles par equipe, et budget d'inducements par equipe.
 */
export interface MatchSheetReference {
  readonly weatherTables: readonly MatchSheetWeatherTable[];
  /** Coups de pouce accessibles PAR EQUIPE (filtres + cout selon le roster). */
  readonly inducements: {
    readonly home: readonly MatchSheetInducementOption[];
    readonly away: readonly MatchSheetInducementOption[];
  };
  readonly starPlayers: {
    readonly home: readonly MatchSheetStarPlayerOption[];
    readonly away: readonly MatchSheetStarPlayerOption[];
  };
  readonly budget: {
    readonly home: MatchSheetTeamBudget;
    readonly away: MatchSheetTeamBudget;
    /** Côté à la VEA la plus haute (achète en premier), `null` à égalité. */
    readonly favorite: "home" | "away" | null;
  };
  /**
   * Ce que chaque equipe peut ACHETER a l'etape 4 (embauches), et a quel
   * prix : postes du roster avec leur quota, staff avec ses plafonds. Le
   * coach saisissait auparavant un poste libre et un montant libre.
   */
  readonly purchases: {
    readonly home: PurchaseOptions;
    readonly away: PurchaseOptions;
  };
  readonly colors: {
    readonly home: MatchSheetTeamColors;
    readonly away: MatchSheetTeamColors;
  };
}

/** Mappe les tables meteo du moteur vers la forme plate consommee par l'UI. */
function buildWeatherTables(): MatchSheetWeatherTable[] {
  return WEATHER_TYPES.map((t) => ({
    id: t.id,
    name: t.name,
    results: Object.entries(t.table)
      .map(([roll, c]) => ({
        roll: Number(roll),
        condition: c.condition,
        description: c.description,
      }))
      .sort((a, b) => a.roll - b.roll),
  }));
}

/** Couleur 24 bits -> hex CSS (#rrggbb). */
function colorHex(n: number): string {
  return `#${(n & 0xffffff).toString(16).padStart(6, "0")}`;
}

function colorsFor(roster: string | undefined): MatchSheetTeamColors {
  const c = getTeamColors(roster);
  return { primary: colorHex(c.primary), secondary: colorHex(c.secondary) };
}

/**
 * Ids des joueurs TUES pendant le match saisi. Ils sont encore au roster
 * (la validation n'a pas eu lieu) mais ne comptent plus dans l'effectif :
 * le livre les retire en premier, avant les embauches.
 */
function deadThisMatch(summary: MatchSummary): ReadonlySet<string> {
  const out = new Set<string>();
  for (const inj of summary.injuries) {
    if (inj.severity === "dead") out.add(inj.playerId);
  }
  return out;
}

/**
 * Postes et staff achetables par une equipe a l'etape 4 (embauches), avec
 * leur prix. Best-effort : une resolution en echec rend un catalogue vide,
 * l'UI retombe alors sur la saisie libre plutot que de bloquer la feuille.
 *
 * Les compteurs partent du roster ACTIF, MOINS les joueurs tues pendant CE
 * match : le livre (p.68) retire un mort AVANT toute autre action
 * d'apres-match, sa place est donc libre pour le recrutement de l'etape 4.
 * Ces morts-la ne sont pas encore persistes (la validation vient apres) :
 * sans eux, l'equipe qui vient de perdre son 16e joueur ne pourrait pas le
 * remplacer — exactement le cas que la regle vise.
 */
async function purchaseOptionsFor(
  team: MatchSheetTeam | null,
  deadThisMatch: ReadonlySet<string> = new Set(),
): Promise<PurchaseOptions> {
  if (!team) return EMPTY_PURCHASE_OPTIONS;
  try {
    const ruleset = (team.ruleset as Ruleset) ?? DEFAULT_RULESET;
    const format: GameFormat = isGameFormat(team.format) ? team.format : "bb11";
    const [rosterData, staff] = await Promise.all([
      getRosterFromDb(team.roster as AllowedRoster, "fr", ruleset),
      resolveStaffConfigBySlug(team.roster, ruleset, format),
    ]);
    if (!rosterData) return EMPTY_PURCHASE_OPTIONS;

    const active = team.players.filter(
      (p) => !p.dead && !deadThisMatch.has(p.id),
    );
    return buildPurchaseOptions({
      positions: rosterData.positions.map((p) => ({
        slug: p.slug,
        displayName: p.displayName,
        cost: p.cost,
        max: p.max,
      })),
      staff,
      team: {
        countsByPosition: countByPosition(active),
        playerCount: active.length,
        maxPlayers: getFormatConstraints(format).maxPlayers,
        rerolls: team.staff.rerolls,
        cheerleaders: team.staff.cheerleaders,
        assistants: team.staff.assistants,
        apothecary: team.staff.apothecary,
        dedicatedFans: team.dedicatedFans ?? 0,
      },
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.warn(
      `[league-match-sheet] catalogue d'achats indisponible (${team.roster}): ${msg}`,
    );
    return EMPTY_PURCHASE_OPTIONS;
  }
}

async function starPlayersFor(
  roster: string,
  ruleset: Ruleset,
  regionalLeague: string | null = null,
): Promise<MatchSheetStarPlayerOption[]> {
  // Bug latent corrige : appelait auparavant sans le ruleset reel de
  // l'equipe (toujours DEFAULT_RULESET statique). Depuis le choix de Ligue
  // regionale, l'offre suit la Ligue retenue par l'equipe.
  const regionalRules =
    resolveTeamRegionalRules(
      roster,
      ruleset,
      regionalLeague,
      await getDeclaredRegionalRules(roster, ruleset),
    ) ?? [];
  const starPlayers = await getAvailableStarPlayersDb(
    roster,
    regionalRules,
    ruleset,
  );
  return starPlayers.map((s) => ({
    slug: s.slug,
    name: s.displayName,
    cost: s.cost,
    ...(s.specialRule ? { specialRule: s.specialRule } : {}),
  }));
}

/**
 * Règles de coups de pouce applicables au match (via pairing → round →
 * saison → ligue) :
 *  - FR17 — l'allowlist de la ligue (`null` = tous autorisés) ;
 *  - le RÈGLEMENT DE TOURNOI de la ligue, qui pose sa propre liste fermée
 *    avec ses prix et quantités (NAF WC 2027).
 *
 * Tolérant : JSON invalide, ligue absente ou lecture en échec → aucune
 * restriction, la feuille de match reste servie.
 */
async function loadLeagueInducementRules(pairingId: string): Promise<{
  list: CompetitionInducementList;
  pack: TournamentRulesetDefinition | null;
}> {
  try {
    // Coupe : la liste du COMMISSAIRE fait foi, règlement compris (retraits
    // et ajouts) ; sans liste, celle du règlement, sinon tout le catalogue.
    const cupRow = (await prisma.cupPairing.findUnique({
      where: { id: pairingId },
      select: {
        round: {
          select: {
            cup: {
              select: { tournamentRuleset: true, allowedInducements: true },
            },
          },
        },
      },
    })) as {
      round?: {
        cup?: { tournamentRuleset?: string | null; allowedInducements?: unknown };
      };
    } | null;
    if (cupRow) {
      const cup = cupRow.round?.cup;
      const pack = await getTournamentRulesetDefinition(
        cup?.tournamentRuleset ?? null,
      );
      return {
        list: resolveCupInducementList(
          parseCupAllowedInducements(cup?.allowedInducements ?? null),
          pack,
        ),
        pack,
      };
    }

    const row = (await prisma.leaguePairing.findUnique({
      where: { id: pairingId },
      select: {
        round: {
          select: {
            season: {
              select: {
                league: {
                  select: {
                    allowedInducements: true,
                    tournamentRuleset: true,
                  },
                },
              },
            },
          },
        },
      },
    })) as {
      round?: {
        season?: {
          league?: {
            allowedInducements?: string | null;
            tournamentRuleset?: string | null;
          };
        };
      };
    } | null;
    const league = row?.round?.season?.league;
    const pack = await getTournamentRulesetDefinition(
      league?.tournamentRuleset ?? null,
    );
    // Ligue : sa liste ne fait que RESTREINDRE celle du règlement.
    const raw = league?.allowedInducements ?? null;
    if (!raw) return { list: resolveLeagueInducementList(null, pack), pack };
    const parsed: unknown = JSON.parse(raw);
    const allowlist =
      Array.isArray(parsed) && parsed.every((v) => typeof v === "string")
        ? (parsed as string[])
        : null;
    return { list: resolveLeagueInducementList(allowlist, pack), pack };
  } catch {
    return { list: { allowed: null, extras: [] }, pack: null };
  }
}

/**
 * Coupe — rejette l'engagement en avant-match d'un Star Player déjà au roster
 * d'inscription (`registered`) : il joue déjà la rencontre. No-op sans
 * sélection ou sans Star Player inscrit.
 */
function assertStarsNotRegistered(
  selection: unknown,
  registered: readonly string[],
  sideLabel: string,
): void {
  if (registered.length === 0 || selection === undefined) return;
  const already = new Set(registered);
  for (const sel of parseStarPlayerInducements(selection)) {
    if (already.has(sel.slug)) {
      throw new MatchSheetError(
        "inducement_star_already_registered",
        `${sel.name} figure déjà au roster d'inscription (${sideLabel}) : un Star Player ne joue qu'une fois par équipe.`,
      );
    }
  }
}

/**
 * FR17 — rejette toute sélection de coup de pouce hors `allowlist` (sauf les
 * Star Players, slug "star_player"). No-op si `allowlist` est null (tous
 * autorisés) ou si la sélection est absente.
 */
export function assertQuantities(selection: unknown, options: readonly InducementOption[]) {
  if (!Array.isArray(selection)) return;
  const totals = new Map<string, number>();
  for (const { slug, qty = 1 } of selection) {
    if (!Number.isSafeInteger(qty) || qty < 1)
      throw new MatchSheetError("inducement_not_allowed", "Quantité incorrecte");
    if (slug === "star_player") continue;
    const option = options.find(o => o.slug === slug);
    if (!option) continue; // achats historiques hors catalogue
    const total = (totals.get(slug) ?? 0) + qty;
    if (total > option.maxQuantity)
      throw new MatchSheetError("inducement_not_allowed", option.name + " : maximum " + option.maxQuantity);
    totals.set(slug, total);
  }
}

function assertInducementsAllowed(
  selection: unknown,
  allowlist: readonly string[] | null,
  sideLabel: string,
): void {
  if (allowlist === null || !Array.isArray(selection)) return;
  const allow = new Set(allowlist);
  for (const raw of selection) {
    const slug = (raw as { slug?: unknown }).slug;
    if (typeof slug !== "string") continue;
    if (slug === "star_player") continue; // exempté (dépend du roster)
    if (!allow.has(slug)) {
      throw new MatchSheetError(
        "inducement_not_allowed",
        `Coup de pouce non autorisé par la compétition (${sideLabel}) : "${slug}".`,
      );
    }
  }
}

/**
 * Construit le bloc de reference (catalogues + budgets) pour une feuille.
 * Le petty cash suit les regles BB : l'equipe a la CTV la plus basse recoit
 * la difference, puis chaque equipe peut puiser dans sa tresorerie.
 */
/**
 * FR14 — montant (po) que l'équipe la plus faible peut investir en plus de la
 * cagnotte (différence de VEA) pour acheter des coups de pouce, en Jeu en Ligue.
 */
export { LEAGUE_UNDERDOG_INDUCEMENT_BONUS };

export async function buildMatchSheetReference(
  teams: {
    home: MatchSheetTeam | null;
    away: MatchSheetTeam | null;
  },
  // FR17 — coups de pouce autorisés : allowlist brute d'une ligue (null =
  // tous) ou liste RÉSOLUE de la compétition (`loadLeagueInducementRules`).
  allowedInducements: InducementAllowlistInput = null,
  // A55 — dépenses de coups de pouce déjà engagées : la dépense de la plus
  // forte équipe augmente d'autant la cagnotte de l'underdog.
  spent: { home: number; away: number } = { home: 0, away: 0 },
  // Règlement de tournoi de la ligue (liste fermée + prix imposés).
  pack: TournamentRulesetDefinition | null = null,
  // Joueurs tués pendant CE match (pas encore persistés) : leur place est
  // libre pour l'embauche de l'étape 4.
  deadThisMatch: ReadonlySet<string> = new Set(),
  // Compétition de la feuille. Une COUPE ne débite jamais la trésorerie (elle
  // n'écrit rien sur les équipes) : la compter dans le budget en ferait une
  // cagnotte réutilisable à chaque ronde. Une coupe en `build` / `none` ne
  // vend RIEN en avant-match : catalogue vide, budget nul.
  competition: {
    readonly kind?: CompetitionKind;
    readonly inducementMode?: CupInducementMode;
  } = {},
): Promise<MatchSheetReference> {
  const isCup = competition.kind === "cup";
  const sellsInducements = (competition.inducementMode ?? "match") === "match";
  // FR14/A55 + étape 4 BB2025 : l'outsider reçoit l'écart de VEA + la
  // dépense adverse et peut ajouter jusqu'à 50 000 po de SA trésorerie ; à
  // VEA égales, personne ne puise dans sa trésorerie. En coupe, ni
  // trésorerie ni dépense adverse. Même calcul en lecture, PATCH et
  // validation (`league-sheet-inducement-budget`, pur).
  const budget = computeInducementBudget({
    ctvHome: teams.home?.currentValue ?? 0,
    ctvAway: teams.away?.currentValue ?? 0,
    treasuryHome: teams.home?.treasury ?? 0,
    treasuryAway: teams.away?.treasury ?? 0,
    spentHome: spent.home,
    spentAway: spent.away,
    isCup,
    sellsInducements,
  });

  const [purchasesHome, purchasesAway] = await Promise.all([
    purchaseOptionsFor(teams.home, deadThisMatch),
    purchaseOptionsFor(teams.away, deadThisMatch),
  ]);

  return {
    weatherTables: buildWeatherTables(),
    purchases: { home: purchasesHome, away: purchasesAway },
    inducements: {
      home: sellsInducements && teams.home
        ? await inducementOptionsFor(
            teams.home.roster,
            (teams.home.ruleset as Ruleset) ?? DEFAULT_RULESET,
            allowedInducements,
            teams.home.regionalLeague,
            pack,
          )
        : [],
      away: sellsInducements && teams.away
        ? await inducementOptionsFor(
            teams.away.roster,
            (teams.away.ruleset as Ruleset) ?? DEFAULT_RULESET,
            allowedInducements,
            teams.away.regionalLeague,
            pack,
          )
        : [],
    },
    starPlayers: {
      home: sellsInducements && teams.home
        ? await starPlayersFor(
            teams.home.roster,
            teams.home.ruleset as Ruleset,
            teams.home.regionalLeague,
          )
        : [],
      away: sellsInducements && teams.away
        ? await starPlayersFor(
            teams.away.roster,
            teams.away.ruleset as Ruleset,
            teams.away.regionalLeague,
          )
        : [],
    },
    colors: {
      home: colorsFor(teams.home?.roster),
      away: colorsFor(teams.away?.roster),
    },
    budget: {
      home: budget.home,
      away: budget.away,
      favorite: budget.favorite,
    },
  };
}

/**
 * PSP gagnes sur CE match, par joueur (roster, journaliers et Star Players
 * engages compris). Meme calcul cote lecture et cote validation : bareme
 * officiel + modificateur d'equipe (Bagarreurs Brutaux) selon le roster.
 *
 * Les Joueurs du Match SANS aucune stat n'ont pas de stat-line dans le
 * summary : ils sont ajoutes explicitement (leur cote est resolu depuis le
 * roster) pour que leur palier d'evolution soit propose DES la saisie.
 */
async function computeSheetSpp(input: {
  summary: MatchSummary;
  motmPlayerIds: unknown;
  teams: { home: MatchSheetTeam | null; away: MatchSheetTeam | null };
  /** Prieres a Nuffle saisies (colonnes `prayersHome/Away` de la feuille). */
  prayersHome?: unknown;
  prayersAway?: unknown;
}): Promise<Record<string, number>> {
  const { summary, teams } = input;
  const motm = new Set(parseStringArray(input.motmPlayerIds));
  const sppContext = await loadLeagueSPPContext(prisma, {
    isLeagueMatch: true,
    teamARoster: teams.home?.roster ?? "",
    teamBRoster: teams.away?.roster ?? "",
  });
  const out: Record<string, number> = {};
  for (const s of summary.playerStats) {
    const modifier = s.side === "home" ? sppContext.teamA : sppContext.teamB;
    out[s.playerId] = calculatePlayerSPP(
      {
        touchdowns: s.touchdowns,
        casualties: s.casualtiesInflicted,
        completions: s.completions,
        interceptions: s.interceptions,
        ttmLandings: s.ttmLandings,
        safeThrows: s.safeThrows,
        mvp: motm.has(s.playerId),
      },
      modifier,
    );
  }
  for (const id of motm) {
    if (out[id] !== undefined) continue;
    // Un JOURNALIER (ou un Star Player engagé) n'a pas de ligne dans
    // `players` : son côté se lit dans son id. Sans ça, un journalier
    // désigné Joueur du Match sans autre stat n'avait AUCUN PSP — il
    // manquait aux paliers d'évolution et son recrutement partait de 0.
    const side = teams.home?.players.some((p) => p.id === id)
      ? "home"
      : teams.away?.players.some((p) => p.id === id)
        ? "away"
        : syntheticSheetPlayerSide(id);
    if (!side) continue;
    out[id] = calculatePlayerSPP(
      {
        touchdowns: 0,
        casualties: 0,
        completions: 0,
        interceptions: 0,
        ttmLandings: 0,
        mvp: true,
      },
      side === "home" ? sppContext.teamA : sppContext.teamB,
    );
  }
  // Prieres a Nuffle : « Passe Parfaite » (Reussite a 2 PSP) et « Reception
  // Etourdissante » (1 PSP au receptionneur). Le receptionneur n'a sinon
  // AUCUN PSP — c'est le lanceur qui marque la Reussite — donc sa saisie
  // sur l'evenement de passe restait sans effet.
  return applyPrayerSppBonuses(
    out,
    computePrayerSppBonuses({
      summary,
      prayersHome: input.prayersHome,
      prayersAway: input.prayersAway,
    }),
  );
}

/**
 * Haine (X) — jets d'après-match persistés pour ce pairing.
 *
 * Lus depuis le snapshot du Match offline (`offlineResultInput.hateRolls`),
 * seul endroit où ils vivent : le récap reste donc affichable à CHAQUE
 * ouverture de la feuille validée, pas seulement dans la réponse ponctuelle
 * de la validation. Best-effort — un échec de lecture masque le récap, il ne
 * casse pas la feuille.
 */
async function loadHateRollsForPairing(pairingId: string): Promise<HateRoll[]> {
  try {
    const match = (await prisma.match.findFirst({
      where: { leaguePairingId: pairingId, mode: OFFLINE_MATCH_MODE },
      select: { offlineResultInput: true },
    })) as { offlineResultInput: unknown } | null;
    if (!match?.offlineResultInput) return [];
    let snapshot: unknown = match.offlineResultInput;
    if (typeof snapshot === "string") {
      try {
        snapshot = JSON.parse(snapshot);
      } catch {
        return [];
      }
    }
    if (!snapshot || typeof snapshot !== "object") return [];
    const snap = snapshot as { hateRolls?: unknown; hateGranted?: unknown };
    return parseHateRolls(snap.hateRolls, snap.hateGranted);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.warn(
      `[league-match-sheet] lecture des jets de Haine echouee pairing=${pairingId}: ${msg}`,
    );
    return [];
  }
}

export async function getMatchSheet(input: {
  pairingId: string;
  userId: string;
  /**
   * Côté à présenter au viewer qui possède les DEUX équipes (`?side=`) :
   * gouverne `viewerRole` / `viewerTeamId`. Ignoré s'il ne le possède pas.
   */
  side?: CoachSide;
}): Promise<{
  sheet: unknown;
  summary: MatchSummary;
  /**
   * Compétition d'origine de la rencontre. L'UI en déduit la page de retour
   * (`/leagues/:id` ou `/cups/:id`) et les panneaux à masquer : une coupe
   * n'a ni gains, ni évolutions, ni achats d'après-match.
   */
  competitionKind: CompetitionKind;
  /** Ce que la validation écrira réellement (tout `false` en coupe). */
  competitionRules: CompetitionSheetRules;
  /** Compétition du pairing : permet à l'UI un lien retour vers sa page. */
  leagueId: string;
  leagueName: string;
  /** Journée / ronde, saison et date prévue (en-tête, feuille imprimée). */
  fixture: MatchSheetFixtureInfo;
  viewerRole: "home" | "away" | "commissioner" | "none";
  /**
   * Équipe possédée par le viewer parmi les deux du match, INDÉPENDAMMENT de
   * `viewerRole`. Un commissaire qui participe aussi avec une équipe a
   * `viewerRole="commissioner"` mais `viewerTeamId` renseigné, ce qui permet
   * à l'UI d'afficher l'éditeur d'évolutions de SON équipe (sinon masqué).
   */
  viewerTeamId: string | null;
  /**
   * Côtés dont le viewer possède l'équipe — DEUX pour un coach qui oppose
   * ses deux équipes : l'UI lui propose alors de choisir pour lequel il
   * saisit (`?side=`), et soumet chaque côté à son tour.
   */
  viewerSides: CoachSide[];
  /**
   * Les deux équipes appartiennent au même coach. Autorisé (décision du
   * propriétaire), mais signalé à tous — commissaire compris — sur la feuille.
   */
  sameOwner: boolean;
  teams: { home: MatchSheetTeam | null; away: MatchSheetTeam | null };
  reference: MatchSheetReference;
  /** SPP autoritaire par teamPlayerId (calcul officiel + modificateur d'équipe). */
  computedSpp: Record<string, number>;
  /**
   * Haine (X) — jets d'après-match déjà joués sur ce match. Toujours `[]`
   * tant que la feuille n'est pas validée : le D6 est lancé à la validation.
   */
  hateRolls: readonly HateRoll[];
  /**
   * Haine (X) — joueurs candidats au jet, avec les mots-clés de celui qui les
   * a blessés et le mot-clé retenu (choix stocké, sinon premier éligible).
   * DÉRIVÉ des évènements à chaque lecture : une correction de l'auteur d'une
   * sortie change les mots-clés proposés. Vide sur une feuille validée — le
   * jet a déjà eu lieu, c'est `hateRolls` qui en rend compte.
   */
  hateCandidates: readonly HateCandidateView[];
  /**
   * Fraîcheur du gel (ligue, feuille ni validée ni invalidée ; `null`
   * sinon) : une autre feuille d'une des deux équipes validée ou invalidée
   * APRÈS le gel le rend périmé. `refreshable` : la mise à jour est
   * possible maintenant (aucune soumission).
   */
  snapshotFreshness: SnapshotFreshness | null;
  /**
   * Ordre d'achat des coups de pouce : favori (VEA la plus haute, avec de
   * quoi acheter), confirmation « fini mes achats », côté au budget
   * provisoire tant qu'il ne l'a pas donnée. Indicatif, jamais bloquant.
   */
  inducementOrder: InducementOrderState;
}> {
  const ctx = await loadPairingContext(input.pairingId);
  const viewerOwned = ownedSides(ctx, input.userId);
  if (ctx.kind === "friendly" && !viewerOwned.length)
    throw new MatchSheetError("forbidden", "Cette rencontre est privée");
  const side = viewerSide(viewerOwned, input.side);
  const commissioner = await isCommissioner(ctx, input.userId);
  const sheet = await prisma.leagueMatchSheet.findUnique({
    where: sheetWhere(ctx),
    include: { events: { orderBy: { occurredAt: "asc" } } },
  });
  if (!sheet) {
    throw new MatchSheetError("sheet_not_found", "Feuille inexistante");
  }
  const events = ((sheet as { events?: MatchEventInput[] }).events ??
    []) as MatchEventInput[];
  const sheetSnapRaw = sheet as {
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
    journeymenHome?: unknown;
    journeymenAway?: unknown;
  };
  // Filet de sécurité (feuilles antérieures au gel de démarrage, ou dont
  // la capture avait échoué) : on gèle à la PREMIÈRE lecture plutôt que
  // d'attendre la 1re soumission — sinon la feuille afficherait des
  // valeurs live qui bougent d'une consultation à l'autre.
  if (
    sheet.status !== "validated" &&
    (!sheetSnapRaw.rosterSnapshotHome ||
      isHeaderOnlySnapshot(sheetSnapRaw.rosterSnapshotHome) ||
      !sheetSnapRaw.rosterSnapshotAway ||
      isHeaderOnlySnapshot(sheetSnapRaw.rosterSnapshotAway))
  ) {
    const backfill = await captureMatchSnapshots(ctx, sheetSnapRaw);
    if (Object.keys(backfill).length > 0) {
      try {
        if (typeof sheet.revision === "number") {
          const current = await prisma.leagueMatchSheet.updateMany({
            where: { id: sheet.id, revision: sheet.revision },
            data: { ...backfill, revision: { increment: 1 } },
          });
          if (current.count) Object.assign(sheetSnapRaw, backfill, { revision: sheet.revision + 1 });
        } else {
          await prisma.leagueMatchSheet.update({ where: { id: sheet.id }, data: backfill });
          Object.assign(sheetSnapRaw, backfill);
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "unknown";
        serverLog.error(
          `[league-match-sheet] rattrapage du gel à la lecture échoué: ${msg}`,
        );
      }
    }
  }
  const teamsLive = await loadSheetTeams(ctx);
  // Feuille pas encore figée : rafraîchit VE/VEA (la VEA exclut les
  // joueurs absents) — la valeur stockée peut être obsolète (blessure
  // appliquée sans recalcul). Self-healing, best-effort.
  const refreshSide = async (
    team: MatchSheetTeam | null,
    frozen: unknown,
  ): Promise<MatchSheetTeam | null> => {
    if (ctx.kind === "friendly" || !team?.teamId || frozen) return team;
    try {
      const fresh = await updateTeamValues(prisma, team.teamId);
      return {
        ...team,
        teamValue: fresh.teamValue,
        currentValue: fresh.currentValue,
      };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "unknown";
      serverLog.error(`[league-match-sheet] refresh VE/VEA échoué: ${msg}`);
      return team;
    }
  };
  const teamsFresh = {
    home: await refreshSide(teamsLive.home, sheetSnapRaw.rosterSnapshotHome),
    away: await refreshSide(teamsLive.away, sheetSnapRaw.rosterSnapshotAway),
  };
  // Postes du roster lus en base : ils arbitrent le prix et le slug des
  // journaliers (donc la VEA du match et le recrutement post-match).
  const journeymanPositions = await loadJourneymanPositions(teamsFresh);
  // CTV du match : + valeur des journaliers alignés (déjà comptée dans
  // les en-têtes figés, ajoutée en live pour une feuille en saisie).
  const teams = {
    home: withJourneymenValue(
      withFrozenTeamValues(teamsFresh.home, sheetSnapRaw.rosterSnapshotHome),
      "home",
      sheetSnapRaw,
      journeymanPositions.home,
    ),
    away: withJourneymenValue(
      withFrozenTeamValues(teamsFresh.away, sheetSnapRaw.rosterSnapshotAway),
      "away",
      sheetSnapRaw,
      journeymanPositions.away,
    ),
  };
  const summary = summarizeMatchSheet(
    events,
    sheetSummaryOptions(teamsLive, sheet as SheetSummarySource),
  );

  // SPP autoritaire par joueur : meme calcul que celui applique a la
  // validation (calculatePlayerSPP + modificateur d'equipe selon le roster).
  const sheetPrayersForSpp = sheet as {
    prayersHome?: unknown;
    prayersAway?: unknown;
  };
  const computedSpp = await computeSheetSpp({
    summary,
    motmPlayerIds: (sheet as { motmPlayerIds?: unknown }).motmPlayerIds,
    teams,
    prayersHome: sheetPrayersForSpp.prayersHome,
    prayersAway: sheetPrayersForSpp.prayersAway,
  });

  const { list: allowedInducements, pack: inducementPack } =
    await loadLeagueInducementRules(input.pairingId);

  // Journaliers de la VERSION DU MATCH : derives du roster FIGE (la feuille
  // fait foi des le coup d'envoi), du roster courant tant qu'elle ne l'est
  // pas. Ils alimentent les pickers d'events et le roster affiche. Repartir
  // du roster live montrait, une fois le match valide, des journaliers qui
  // n'ont jamais joue cette rencontre : les morts et les blessures « rate le
  // prochain match » que la feuille venait d'appliquer faisaient chuter le
  // nombre de joueurs disponibles — un contingent pour le match SUIVANT.
  const sheetJourneymen = sheet as {
    journeymenHome?: unknown;
    journeymenAway?: unknown;
  };
  const withJourneymen = (
    team: MatchSheetTeam | null,
    side: "home" | "away",
  ): MatchSheetTeam | null => {
    if (!team) return null;
    const choice = parseJourneymenChoices(
      side === "home"
        ? sheetJourneymen.journeymenHome
        : sheetJourneymen.journeymenAway,
    );
    const positions =
      side === "home" ? journeymanPositions.home : journeymanPositions.away;
    const journeymen = deriveMatchJourneymen({
      side,
      roster: team.roster,
      ruleset: team.ruleset,
      players: team.players,
      chosenPosition: choice.position,
      chosenPositions: choice.positions,
      positions,
      frozenRosterSnapshot:
        side === "home"
          ? sheetSnapRaw.rosterSnapshotHome
          : sheetSnapRaw.rosterSnapshotAway,
    });
    return {
      ...team,
      journeymen,
      journeymenOptions: withFrozenLegacyOptions(
        linemanPositionsForRoster(team.roster, team.ruleset, positions),
        journeymen,
      ),
      journeymenChoice: choice.position,
      // Choix EFFECTIF de chaque journalier (le poste réellement dérivé),
      // et pas seulement ce que la feuille a stocké : l'UI peut ainsi
      // pré-sélectionner le bon poste même quand le rang n'a pas de choix
      // propre et retombe sur le défaut.
      journeymenChoices: journeymen.map((j) => j.position),
    };
  };
  // Star Players qui JOUENT le match (coups de pouce d'avant-match et, en
  // coupe, roster d'inscription) : ils doivent apparaître dans les pickers
  // d'acteur / de cible d'évènement.
  const teamsWithStars = await withSheetStarPlayers(
    {
      home: withJourneymen(teams.home, "home"),
      away: withJourneymen(teams.away, "away"),
    },
    sheet as SheetSyntheticColumns,
  );
  // Coupe en `build` : les coups de pouce figés au roster d'inscription sont
  // rappelés par équipe (ils valent pour la rencontre, sans achat).
  const withRegisteredInducements = (
    team: MatchSheetTeam | null,
    frozen: unknown,
  ): MatchSheetTeam | null =>
    team && ctx.kind === "cup" && ctx.rules.inducementMode === "build"
      ? { ...team, registeredInducements: parseSnapshotInducements(frozen) }
      : team;
  const teamsWithJourneymen = {
    home: withRegisteredInducements(
      teamsWithStars.home,
      sheetSnapRaw.rosterSnapshotHome,
    ),
    away: withRegisteredInducements(
      teamsWithStars.away,
      sheetSnapRaw.rosterSnapshotAway,
    ),
  };
  // Joueur releve — « Relever le Mort » (Maitres de la Non-vie) ou Trait
  // Contagieux : pour une equipe qui dispose d'une de ces regles, la feuille
  // expose les adversaires tues relevables, les postes de Trois-quart au
  // choix et le Trois-quart RELEVE (derive du choix stocke), qui rejoint les
  // pickers d'evenements comme un journalier.
  const sheetSynthetic = sheet as SheetSyntheticColumns;
  const deadForHire = deadThisMatch(summary);
  const withRaisedDead = async (
    team: MatchSheetTeam | null,
    side: "home" | "away",
  ): Promise<MatchSheetTeam | null> => {
    if (!team) return team;
    const raise = await sideRaiseSources(
      team,
      side,
      sheetSynthetic,
      side === "home" ? journeymanPositions.home : journeymanPositions.away,
    );
    if (raise.sources.length === 0) return team;
    const view = await raiseDeadSideView({
      side,
      team,
      opponent:
        side === "home" ? teamsWithJourneymen.away : teamsWithJourneymen.home,
      sheet: sheetSynthetic,
      summary,
      positions: journeymanPositions,
      raise,
    });
    const format: GameFormat = isGameFormat(team.format) ? team.format : "bb11";
    return {
      ...team,
      raiseDead: {
        sources: view.sources,
        victims: view.victims,
        positions: view.positions,
        choice: view.choice,
        // Le livre retire les morts AVANT les embauches : la place d'un
        // joueur tue ce match est libre pour le releve.
        canHire: canHireRaisedDead({
          activePlayerCount: team.players.filter(
            (p) => !p.dead && !deadForHire.has(p.id),
          ).length,
          maxPlayers: getFormatConstraints(format).maxPlayers,
        }),
      },
      raisedDead: view.raised,
    };
  };
  const teamsWithRaisedDead = {
    home: await withRaisedDead(teamsWithJourneymen.home, "home"),
    away: await withRaisedDead(teamsWithJourneymen.away, "away"),
  };

  // A63 — expose des gains auto toujours frais : la partie TD et le bonus
  // « sans temporisation » dependent des events, qui peuvent changer apres
  // le pre-match (valeur stockee stale).
  const sheetPopularity = sheet as {
    popularityHome?: number | null;
    popularityAway?: number | null;
  };
  const stalledForRead = computeStalledTeams(events);
  const autoWinnings = computeMatchWinnings({
    popularityHome: sheetPopularity.popularityHome ?? null,
    popularityAway: sheetPopularity.popularityAway ?? null,
    scoreHome: summary.scoreHome,
    scoreAway: summary.scoreAway,
    stalledHome: stalledForRead.home,
    stalledAway: stalledForRead.away,
  });

  // Budget EFFECTIF : la Petite Monnaie de l'outsider inclut la dépense
  // adverse STOCKÉE, comme au PATCH et à la validation.
  const reference = await buildMatchSheetReference(
    teams,
    allowedInducements,
    sheetInducementSpend(sheet as SheetInducementColumns),
    inducementPack,
    deadThisMatch(summary),
    { kind: ctx.kind === "friendly" ? "cup" : ctx.kind, inducementMode: ctx.rules.inducementMode },
  );

  return {
    sheet: {
      ...(sheet as Record<string, unknown>),
      ...(!viewerOwned.length && !commissioner && { engineMatchId: undefined }),
      ...((sheet.status === "submitted_home" || sheet.status === "submitted_away") &&
        sheet.submittedByHomeAt && sheet.submittedByAwayAt && { status: "both_submitted" }),
      winningsHome: autoWinnings.home,
      winningsAway: autoWinnings.away,
    } as typeof sheet,
    summary,
    /**
     * Competition d'origine. `leagueId` / `leagueName` portent la
     * COMPETITION (ligue OU coupe) : c'est `competitionKind` qui dit vers
     * quelle page revenir et quelles regles s'appliquent.
     */
    competitionKind: ctx.kind,
    /** Ce que la validation ecrira (une coupe n'ecrit rien sur les equipes). */
    competitionRules: ctx.rules,
    leagueId: ctx.leagueId,
    leagueName: ctx.leagueName,
    fixture: ctx.fixture,
    teams: teamsWithRaisedDead,
    reference,
    inducementOrder: inducementOrderState({
      favorite: reference.budget.favorite,
      favoriteMaxBudget:
        reference.budget.favorite === "home"
          ? reference.budget.home.maxBudget
          : reference.budget.favorite === "away"
            ? reference.budget.away.maxBudget
            : 0,
      doneHomeAt: (sheet as { inducementsDoneHomeAt?: Date | null })
        .inducementsDoneHomeAt,
      doneAwayAt: (sheet as { inducementsDoneAwayAt?: Date | null })
        .inducementsDoneAwayAt,
      validated: sheet.status === "validated",
    }),
    computedSpp,
    viewerRole: commissioner
      ? "commissioner"
      : side === "home"
        ? "home"
        : side === "away"
          ? "away"
          : "none",
    // Dérivé de `side` (ownerId), pas de `viewerRole` : un commissaire-coach
    // conserve ainsi l'accès aux évolutions de son équipe.
    viewerTeamId:
      side === "home"
        ? (teams.home?.teamId ?? null)
        : side === "away"
          ? (teams.away?.teamId ?? null)
          : null,
    viewerSides: viewerOwned,
    sameOwner: sameOwner(ctx),
    // Le D6 de Haine est lance a la validation : rien a montrer avant.
    hateRolls:
      sheet.status === "validated"
        ? await loadHateRollsForPairing(input.pairingId)
        : [],
    // ... et rien a CHOISIR apres : le mot-cle est fige par le jet.
    hateCandidates:
      sheet.status === "validated"
        ? []
        : buildHateCandidateViews({
            // Seules les blessures qui coutent le match suivant jettent :
            // un mort n'a plus personne a hair, un Amoche revient des le
            // prochain match. Meme predicat qu'a la validation.
            injuries: buildSheetInjuryInputs(
              summary,
              events,
            ).hateInjuries.filter((i) => hateInjuryTriggersRoll(i.injuryType)),
            keywordsByPlayerId:
              await keywordMapFromDerivedTeams(teamsWithRaisedDead),
            choices: parseHateChoices(
              (sheet as { hateChoices?: unknown }).hateChoices,
            ),
          }),
    snapshotFreshness: await loadSnapshotFreshness(ctx, sheet),
  };
}

export async function sheetClock(pairingId: string, userId: string, command?: ClockCommand): Promise<SheetClockView> {
  if (!(await liveFlagEnabled(LIVE_FLAG, userId))) throw new MatchSheetError("forbidden", "Mode Live désactivé");
  const ctx = await loadPairingContext(pairingId);
  const actor = coachSide(ctx, userId) ?? (await isCommissioner(ctx, userId) ? "commissioner" : null);
  if (!actor) throw new MatchSheetError("forbidden", "Horloge réservée aux participants");
  async function read() {
    const sheet = await loadSheetOrThrow(ctx);
    const editable = sheet.status !== "validated" && sheet.status !== "invalidated";
    const clock = (sheet.liveClock ?? null) as SheetClock | null;
    return { sheet, editable, clock };
  }
  if (!command) {
    const { clock, editable } = await read();
    return { clock, editable, now: Date.now() };
  }
  return withSheetWrite(ctx, async () => {
    const { sheet, editable, clock } = await read();
    if (!editable) throw new MatchSheetError("invalid_status", "Feuille clôturée");
    let defaults;
    if (command.action === "start") {
      const teams = await prisma.team.findMany({
        where: { id: { in: [ctx.homeTeamId, ctx.awayTeamId] } },
        select: { id: true, format: true, rerolls: true },
      }) as { id: string; format: string; rerolls: number }[];
      const home = teams.find(t => t.id === ctx.homeTeamId);
      const away = teams.find(t => t.id === ctx.awayTeamId);
      defaults = {
        limit: home?.format === "sevens" ? 6 : 8,
        initial: {
          home: parseFrozenTeamValues(sheet.rosterSnapshotHome)?.rerolls ?? home?.rerolls ?? 0,
          away: parseFrozenTeamValues(sheet.rosterSnapshotAway)?.rerolls ?? away?.rerolls ?? 0,
        },
      };
    }
    const now = Date.now();
    try {
      const next = advanceClock(clock, command, now, actor, defaults);
      await prisma.leagueMatchSheet.update({ where: { id: sheet.id }, data: { liveClock: next } });
      return { clock: next, editable, now };
    } catch (error) {
      if (error instanceof ClockConflict) throw new MatchSheetError("sheet_conflict", error.message);
      throw error;
    }
  });
}

function requireFinishedImport(sheet: {
  engineMatchId?: string | null;
  engineImportedAt?: Date | null;
}) {
  if (sheet.engineMatchId && !sheet.engineImportedAt)
    throw new MatchSheetError(
      "sheet_conflict",
      "Partie en ligne liée. Importez le résultat ou détachez la partie avant de poursuivre.",
    );
}

export async function connectEngineSheet(input: {
  pairingId: string;
  userId: string;
  matchId: string | null;
  contentRevision: number;
}) {
  const ctx = await loadPairingContext(input.pairingId);
  if (
    !coachSide(ctx, input.userId) &&
    !(await isCommissioner(ctx, input.userId))
  )
    throw new MatchSheetError("forbidden", "Accès réservé aux participants.");
  return applyEngineSheet(ctx, input.matchId, input.contentRevision);
}

async function applyEngineSheet(
  ctx: PairingContext,
  matchId: string | null,
  revision?: number,
) {
  try {
    return await withSheetWrite(ctx, async () => {
      const sheet = await loadSheetOrThrow(ctx);
      if (matchId && sheet.engineMatchId === matchId && sheet.engineImportedAt)
        return { imported: true };
      if (
        sheet.status !== "draft" ||
        sheet.submittedByHomeAt ||
        sheet.submittedByAwayAt ||
        sheet.engineImportedAt
      )
        throw new MatchSheetError(
          "sheet_conflict",
          "Une feuille signée, invalidée ou déjà importée ne peut pas être remplacée.",
        );
      checkContentRevision(revision, sheet.contentRevision);
      if (matchId && revision === undefined && !sheet.engineMatchId) {
        const source = await prisma.match.findUnique({
          where: { id: matchId },
          select: { leaguePairingId: true },
        });
        if (source?.leaguePairingId !== ctx.pairingId)
          return { imported: false };
      }
      if (!matchId) {
        if (!sheet.engineMatchId) return { imported: false };
        await prisma.leagueMatchSheet.update({
          where: { id: sheet.id },
          data: { engineMatchId: null, contentRevision: { increment: 1 } },
        });
        return { imported: false };
      }
      if (
        (sheet.engineMatchId && sheet.engineMatchId !== matchId) ||
        sheet.forfeitSide ||
        parseStringArray(sheet.motmPlayerIds).length ||
        (await prisma.leagueMatchEvent.count({
          where: { matchSheetId: sheet.id },
        }))
      )
        throw new MatchSheetError(
          "sheet_conflict",
          "Le journal doit être vide et sans forfait ni JDM.",
        );
      // Avoid missing the terminal move when it commits during linking.
      await lockActiveMatch(prisma, matchId);
      const match = await prisma.match.findUnique({
        where: { id: matchId },
        select: {
          mode: true,
          status: true,
          aiOpponent: true,
          cancelledAt: true,
          forfeitedAt: true,
          forfeitWinnerSide: true,
          leagueSeasonId: true,
          leagueScoredAt: true,
          leaguePairingId: true,
          teamSelections: {
            orderBy: { createdAt: "asc" },
            select: { teamId: true, userId: true, createdAt: true },
          },
          turns: {
            orderBy: { number: "desc" },
            take: 1,
            select: { payload: true },
          },
        },
      });
      if (
        !match ||
        match.aiOpponent ||
        match.cancelledAt ||
        match.leagueScoredAt ||
        !["async", "realtime"].includes(match.mode) ||
        !["active", "prematch-setup", "ended"].includes(match.status) ||
        (match.leagueSeasonId && !match.leaguePairingId) ||
        (match.leaguePairingId &&
          (ctx.kind !== "league" || match.leaguePairingId !== ctx.pairingId))
      )
        throw new MatchSheetError(
          "sheet_conflict",
          "Partie indisponible ou résultat déjà comptabilisé.",
        );
      const sides = engineSides(ctx, match.teamSelections);
      if (match.status === "active" || match.status === "prematch-setup") {
        if (!sheet.engineMatchId) {
          await prisma.leagueMatchSheet.update({
            where: { id: sheet.id },
            data: { engineMatchId: matchId, contentRevision: { increment: 1 } },
          });
          if (ctx.kind === "league")
            await markPairingPredictionsClosed(ctx.pairingId);
          else if (ctx.kind === "cup")
            await markCupPairingPredictionsClosed(ctx.pairingId);
        }
        return { imported: false };
      }
      const payload = match.turns[0]?.payload;
      const winner = match.forfeitedAt
        ? match.forfeitWinnerSide
        : payload?.type === "forfeit"
          ? payload.gameState?.matchResult?.winner
          : null;
      if ((match.forfeitedAt || payload?.type === "forfeit") && !winner)
        throw new ProjectionError("Forfait sans vainqueur.");
      const { events, motmPlayerIds, forfeitSide } = projectEngineResult(
        payload?.gameState,
        sides,
        {
          home: parseRosterSnapshot(sheet.rosterSnapshotHome)?.players ?? [],
          away: parseRosterSnapshot(sheet.rosterSnapshotAway)?.players ?? [],
        },
        winner,
      );
      const now = new Date();
      await prisma.leagueMatchSheet.update({
        where: { id: sheet.id },
        data: {
          engineMatchId: matchId,
          engineImportedAt: now,
          contentRevision: { increment: 1 },
          forfeitSide,
          motmPlayerIds,
        },
      });
      if (events.length)
        await prisma.leagueMatchEvent.createMany({
          data: events.map((event, index) => ({
            ...event,
            matchSheetId: sheet.id,
            occurredAt: new Date(now.getTime() + index - events.length),
            meta: { ...event.meta, source: "engine" },
          })),
        });
      // La validation du commissaire crée son Match comptable. Libérer la FK
      // unique seulement après avoir conservé l'identité de la partie source.
      if (match.leaguePairingId) {
        const result = await prisma.match.updateMany({
          where: {
            id: matchId,
            leaguePairingId: ctx.pairingId,
            leagueScoredAt: null,
            status: "ended",
            cancelledAt: null,
          },
          // La feuille garde le lien de provenance. Seul le match comptable
          // doit rester éligible à recordLeagueMatchResult et aux classements.
          data: { leaguePairingId: null, leagueRoundId: null, leagueSeasonId: null },
        });
        if (!result.count)
          throw new MatchSheetError("sheet_conflict", "Le résultat a changé.");
      }
      if (ctx.kind === "league")
        await markPairingPredictionsClosed(ctx.pairingId);
      else if (ctx.kind === "cup")
        await markCupPairingPredictionsClosed(ctx.pairingId);
      return { imported: true };
    });
  } catch (e) {
    if (e instanceof ProjectionError)
      throw new MatchSheetError("sheet_conflict", e.message);
    if (e instanceof Error && "code" in e && e.code === "P2002")
      throw new MatchSheetError(
        "sheet_conflict",
        "Cette partie est déjà liée à une autre feuille.",
      );
    throw e;
  }
}

// Toujours après le commit moteur. Une erreur laisse la partie terminée et
// le bouton d'import disponible pour une nouvelle tentative.
export async function finishEngineSheet(matchId: string) {
  const sheet = await prisma.leagueMatchSheet.findUnique({
    where: { engineMatchId: matchId },
    select: {
      engineImportedAt: true,
      pairingId: true,
      cupPairingId: true,
      friendlyId: true,
    },
  });
  if (sheet?.engineImportedAt) return;
  let id = sheet?.pairingId ?? sheet?.cupPairingId ?? sheet?.friendlyId;
  if (!id) {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: {
        leaguePairingId: true,
        leagueScoredAt: true,
        aiOpponent: true,
        mode: true,
      },
    });
    if (
      !match?.leaguePairingId ||
      match.leagueScoredAt ||
      match.aiOpponent ||
      match.mode === "offline"
    )
      return;
    id = match.leaguePairingId;
    const ctx = await loadPairingContext(id);
    if (!(await liveFlagEnabled("online_play", ctx.homeOwnerId))) return "disabled" as const;
    await createMatchSheet({ pairingId: id, userId: ctx.homeOwnerId });
  }
  await applyEngineSheet(await loadPairingContext(id), matchId);
}
