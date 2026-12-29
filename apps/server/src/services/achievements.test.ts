import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../prisma", () => ({
  prisma: {
    userAchievement: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    teamSelection: {
      findMany: vi.fn(),
    },
    friendship: {
      count: vi.fn(),
    },
    league: {
      count: vi.fn(),
    },
    // Ligue + coupe des équipes du coach (achievement-competition-stats).
    team: {
      findMany: vi.fn(async () => []),
    },
    // Résultats de ligue validés : leur Match offline.
    match: {
      findMany: vi.fn(async () => []),
    },
    localMatch: {
      findMany: vi.fn(async () => []),
    },
  },
}));

// Statistiques de pronostic : calculées à part (league-predictions-core).
vi.mock("./league-predictions-core", () => ({
  EMPTY_USER_PREDICTION_STATS: {
    correct: 0,
    exact: 0,
    oracleTitles: 0,
    standsOracleTitles: 0,
  },
  computeUserPredictionStats: vi.fn(),
}));
vi.mock("../utils/server-log", () => ({
  serverLog: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { prisma } from "../prisma";
import { computeUserPredictionStats } from "./league-predictions-core";
import {
  ACHIEVEMENTS_CATALOG,
  evaluateAchievements,
  unlockAchievements,
  getUserAchievements,
  computeCoachMatchStats,
  type UserAchievementStats,
} from "./achievements";

const mockPrisma = prisma as any;

const baseStats = (
  overrides: Partial<UserAchievementStats> = {},
): UserAchievementStats => ({
  matchesPlayed: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  touchdowns: 0,
  casualties: 0,
  friendsCount: 0,
  rostersPlayed: new Set<string>(),
  winsByRoster: new Map<string, number>(),
  leaguesCommissioned: 0,
  predictionsCorrect: 0,
  predictionsExact: 0,
  oracleTitles: 0,
  standsOracleTitles: 0,
  ...overrides,
});

const mockPredictionStats = computeUserPredictionStats as ReturnType<
  typeof vi.fn
>;

describe("Rule: succès des pronostics", () => {
  it.each([
    ["prediction-first-correct", { predictionsCorrect: 1 }],
    ["predictions-correct-10", { predictionsCorrect: 10 }],
    ["prediction-exact-score", { predictionsExact: 1 }],
    ["season-oracle", { oracleTitles: 1 }],
    ["stands-oracle", { standsOracleTitles: 1 }],
  ] as const)("débloque %s", (slug, overrides) => {
    const def = ACHIEVEMENTS_CATALOG.find((a) => a.slug === slug);
    expect(def?.category).toBe("predictions");
    expect(def!.predicate(baseStats(overrides))).toBe(true);
    expect(def!.predicate(baseStats())).toBe(false);
  });

  it("n'accorde « Devin » qu'à dix bons résultats", () => {
    const def = ACHIEVEMENTS_CATALOG.find(
      (a) => a.slug === "predictions-correct-10",
    );
    expect(def!.predicate(baseStats({ predictionsCorrect: 9 }))).toBe(false);
  });
});

describe("Rule: Achievements catalog", () => {
  it("exposes a non-empty catalog with unique slugs", () => {
    expect(ACHIEVEMENTS_CATALOG.length).toBeGreaterThan(0);
    const slugs = ACHIEVEMENTS_CATALOG.map((a) => a.slug);
    const unique = new Set(slugs);
    expect(unique.size).toBe(slugs.length);
  });

  it("every achievement has required i18n fields", () => {
    for (const ach of ACHIEVEMENTS_CATALOG) {
      expect(ach.slug).toMatch(/^[a-z0-9_-]+$/);
      expect(ach.nameFr).toBeTruthy();
      expect(ach.nameEn).toBeTruthy();
      expect(ach.descriptionFr).toBeTruthy();
      expect(ach.descriptionEn).toBeTruthy();
      expect(ach.category).toBeTruthy();
      expect(typeof ach.predicate).toBe("function");
    }
  });

  it("includes one 'first match' achievement", () => {
    const firstMatch = ACHIEVEMENTS_CATALOG.find(
      (a) => a.slug === "first-match",
    );
    expect(firstMatch).toBeDefined();
    expect(firstMatch!.predicate(baseStats({ matchesPlayed: 1 }))).toBe(true);
    expect(firstMatch!.predicate(baseStats({ matchesPlayed: 0 }))).toBe(false);
  });
});

describe("Rule: evaluateAchievements", () => {
  it("returns empty when stats unlock nothing", () => {
    const result = evaluateAchievements(baseStats(), new Set<string>());
    expect(result).toEqual([]);
  });

  it("returns newly-satisfied achievements, ignoring already unlocked", () => {
    const firstMatchSlug = "first-match";
    const result = evaluateAchievements(
      baseStats({ matchesPlayed: 1 }),
      new Set<string>([firstMatchSlug]),
    );
    expect(result).not.toContain(firstMatchSlug);
  });

  it("unlocks all thresholds at once when stats jump", () => {
    const result = evaluateAchievements(
      baseStats({ matchesPlayed: 100, wins: 50 }),
      new Set<string>(),
    );
    expect(result).toContain("first-match");
    expect(result).toContain("matches-10");
    expect(result).toContain("matches-50");
    expect(result).toContain("matches-100");
    expect(result).toContain("first-win");
    expect(result).toContain("wins-10");
    expect(result).toContain("wins-50");
  });

  it("unlocks roster achievements only for rosters actually played", () => {
    const result = evaluateAchievements(
      baseStats({ rostersPlayed: new Set(["skaven", "dwarf"]) }),
      new Set<string>(),
    );
    expect(result).toContain("roster-skaven");
    expect(result).toContain("roster-dwarf");
    expect(result).not.toContain("roster-lizardmen");
  });

  it("unlocks the commissioner achievement when a created league is completed", () => {
    const def = ACHIEVEMENTS_CATALOG.find((a) => a.slug === "commissioner");
    expect(def).toBeDefined();
    expect(def!.category).toBe("leagues");
    expect(def!.predicate(baseStats({ leaguesCommissioned: 1 }))).toBe(true);
    expect(def!.predicate(baseStats({ leaguesCommissioned: 0 }))).toBe(false);

    const result = evaluateAchievements(
      baseStats({ leaguesCommissioned: 2 }),
      new Set<string>(),
    );
    expect(result).toContain("commissioner");
  });

  it("unlocks social friends achievement when friends >= 1", () => {
    const result = evaluateAchievements(
      baseStats({ friendsCount: 1 }),
      new Set<string>(),
    );
    expect(result).toContain("first-friend");
  });
});

describe("Rule: Master roster badges (N.8)", () => {
  const PRIORITY = [
    "skaven",
    "lizardmen",
    "dwarf",
    "gnome",
    "imperial_nobility",
  ];

  it("exposes a 'master-<roster>' achievement for each priority team", () => {
    for (const roster of PRIORITY) {
      const ach = ACHIEVEMENTS_CATALOG.find((a) => a.slug === `master-${roster}`);
      expect(ach, `missing master-${roster}`).toBeDefined();
      expect(ach!.category).toBe("rosters");
    }
  });

  it("each master badge requires exactly 5 wins with the roster", () => {
    for (const roster of PRIORITY) {
      const ach = ACHIEVEMENTS_CATALOG.find((a) => a.slug === `master-${roster}`)!;
      expect(
        ach.predicate(
          baseStats({ winsByRoster: new Map([[roster, 4]]) }),
        ),
      ).toBe(false);
      expect(
        ach.predicate(
          baseStats({ winsByRoster: new Map([[roster, 5]]) }),
        ),
      ).toBe(true);
    }
  });

  it("master badge is scoped to its own roster (no cross-counting)", () => {
    const masterSkaven = ACHIEVEMENTS_CATALOG.find(
      (a) => a.slug === "master-skaven",
    )!;
    expect(
      masterSkaven.predicate(
        baseStats({ winsByRoster: new Map([["dwarf", 100]]) }),
      ),
    ).toBe(false);
    expect(
      masterSkaven.predicate(
        baseStats({
          winsByRoster: new Map([
            ["skaven", 5],
            ["dwarf", 0],
          ]),
        }),
      ),
    ).toBe(true);
  });

  it("renames the legacy 'roster-<roster>' badges to 'Pioneer' semantics", () => {
    const pioneer = ACHIEVEMENTS_CATALOG.find((a) => a.slug === "roster-skaven")!;
    expect(pioneer.nameFr.toLowerCase()).toContain("pionnier");
    expect(pioneer.nameEn.toLowerCase()).toContain("pioneer");
    expect(pioneer.predicate(baseStats({ rostersPlayed: new Set(["skaven"]) }))).toBe(
      true,
    );
  });

  it("evaluateAchievements unlocks master badge when wins threshold reached", () => {
    const result = evaluateAchievements(
      baseStats({ winsByRoster: new Map([["skaven", 5]]) }),
      new Set<string>(),
    );
    expect(result).toContain("master-skaven");
    expect(result).not.toContain("master-dwarf");
  });
});

describe("unlockAchievements", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("no-ops when slugs is empty", async () => {
    await unlockAchievements("user-1", []);
    expect(mockPrisma.userAchievement.upsert).not.toHaveBeenCalled();
  });

  it("persiste chaque succès par un upsert idempotent (portable SQLite)", async () => {
    mockPrisma.userAchievement.upsert.mockResolvedValue({});
    await unlockAchievements("user-1", ["first-match", "first-win"]);
    expect(mockPrisma.userAchievement.upsert).toHaveBeenCalledTimes(2);
    expect(mockPrisma.userAchievement.upsert).toHaveBeenCalledWith({
      where: { userId_slug: { userId: "user-1", slug: "first-match" } },
      create: { userId: "user-1", slug: "first-match" },
      update: {},
    });
  });

  it("une course (P2002) vaut « déjà débloqué », pas une erreur", async () => {
    mockPrisma.userAchievement.upsert
      .mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }))
      .mockResolvedValueOnce({});
    await expect(
      unlockAchievements("user-1", ["first-match", "first-win"]),
    ).resolves.toBeUndefined();
    expect(mockPrisma.userAchievement.upsert).toHaveBeenCalledTimes(2);
  });

  it("toute autre erreur remonte", async () => {
    mockPrisma.userAchievement.upsert.mockRejectedValueOnce(new Error("db down"));
    await expect(unlockAchievements("user-1", ["first-match"])).rejects.toThrow(
      "db down",
    );
  });
});

describe("getUserAchievements — ligue et coupe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPredictionStats.mockResolvedValue({
      correct: 0,
      exact: 0,
      oracleTitles: 0,
      standsOracleTitles: 0,
    });
    mockPrisma.userAchievement.findMany.mockResolvedValue([]);
    mockPrisma.friendship.count.mockResolvedValue(0);
    mockPrisma.league.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 0 });
  });

  it("un coach de ligue et de coupe débloque les succès de match sans jouer en ligne", async () => {
    mockPrisma.teamSelection.findMany.mockResolvedValue([]);
    mockPrisma.team.findMany.mockResolvedValueOnce([
      { id: "T1", roster: "skaven" },
    ]);
    mockPrisma.match.findMany.mockResolvedValueOnce([
      {
        offlineResultInput: {
          input: { scoreHome: 2, scoreAway: 1, casualtiesHome: 2, casualtiesAway: 0 },
        },
        leaguePairing: {
          homeParticipant: { teamId: "T1" },
          awayParticipant: { teamId: "X" },
        },
      },
      {
        offlineResultInput: {
          input: { scoreHome: 3, scoreAway: 1, casualtiesHome: 0, casualtiesAway: 0 },
        },
        leaguePairing: {
          homeParticipant: { teamId: "X" },
          awayParticipant: { teamId: "T1" },
        },
      },
    ]);
    mockPrisma.localMatch.findMany.mockResolvedValueOnce([
      {
        teamAId: "T1",
        teamBId: "X",
        scoreTeamA: 2,
        scoreTeamB: 0,
        actions: [
          { playerTeam: "A", actionType: "blocage", armorBroken: true, opponentState: "elimine" },
        ],
      },
    ]);

    const result = await getUserAchievements("user-1");

    expect(mockPrisma.team.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: "user-1" } }),
    );
    // Ligue lue sur les Match offline des résultats validés : un forfait
    // (aucun Match offline) ne fait gagner ni match ni TD.
    expect(mockPrisma.match.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          mode: "offline",
          leagueScoredAt: { not: null },
        }),
      }),
    );
    expect(result.stats).toMatchObject({
      matchesPlayed: 3,
      wins: 2,
      losses: 1,
      touchdowns: 5,
      casualties: 3,
    });
    expect(result.stats.winsByRoster).toEqual({ skaven: 2 });
    expect(result.newlyUnlocked).toEqual(
      expect.arrayContaining([
        "first-match",
        "first-win",
        "first-td",
        "first-cas",
        "roster-skaven",
      ]),
    );
  });

  it("ne compte pas un forfait en ligne reporté au classement", async () => {
    mockPrisma.teamSelection.findMany.mockResolvedValue([
      {
        id: "s-1",
        userId: "user-1",
        teamRef: { roster: "skaven" },
        match: {
          id: "m-1",
          status: "ended",
          // Reporté au classement : compté par la ligue.
          leagueScoredAt: new Date(),
          turns: [{ payload: { gameState: { score: { teamA: 2, teamB: 0 } } } }],
          teamSelections: [
            { id: "s-1", userId: "user-1" },
            { id: "s-2", userId: "user-x" },
          ],
        },
      },
    ]);
    mockPrisma.team.findMany.mockResolvedValueOnce([{ id: "T1", roster: "skaven" }]);

    const result = await getUserAchievements("user-1");

    // Forfait en ligne reporté au classement : ni en ligne, ni en ligue
    // (pas de Match offline) — aucun match joué.
    expect(result.stats).toMatchObject({ matchesPlayed: 0, wins: 0, touchdowns: 0 });
  });

  it("garde les succès en ligne si la lecture des compétitions échoue", async () => {
    mockPrisma.teamSelection.findMany.mockResolvedValue([]);
    mockPrisma.team.findMany.mockRejectedValueOnce(new Error("db down"));
    mockPrisma.friendship.count.mockResolvedValue(1);

    const result = await getUserAchievements("user-1");

    expect(result.stats).toMatchObject({ matchesPlayed: 0 });
    expect(result.newlyUnlocked).toContain("first-friend");
  });
});

describe("getUserAchievements (lazy evaluation)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPredictionStats.mockResolvedValue({
      correct: 0,
      exact: 0,
      oracleTitles: 0,
      standsOracleTitles: 0,
    });
  });

  it("débloque les succès de pronostic à la lecture", async () => {
    mockPrisma.userAchievement.findMany.mockResolvedValue([]);
    mockPrisma.teamSelection.findMany.mockResolvedValue([]);
    mockPrisma.friendship.count.mockResolvedValue(0);
    mockPrisma.league.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 2 });
    mockPredictionStats.mockResolvedValue({
      correct: 3,
      exact: 1,
      oracleTitles: 0,
      standsOracleTitles: 0,
    });

    const result = await getUserAchievements("user-1");

    expect(mockPredictionStats).toHaveBeenCalledWith("user-1");
    expect(result.newlyUnlocked).toEqual(
      expect.arrayContaining(["prediction-first-correct", "prediction-exact-score"]),
    );
    expect(result.newlyUnlocked).not.toContain("season-oracle");
    expect(result.stats).toMatchObject({ predictionsCorrect: 3, predictionsExact: 1 });
  });

  it("garde les autres succès quand les statistiques de pronostic échouent", async () => {
    mockPrisma.userAchievement.findMany.mockResolvedValue([]);
    mockPrisma.teamSelection.findMany.mockResolvedValue([]);
    mockPrisma.friendship.count.mockResolvedValue(1);
    mockPrisma.league.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 1 });
    mockPredictionStats.mockRejectedValue(new Error("db down"));

    const result = await getUserAchievements("user-1");

    expect(result.newlyUnlocked).toContain("first-friend");
    expect(result.stats).toMatchObject({ predictionsCorrect: 0 });
  });

  it("returns every catalog entry with unlocked/locked status", async () => {
    mockPrisma.userAchievement.findMany.mockResolvedValue([
      {
        userId: "user-1",
        slug: "first-match",
        unlockedAt: new Date("2026-04-20"),
      },
    ]);
    mockPrisma.teamSelection.findMany.mockResolvedValue([]);
    mockPrisma.friendship.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 0 });

    const result = await getUserAchievements("user-1");

    expect(result.achievements.length).toBe(ACHIEVEMENTS_CATALOG.length);
    const firstMatch = result.achievements.find((a) => a.slug === "first-match");
    expect(firstMatch?.unlocked).toBe(true);
    expect(firstMatch?.unlockedAt).toBeInstanceOf(Date);
    const matches10 = result.achievements.find((a) => a.slug === "matches-10");
    expect(matches10?.unlocked).toBe(false);
    expect(matches10?.unlockedAt).toBeNull();
  });

  it("computes winsByRoster per roster for master badges (N.8)", async () => {
    mockPrisma.userAchievement.findMany.mockResolvedValue([]);
    const buildSelection = (
      selId: string,
      roster: string,
      myScore: number,
      oppScore: number,
    ) => ({
      id: selId,
      userId: "user-1",
      teamRef: { roster },
      match: {
        id: `m-${selId}`,
        status: "ended",
        turns: [
          {
            payload: {
              gameState: {
                score: { teamA: myScore, teamB: oppScore },
                players: [],
                matchStats: {},
              },
            },
          },
        ],
        teamSelections: [
          { id: selId, userId: "user-1" },
          { id: `opp-${selId}`, userId: "user-x" },
        ],
      },
    });
    // 3 wins with skaven, 1 loss with skaven, 2 wins with dwarf
    mockPrisma.teamSelection.findMany.mockResolvedValue([
      buildSelection("s1", "skaven", 2, 0),
      buildSelection("s2", "skaven", 3, 1),
      buildSelection("s3", "skaven", 4, 1),
      buildSelection("s4", "skaven", 0, 2),
      buildSelection("s5", "dwarf", 1, 0),
      buildSelection("s6", "dwarf", 2, 1),
    ]);
    mockPrisma.friendship.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 0 });

    const result = await getUserAchievements("user-1");

    const winsByRoster = result.stats.winsByRoster ?? {};
    expect(winsByRoster.skaven).toBe(3);
    expect(winsByRoster.dwarf).toBe(2);
  });

  it("unlocks new achievements on first read when stats suffice", async () => {
    // No prior unlocks
    mockPrisma.userAchievement.findMany.mockResolvedValueOnce([]);
    // 3 ended matches on side A against B, user won all 3
    mockPrisma.teamSelection.findMany.mockResolvedValue([
      {
        id: "s-1",
        userId: "user-1",
        teamRef: { roster: "skaven" },
        match: {
          id: "m-1",
          status: "ended",
          turns: [
            {
              payload: {
                gameState: {
                  score: { teamA: 2, teamB: 0 },
                  players: [],
                  matchStats: {},
                },
              },
            },
          ],
          teamSelections: [
            { id: "s-1", userId: "user-1" },
            { id: "s-2", userId: "user-x" },
          ],
        },
      },
    ]);
    mockPrisma.friendship.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 3 });
    // After unlocks, findMany is called again to return the full state
    mockPrisma.userAchievement.findMany.mockResolvedValueOnce([
      { slug: "first-match", unlockedAt: new Date() },
      { slug: "first-win", unlockedAt: new Date() },
      { slug: "roster-skaven", unlockedAt: new Date() },
    ]);

    const result = await getUserAchievements("user-1");

    expect(mockPrisma.userAchievement.upsert).toHaveBeenCalled();
    const persistedSlugs = mockPrisma.userAchievement.upsert.mock.calls.map(
      ([args]: [{ create: { slug: string } }]) => args.create.slug,
    );
    expect(persistedSlugs).toContain("first-match");
    expect(persistedSlugs).toContain("first-win");
    expect(persistedSlugs).toContain("roster-skaven");

    const unlocked = result.achievements.filter((a) => a.unlocked).map((a) => a.slug);
    expect(unlocked).toContain("first-match");
    expect(unlocked).toContain("first-win");
    expect(unlocked).toContain("roster-skaven");
  });

  it("surfaces newlyUnlocked slugs only for this read (S26.2a)", async () => {
    // No prior unlocks
    mockPrisma.userAchievement.findMany.mockResolvedValueOnce([]);
    mockPrisma.teamSelection.findMany.mockResolvedValue([
      {
        id: "s-1",
        userId: "user-1",
        teamRef: { roster: "skaven" },
        match: {
          id: "m-1",
          status: "ended",
          turns: [
            {
              payload: {
                gameState: {
                  score: { teamA: 2, teamB: 0 },
                  players: [],
                  matchStats: {},
                },
              },
            },
          ],
          teamSelections: [
            { id: "s-1", userId: "user-1" },
            { id: "s-2", userId: "user-x" },
          ],
        },
      },
    ]);
    mockPrisma.friendship.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 3 });
    mockPrisma.userAchievement.findMany.mockResolvedValueOnce([
      { slug: "first-match", unlockedAt: new Date() },
      { slug: "first-win", unlockedAt: new Date() },
      { slug: "roster-skaven", unlockedAt: new Date() },
    ]);

    const result = await getUserAchievements("user-1");

    expect(Array.isArray(result.newlyUnlocked)).toBe(true);
    expect(result.newlyUnlocked).toContain("first-match");
    expect(result.newlyUnlocked).toContain("first-win");
    expect(result.newlyUnlocked).toContain("roster-skaven");
  });

  it("returns empty newlyUnlocked when nothing changed (S26.2a)", async () => {
    mockPrisma.userAchievement.findMany.mockResolvedValue([
      {
        userId: "user-1",
        slug: "first-match",
        unlockedAt: new Date("2026-04-20"),
      },
    ]);
    mockPrisma.teamSelection.findMany.mockResolvedValue([]);
    mockPrisma.friendship.count.mockResolvedValue(0);
    mockPrisma.userAchievement.upsert.mockResolvedValue({ count: 0 });

    const result = await getUserAchievements("user-1");

    expect(result.newlyUnlocked).toEqual([]);
  });
});

describe("career statistics", () => {
  it("counts valid online and league records once, excluding incomplete results and forfeits", async () => {
    vi.clearAllMocks();
    mockPrisma.team.findMany.mockResolvedValue([]);
    const row=(id:string,score:unknown,extra:Record<string,unknown>={})=>({
      id:"s"+id,userId:"u",teamRef:{roster:"orc"},match:{id,status:"ended",turns:[{payload:{gameState:{score}}}],
      teamSelections:[{id:"opp"+id,userId:"x"},{id:"s"+id,userId:"u"}],...extra},
    });
    const good=row("a",{teamA:0,teamB:2});
    mockPrisma.teamSelection.findMany.mockResolvedValue([good,good,row("b",{teamA:1}),row("c",{teamA:1,teamB:1},{leagueSeasonId:"s",leagueScoredAt:new Date()}),row("d",{teamA:0,teamB:2},{forfeitedAt:new Date()}),row("e",{teamA:0,teamB:1},{leagueSeasonId:"s"})]);
    expect(await computeCoachMatchStats("u",true)).toMatchObject({matchesPlayed:2,wins:1,draws:1,losses:0,touchdowns:3,onlineMatches:1,leagueMatches:1,cupMatches:0});
    expect(mockPrisma.userAchievement.upsert).not.toHaveBeenCalled();
    mockPrisma.team.findMany.mockRejectedValueOnce(new Error("db down"));
    await expect(computeCoachMatchStats("u",true)).rejects.toThrow("db down");
  });
});
