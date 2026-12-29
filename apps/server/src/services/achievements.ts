/**
 * N.7 — Systeme d'achievements (succes).
 *
 * Catalogue statique + persistance d'unlocks par utilisateur.
 * L'evaluation est lazy : chaque appel a `getUserAchievements` recalcule les
 * stats agregees, unlock les achievements nouvellement satisfaits, puis
 * renvoie la liste complete avec statut verrouille/deverouille.
 *
 * Les achievements sont volontairement simples et bases sur des donnees deja
 * tracees (matches termines, score, casualties via matchStats, amities
 * acceptees, rosters distincts joues).
 */

import { prisma } from "../prisma";
import {
  EMPTY_USER_PREDICTION_STATS,
  computeUserPredictionStats,
  type UserPredictionStats,
} from "./league-predictions-core";
import { serverLog } from "../utils/server-log";
import {
  summarizeCompetitionAchievementStats,
  type CompetitionAchievementStats,
  type CupMatchForAchievements,
  type LeagueMatchForAchievements,
} from "./achievement-competition-stats";
import { OFFLINE_MATCH_MODE } from "./match-modes";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AchievementCategory =
  | "matches"
  | "scoring"
  | "casualties"
  | "social"
  | "rosters"
  | "leagues"
  | "predictions";

export interface UserAchievementStats {
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  touchdowns: number;
  casualties: number;
  friendsCount: number;
  rostersPlayed: Set<string>;
  winsByRoster: Map<string, number>;
  /**
   * L2.D — Nombre de ligues creees par l'utilisateur qui ont au moins une
   * saison terminee (status "completed"). Sert au succes "commissaire".
   */
  leaguesCommissioned: number;
  /** Pronostics de ligue : bons résultats (scores exacts compris). */
  predictionsCorrect: number;
  predictionsExact: number;
  /** Saisons clôturées terminées en tête du groupe Coachs / Tribunes. */
  oracleTitles: number;
  standsOracleTitles: number;
}

export interface AchievementDefinition {
  slug: string;
  nameFr: string;
  nameEn: string;
  descriptionFr: string;
  descriptionEn: string;
  category: AchievementCategory;
  icon: string;
  predicate: (stats: UserAchievementStats) => boolean;
}

export interface AchievementView {
  slug: string;
  nameFr: string;
  nameEn: string;
  descriptionFr: string;
  descriptionEn: string;
  category: AchievementCategory;
  icon: string;
  unlocked: boolean;
  unlockedAt: Date | null;
}

export interface UserAchievementsResult {
  stats: Omit<UserAchievementStats, "rostersPlayed" | "winsByRoster"> & {
    rostersPlayed: string[];
    winsByRoster: Record<string, number>;
  };
  achievements: AchievementView[];
  /**
   * S26.2a — Slugs unlocked during this read. Empty when nothing changed.
   * Consumed by the client to fire toast notifications in real time.
   */
  newlyUnlocked: string[];
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

const MILESTONE_MATCHES: Array<[string, number, string, string, string]> = [
  ["first-match", 1, "Premier pas", "First step", "Jouer son premier match"],
  ["matches-10", 10, "Vétéran", "Veteran", "Jouer 10 matchs"],
  ["matches-50", 50, "Endurant", "Enduring", "Jouer 50 matchs"],
  ["matches-100", 100, "Légende", "Legend", "Jouer 100 matchs"],
];

const MILESTONE_WINS: Array<[string, number, string, string, string]> = [
  ["first-win", 1, "Première victoire", "First win", "Remporter un match"],
  ["wins-10", 10, "Conquérant", "Conqueror", "Remporter 10 matchs"],
  ["wins-50", 50, "Champion", "Champion", "Remporter 50 matchs"],
];

const MILESTONE_TOUCHDOWNS: Array<[string, number, string, string, string]> = [
  ["first-td", 1, "Premier touchdown", "First touchdown", "Marquer un touchdown"],
  ["td-50", 50, "Marqueur", "Scorer", "Marquer 50 touchdowns"],
  ["td-100", 100, "Légende du score", "Scoring legend", "Marquer 100 touchdowns"],
];

const MILESTONE_CASUALTIES: Array<[string, number, string, string, string]> = [
  ["first-cas", 1, "Premier sang", "First blood", "Infliger une sortie"],
  ["cas-25", 25, "Brutal", "Brutal", "Infliger 25 sorties"],
  ["cas-100", 100, "Boucher", "Butcher", "Infliger 100 sorties"],
];

/**
 * Priority rosters (Sprint 13/14 MVP scope): each gets two achievements —
 *  - `roster-<slug>` (Pionnier/Pioneer) : play one match with the team
 *  - `master-<slug>` (Maître/Master) : win N.8-threshold matches with the team
 *
 * Tuple : [roster slug, FR team name, EN team name]
 */
const PRIORITY_ROSTERS: Array<[string, string, string]> = [
  ["skaven", "Skavens", "Skaven"],
  ["lizardmen", "Hommes-Lézards", "Lizardmen"],
  ["dwarf", "Nains", "Dwarf"],
  ["gnome", "Gnomes", "Gnome"],
  ["imperial_nobility", "Noblesse Impériale", "Imperial Nobility"],
];

/** Minimum wins with a priority roster required to earn its Master badge. */
export const MASTER_ROSTER_WINS_THRESHOLD = 5;

function buildCatalog(): AchievementDefinition[] {
  const catalog: AchievementDefinition[] = [];

  for (const [slug, threshold, nameFr, nameEn, descFr] of MILESTONE_MATCHES) {
    catalog.push({
      slug,
      nameFr,
      nameEn,
      descriptionFr: descFr,
      descriptionEn: `Play ${threshold} match${threshold > 1 ? "es" : ""}`,
      category: "matches",
      icon: "🎯",
      predicate: (s) => s.matchesPlayed >= threshold,
    });
  }

  for (const [slug, threshold, nameFr, nameEn, descFr] of MILESTONE_WINS) {
    catalog.push({
      slug,
      nameFr,
      nameEn,
      descriptionFr: descFr,
      descriptionEn: `Win ${threshold} match${threshold > 1 ? "es" : ""}`,
      category: "matches",
      icon: "🏆",
      predicate: (s) => s.wins >= threshold,
    });
  }

  for (const [slug, threshold, nameFr, nameEn, descFr] of MILESTONE_TOUCHDOWNS) {
    catalog.push({
      slug,
      nameFr,
      nameEn,
      descriptionFr: descFr,
      descriptionEn: `Score ${threshold} touchdown${threshold > 1 ? "s" : ""}`,
      category: "scoring",
      icon: "🏈",
      predicate: (s) => s.touchdowns >= threshold,
    });
  }

  for (const [slug, threshold, nameFr, nameEn, descFr] of MILESTONE_CASUALTIES) {
    catalog.push({
      slug,
      nameFr,
      nameEn,
      descriptionFr: descFr,
      descriptionEn: `Inflict ${threshold} casualt${threshold > 1 ? "ies" : "y"}`,
      category: "casualties",
      icon: "💀",
      predicate: (s) => s.casualties >= threshold,
    });
  }

  catalog.push({
    slug: "first-friend",
    nameFr: "Premier ami",
    nameEn: "First friend",
    descriptionFr: "Avoir un ami accepté",
    descriptionEn: "Have an accepted friend",
    category: "social",
    icon: "🤝",
    predicate: (s) => s.friendsCount >= 1,
  });
  catalog.push({
    slug: "friends-5",
    nameFr: "Cercle proche",
    nameEn: "Inner circle",
    descriptionFr: "Avoir 5 amis acceptés",
    descriptionEn: "Have 5 accepted friends",
    category: "social",
    icon: "👥",
    predicate: (s) => s.friendsCount >= 5,
  });

  // L2.D — Succes de commissaire : terminer une ligue dont on est le
  // createur (au moins une saison passee en "completed").
  catalog.push({
    slug: "commissioner",
    nameFr: "Commissaire",
    nameEn: "Commissioner",
    descriptionFr: "Terminer une ligue dont vous etes le createur",
    descriptionEn: "Complete a league you created",
    category: "leagues",
    icon: "🏆",
    predicate: (s) => s.leaguesCommissioned >= 1,
  });

  // Pronostics de ligue (cf. `league-predictions-core`). Les deux titres se
  // lisent sur des saisons CLÔTURÉES, avec la même fonction que le palmarès.
  catalog.push(
    {
      slug: "prediction-first-correct",
      nameFr: "Premier pronostic juste",
      nameEn: "First correct prediction",
      descriptionFr: "Trouver le bon résultat d'une rencontre de ligue",
      descriptionEn: "Call the right result of a league match",
      category: "predictions",
      icon: "🔮",
      predicate: (s) => s.predictionsCorrect >= 1,
    },
    {
      slug: "predictions-correct-10",
      nameFr: "Devin",
      nameEn: "Seer",
      descriptionFr: "Trouver 10 bons résultats de rencontres de ligue",
      descriptionEn: "Call 10 right results of league matches",
      category: "predictions",
      icon: "🔮",
      predicate: (s) => s.predictionsCorrect >= 10,
    },
    {
      slug: "prediction-exact-score",
      nameFr: "Score exact",
      nameEn: "Exact score",
      descriptionFr: "Prédire le score exact d'une rencontre de ligue",
      descriptionEn: "Predict the exact score of a league match",
      category: "predictions",
      icon: "🎯",
      predicate: (s) => s.predictionsExact >= 1,
    },
    {
      slug: "season-oracle",
      nameFr: "Oracle de la saison",
      nameEn: "Season oracle",
      descriptionFr:
        "Finir premier des coachs au classement des pronostics d'une saison",
      descriptionEn: "Top the coaches' prediction table of a league season",
      category: "predictions",
      icon: "🏅",
      predicate: (s) => s.oracleTitles >= 1,
    },
    {
      slug: "stands-oracle",
      nameFr: "Oracle des tribunes",
      nameEn: "Stands oracle",
      descriptionFr:
        "Finir premier des tribunes au classement des pronostics d'une saison",
      descriptionEn: "Top the stands' prediction table of a league season",
      category: "predictions",
      icon: "📣",
      predicate: (s) => s.standsOracleTitles >= 1,
    },
  );

  for (const [roster, nameFr, nameEn] of PRIORITY_ROSTERS) {
    catalog.push({
      slug: `roster-${roster}`,
      nameFr: `Pionnier des ${nameFr}`,
      nameEn: `${nameEn} pioneer`,
      descriptionFr: `Jouer un match avec l'équipe ${nameFr}`,
      descriptionEn: `Play a match with the ${nameEn} team`,
      category: "rosters",
      icon: "⚔️",
      predicate: (s) => s.rostersPlayed.has(roster),
    });
    catalog.push({
      slug: `master-${roster}`,
      nameFr: `Maître des ${nameFr}`,
      nameEn: `${nameEn} master`,
      descriptionFr: `Gagner ${MASTER_ROSTER_WINS_THRESHOLD} matchs avec l'équipe ${nameFr}`,
      descriptionEn: `Win ${MASTER_ROSTER_WINS_THRESHOLD} matches with the ${nameEn} team`,
      category: "rosters",
      icon: "👑",
      predicate: (s) =>
        (s.winsByRoster.get(roster) ?? 0) >= MASTER_ROSTER_WINS_THRESHOLD,
    });
  }

  return catalog;
}

export const ACHIEVEMENTS_CATALOG: readonly AchievementDefinition[] = buildCatalog();

// ---------------------------------------------------------------------------
// Pure evaluation
// ---------------------------------------------------------------------------

export function evaluateAchievements(
  stats: UserAchievementStats,
  alreadyUnlocked: ReadonlySet<string>,
): string[] {
  const newly: string[] = [];
  for (const def of ACHIEVEMENTS_CATALOG) {
    if (alreadyUnlocked.has(def.slug)) continue;
    if (def.predicate(stats)) newly.push(def.slug);
  }
  return newly;
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

/** Violation d'unicité Prisma (P2002), sans dépendre de la classe d'erreur. */
function isUniqueViolation(e: unknown): boolean {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { code?: unknown }).code === "P2002"
  );
}

/**
 * Persiste des succès débloqués, de façon idempotente.
 *
 * Un `upsert` par succès plutôt que `createMany({ skipDuplicates })` :
 * l'option n'existe pas sur SQLite (miroir de test), où tout déblocage
 * faisait échouer `GET /achievements` en 500. Un déblocage reste rare
 * (quelques succès au plus par lecture), et une course entre deux lectures
 * concurrentes (P2002) veut simplement dire « déjà débloqué ».
 */
export async function unlockAchievements(
  userId: string,
  slugs: ReadonlyArray<string>,
): Promise<void> {
  for (const slug of slugs) {
    try {
      await (prisma as any).userAchievement.upsert({
        where: { userId_slug: { userId, slug } },
        create: { userId, slug },
        update: {},
      });
    } catch (e: unknown) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
}

// ---------------------------------------------------------------------------
// Stats aggregation from Prisma
// ---------------------------------------------------------------------------

interface RawSelection {
  id: string;
  userId: string;
  teamRef: { roster: string } | null;
  match: {
    id: string;
    status: string;
    /** Match de LIGUE déjà reporté au classement : compté par la ligue. */
    leagueScoredAt?: Date | string | null;
    leagueSeasonId?: string | null;
    mode?: string;
    aiOpponent?: boolean;
    forfeitedAt?: Date | string | null;
    cancelledAt?: Date | string | null;
    turns: Array<{ payload: unknown }>;
    teamSelections: Array<{ id: string; userId: string }>;
  };
}

interface RawGameState {
  score?: { teamA?: number; teamB?: number };
  players?: Array<{ id: string; team?: string }>;
  matchStats?: Record<
    string,
    {
      touchdowns?: number;
      casualties?: number;
      completions?: number;
      interceptions?: number;
    }
  >;
}

function parseGameState(raw: unknown): RawGameState | null {
  if (!raw || typeof raw !== "object") return null;
  const payload = raw as { gameState?: unknown };
  const gs = payload.gameState;
  if (!gs) return null;
  if (typeof gs === "string") {
    try {
      return JSON.parse(gs) as RawGameState;
    } catch {
      return null;
    }
  }
  return gs as RawGameState;
}

const EMPTY_COMPETITION_STATS: CompetitionAchievementStats = {
  matchesPlayed: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  touchdowns: 0,
  casualties: 0,
  rostersPlayed: new Set(),
  winsByRoster: new Map(),
};

/**
 * Ligue + coupe des équipes du coach (cf. `achievement-competition-stats`).
 * Best-effort : un échec prive des seuls succès de compétition.
 */
async function computeCompetitionStats(
  userId: string,
  strict = false,
): Promise<{ league: CompetitionAchievementStats; cup: CompetitionAchievementStats }> {
  try {
    const teams = (await (prisma as any).team.findMany({
      where: { ownerId: userId },
      select: { id: true, roster: true },
    })) as Array<{ id: string; roster: string }>;
    if (teams.length === 0) return { league: EMPTY_COMPETITION_STATS, cup: EMPTY_COMPETITION_STATS };
    const teamIds = teams.map((t) => t.id);
    const [leagueRows, cupMatches] = (await Promise.all([
      // Résultats de ligue validés (feuille ou saisie du commissaire) : leur
      // Match offline. Un forfait n'en crée pas — cf. module.
      (prisma as any).match.findMany({
        where: {
          mode: OFFLINE_MATCH_MODE,
          forfeitedAt: null,
          cancelledAt: null,
          leagueScoredAt: { not: null },
          leaguePairing: {
            OR: [
              { homeParticipant: { teamId: { in: teamIds } } },
              { awayParticipant: { teamId: { in: teamIds } } },
            ],
          },
        },
        select: {
          offlineResultInput: true,
          leaguePairing: {
            select: {
              homeParticipant: { select: { teamId: true } },
              awayParticipant: { select: { teamId: true } },
            },
          },
        },
      }),
      (prisma as any).localMatch.findMany({
        where: {
          status: "completed",
          AND: [
            { OR: [{ cupId: { not: null } }, { cupPairingId: { not: null } }] },
            { OR: [{ teamAId: { in: teamIds } }, { teamBId: { in: teamIds } }] },
          ],
        },
        select: {
          teamAId: true,
          teamBId: true,
          scoreTeamA: true,
          scoreTeamB: true,
          actions: {
            select: {
              playerTeam: true,
              actionType: true,
              armorBroken: true,
              opponentState: true,
            },
          },
        },
      }),
    ])) as [
      Array<{
        offlineResultInput: unknown;
        leaguePairing: {
          homeParticipant: { teamId: string } | null;
          awayParticipant: { teamId: string } | null;
        } | null;
      }>,
      CupMatchForAchievements[],
    ];
    const leagueMatches: LeagueMatchForAchievements[] = leagueRows.map((m) => ({
      homeTeamId: m.leaguePairing?.homeParticipant?.teamId ?? null,
      awayTeamId: m.leaguePairing?.awayParticipant?.teamId ?? null,
      offlineResultInput: m.offlineResultInput,
    }));
    return { league: summarizeCompetitionAchievementStats({ teams, leagueMatches, cupMatches: [] }), cup: summarizeCompetitionAchievementStats({ teams, leagueMatches: [], cupMatches }) };
  } catch (e: unknown) {
    serverLog.error(`[achievements] stats de competition indisponibles user=${userId}`, e);
    if (strict) throw e;
    return { league: EMPTY_COMPETITION_STATS, cup: EMPTY_COMPETITION_STATS };
  }
}

export interface CoachMatchStats {
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  touchdowns: number;
  casualties: number;
  rostersPlayed: Set<string>;
  winsByRoster: Map<string, number>;
  onlineMatches: number;
  leagueMatches: number;
  cupMatches: number;
}

/** Read-only career stats. Strict consumers must not present DB errors as zeroes. */
export async function computeCoachMatchStats(userId: string, strictCompetition = false): Promise<CoachMatchStats> {
  const selections = (await (prisma as any).teamSelection.findMany({
    where: { userId, match: { status: "ended", mode: { not: OFFLINE_MATCH_MODE }, aiOpponent: false, forfeitedAt: null, cancelledAt: null, OR: [{ leagueSeasonId: null }, { leagueScoredAt: { not: null } }] } },
    include: {
      teamRef: { select: { roster: true } },
      match: {
        include: {
          turns: { orderBy: { number: "desc" }, take: 1 },
          teamSelections: {
            select: { id: true, userId: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  })) as RawSelection[];

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let touchdowns = 0;
  let casualties = 0;
  const rostersPlayed = new Set<string>();
  const winsByRoster = new Map<string, number>();

  // Offline and online sources are disjoint. A validated online league
  // match counts once in the league category, never again as offline.
  const onlineSelections = selections.filter(({ match }) =>
    match?.status === "ended" && match.mode !== OFFLINE_MATCH_MODE &&
    !match.aiOpponent && !match.forfeitedAt && !match.cancelledAt &&
    (match.leagueSeasonId ? !!match.leagueScoredAt : !match.leagueScoredAt),
  );
  const counted = new Set<string>();
  let onlineLeagueMatches = 0;
  for (const sel of onlineSelections) {
    const allSels = sel.match.teamSelections;
    if (allSels.length !== 2 || allSels[0].userId === allSels[1].userId) continue;
    const sideIndex = allSels.findIndex(s => s.id === sel.id && s.userId === userId);
    if (sideIndex < 0 || counted.has(sel.match.id)) continue;
    const teamSide = sideIndex === 0 ? "A" : "B";
    const roster = sel.teamRef?.roster;
    const lastTurn = sel.match.turns[0];
    const gs = lastTurn ? parseGameState(lastTurn.payload) : null;
    const scoreA = gs?.score?.teamA, scoreB = gs?.score?.teamB;
    if (!gs || typeof scoreA !== "number" || typeof scoreB !== "number" ||
      !Number.isInteger(scoreA) || !Number.isInteger(scoreB) || scoreA < 0 || scoreB < 0) continue;
    counted.add(sel.match.id);
    if (sel.match.leagueSeasonId) onlineLeagueMatches++;
    if (roster) rostersPlayed.add(roster);
    const myScore = teamSide === "A" ? scoreA : scoreB;
    const oppScore = teamSide === "A" ? scoreB : scoreA;

    touchdowns += myScore;
    if (myScore > oppScore) {
      wins += 1;
      if (roster) {
        winsByRoster.set(roster, (winsByRoster.get(roster) ?? 0) + 1);
      }
    } else if (myScore < oppScore) losses += 1;
    else draws += 1;

    const players = gs.players ?? [];
    const matchStats = gs.matchStats ?? {};
    for (const p of players) {
      if (p.team !== teamSide) continue;
      const s = matchStats[p.id];
      if (!s) continue;
      casualties += s.casualties ?? 0;
    }
  }

  const onlineMatches = wins + draws + losses - onlineLeagueMatches;
  const { league, cup } = await computeCompetitionStats(userId, strictCompetition);
  for (const stats of [league, cup]) {
    wins += stats.wins; draws += stats.draws; losses += stats.losses;
    touchdowns += stats.touchdowns; casualties += stats.casualties;
    for (const roster of stats.rostersPlayed) rostersPlayed.add(roster);
    for (const [roster, count] of stats.winsByRoster) winsByRoster.set(roster, (winsByRoster.get(roster) ?? 0) + count);
  }
  return { matchesPlayed: wins + draws + losses, wins, draws, losses, touchdowns, casualties,
    rostersPlayed, winsByRoster, onlineMatches, leagueMatches: league.matchesPlayed + onlineLeagueMatches, cupMatches: cup.matchesPlayed };
}

export async function computeUserStats(userId: string): Promise<UserAchievementStats> {
  const { onlineMatches: _online, leagueMatches: _league, cupMatches: _cup, ...matchStats } = await computeCoachMatchStats(userId);
  const friendsCount = (await (prisma as any).friendship.count({
    where: {
      status: "accepted",
      OR: [{ requesterId: userId }, { receiverId: userId }],
    },
  })) as number;

  // L2.D — ligues creees par l'utilisateur avec >= 1 saison terminee.
  const leaguesCommissioned = (await (prisma as any).league.count({
    where: {
      creatorId: userId,
      seasons: { some: { status: "completed" } },
    },
  })) as number;

  // Pronostics : best-effort, un échec ne prive pas des autres succès.
  let predictions: UserPredictionStats = EMPTY_USER_PREDICTION_STATS;
  try {
    predictions = await computeUserPredictionStats(userId);
  } catch (e: unknown) {
    serverLog.error(`[achievements] stats de pronostic indisponibles user=${userId}`, e);
  }

  return { ...matchStats, friendsCount, leaguesCommissioned, predictionsCorrect: predictions.correct,
    predictionsExact: predictions.exact, oracleTitles: predictions.oracleTitles, standsOracleTitles: predictions.standsOracleTitles };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function getUserAchievements(
  userId: string,
): Promise<UserAchievementsResult> {
  const priorRows = (await (prisma as any).userAchievement.findMany({
    where: { userId },
    select: { slug: true, unlockedAt: true },
  })) as Array<{ slug: string; unlockedAt: Date }>;
  const priorSet = new Set(priorRows.map((r) => r.slug));

  const stats = await computeUserStats(userId);
  const newly = evaluateAchievements(stats, priorSet);

  let latestRows = priorRows;
  if (newly.length > 0) {
    await unlockAchievements(userId, newly);
    latestRows = (await (prisma as any).userAchievement.findMany({
      where: { userId },
      select: { slug: true, unlockedAt: true },
    })) as Array<{ slug: string; unlockedAt: Date }>;
  }

  const byslug = new Map(
    latestRows.map((r) => [r.slug, r.unlockedAt] as const),
  );

  const achievements: AchievementView[] = ACHIEVEMENTS_CATALOG.map((def) => {
    const unlockedAt = byslug.get(def.slug) ?? null;
    return {
      slug: def.slug,
      nameFr: def.nameFr,
      nameEn: def.nameEn,
      descriptionFr: def.descriptionFr,
      descriptionEn: def.descriptionEn,
      category: def.category,
      icon: def.icon,
      unlocked: unlockedAt !== null,
      unlockedAt,
    };
  });

  return {
    stats: {
      matchesPlayed: stats.matchesPlayed,
      wins: stats.wins,
      draws: stats.draws,
      losses: stats.losses,
      touchdowns: stats.touchdowns,
      casualties: stats.casualties,
      friendsCount: stats.friendsCount,
      leaguesCommissioned: stats.leaguesCommissioned,
      predictionsCorrect: stats.predictionsCorrect,
      predictionsExact: stats.predictionsExact,
      oracleTitles: stats.oracleTitles,
      standsOracleTitles: stats.standsOracleTitles,
      rostersPlayed: Array.from(stats.rostersPlayed),
      winsByRoster: Object.fromEntries(stats.winsByRoster),
    },
    achievements,
    newlyUnlocked: newly,
  };
}
