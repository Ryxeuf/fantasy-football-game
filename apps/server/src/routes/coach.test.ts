/**
 * Tests pour la route publique GET /coach/:slug (S26.3c).
 *
 * Handler unitaire : on mocke `getCoachPublicProfile` du service. La
 * route est public-cache friendly (pas d'authentification).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../services/coach-profile", () => ({
  getCoachPublicProfile: vi.fn(),
  getCoachRecentTeams: vi.fn(),
  getCoachShowcaseAchievements: vi.fn(),
  listPublicCoachSlugs: vi.fn(),
  getCoachEloHistory: vi.fn(),
}));

vi.mock("../services/coach-public-stats",()=>({getPublicCoachStats:vi.fn()}));
vi.mock("../services/coach-directory",()=>({listCoachDirectory:vi.fn()}));
vi.mock("../services/coach-badges", () => ({ listPublicCoachBadges: vi.fn() }));

vi.mock("../services/coach-championships", () => ({
  getCoachThemedChampionships: vi.fn(),
}));

vi.mock("../services/cup-championships", () => ({
  getCoachCupChampionships: vi.fn(),
}));

vi.mock("../services/coach-league-championships", () => ({
  getCoachLeagueChampionships: vi.fn(),
}));

import type { Request, Response } from "express";
import { getPublicCoachStats } from "../services/coach-public-stats";
import { listPublicCoachBadges } from "../services/coach-badges";
import {
  getCoachEloHistory,
  getCoachPublicProfile,
  getCoachRecentTeams,
  getCoachShowcaseAchievements,
  listPublicCoachSlugs,
} from "../services/coach-profile";
import { getCoachThemedChampionships } from "../services/coach-championships";
import { getCoachCupChampionships } from "../services/cup-championships";
import { getCoachLeagueChampionships } from "../services/coach-league-championships";
import {
  handleGetCoachBadges,
  handleGetCoachStats,
  handleGetCoachEloHistory,
  handleGetCoachPublicProfile,
  handleListPublicCoachSlugs,
} from "./coach";

const mockedGetProfile = vi.mocked(getCoachPublicProfile);
const mockedGetShowcase = vi.mocked(getCoachShowcaseAchievements);
const mockedGetRecentTeams = vi.mocked(getCoachRecentTeams);
const mockedListSlugs = vi.mocked(listPublicCoachSlugs);
const mockedGetEloHistory = vi.mocked(getCoachEloHistory);
const mockedGetChampionships = vi.mocked(getCoachThemedChampionships);
const mockedGetCupChampionships = vi.mocked(getCoachCupChampionships);
const mockedGetLeagueChampionships = vi.mocked(getCoachLeagueChampionships);

function buildRes(): Response {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response;
}

describe("GET /coach/:slug — handleGetCoachPublicProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // S26.6d default : pas de championships, sauf override par test.
    mockedGetChampionships.mockResolvedValue([]);
    // S27.1d default : pas de cup championships, sauf override par test.
    mockedGetCupChampionships.mockResolvedValue([]);
    // L2.C.2 default : pas de league championships, sauf override par test.
    mockedGetLeagueChampionships.mockResolvedValue([]);
  });

  it("returns 200 + ApiResponse data when the coach exists", async () => {
    mockedGetProfile.mockResolvedValue({
      id: "u-1",
      slug: "coach-alpha",
      coachName: "Coach Alpha",
      eloRating: 1234,
      isSupporter: false,
      supporterTier: null,
      memberSince: "2025-12-01T00:00:00.000Z",
    });
    mockedGetShowcase.mockResolvedValue([]);
    mockedGetRecentTeams.mockResolvedValue([]);

    const req = { params: { slug: "coach-alpha" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        id: "u-1",
        slug: "coach-alpha",
        coachName: "Coach Alpha",
        eloRating: 1234,
        isSupporter: false,
        supporterTier: null,
        memberSince: "2025-12-01T00:00:00.000Z",
        achievements: [],
        recentTeams: [],
        championships: [],
        cupChampionships: [],
        leagueChampionships: [],
      },
    });
    expect(mockedGetProfile).toHaveBeenCalledWith("coach-alpha");
    expect(mockedGetShowcase).toHaveBeenCalledWith("u-1");
    expect(mockedGetRecentTeams).toHaveBeenCalledWith("u-1");
    expect(mockedGetChampionships).toHaveBeenCalledWith("u-1");
    expect(mockedGetCupChampionships).toHaveBeenCalledWith("u-1");
  });

  // S27.1d — badge profil champion Nuffle Cup mensuelle
  it("includes cup championships when the coach has won monthly cups", async () => {
    mockedGetProfile.mockResolvedValue({
      id: "u-1",
      slug: "coach-alpha",
      coachName: "Coach Alpha",
      eloRating: 1500,
      isSupporter: false,
      supporterTier: null,
      memberSince: "2025-12-01T00:00:00.000Z",
    });
    mockedGetShowcase.mockResolvedValue([]);
    mockedGetRecentTeams.mockResolvedValue([]);
    mockedGetCupChampionships.mockResolvedValue([
      {
        cupId: "cup-1",
        cupName: "Nuffle Cup Avril 2026",
        monthlyYear: 2026,
        monthlyMonth: 4,
        label: "Champion Nuffle Cup Avril 2026",
      },
    ]);

    const req = { params: { slug: "coach-alpha" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    const payload = res.body as {
      success: boolean;
      data: { cupChampionships: Array<{ label: string; cupId: string }> };
    };
    expect(payload.data.cupChampionships).toHaveLength(1);
    expect(payload.data.cupChampionships[0].label).toBe(
      "Champion Nuffle Cup Avril 2026",
    );
    expect(payload.data.cupChampionships[0].cupId).toBe("cup-1");
  });

  // S26.6d — badge profil champion thematique
  it("includes themed championships when the coach has won themed seasons", async () => {
    mockedGetProfile.mockResolvedValue({
      id: "u-1",
      slug: "coach-alpha",
      coachName: "Coach Alpha",
      eloRating: 1500,
      isSupporter: false,
      supporterTier: null,
      memberSince: "2025-12-01T00:00:00.000Z",
    });
    mockedGetShowcase.mockResolvedValue([]);
    mockedGetRecentTeams.mockResolvedValue([]);
    mockedGetChampionships.mockResolvedValue([
      {
        seasonId: "season-1",
        theme: "skaven_cup",
        themeYear: 2026,
        label: "Champion Skaven Cup 2026",
        leagueId: "lg-1",
        leagueName: "Skaven League",
      },
    ]);

    const req = { params: { slug: "coach-alpha" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    const payload = res.body as {
      success: boolean;
      data: { championships: Array<{ label: string; theme: string }> };
    };
    expect(payload.data.championships).toHaveLength(1);
    expect(payload.data.championships[0].label).toBe(
      "Champion Skaven Cup 2026",
    );
    expect(payload.data.championships[0].theme).toBe("skaven_cup");
  });

  it("includes the showcase achievements in the response (S26.3f)", async () => {
    mockedGetProfile.mockResolvedValue({
      id: "u-1",
      slug: "coach-alpha",
      coachName: "Coach Alpha",
      eloRating: 1234,
      isSupporter: false,
      supporterTier: null,
      memberSince: "2025-12-01T00:00:00.000Z",
    });
    mockedGetShowcase.mockResolvedValue([
      {
        slug: "first-match",
        nameFr: "Premier pas",
        nameEn: "First step",
        icon: "🏆",
        category: "matches",
        unlockedAt: "2026-04-15T12:00:00.000Z",
      },
    ]);
    mockedGetRecentTeams.mockResolvedValue([]);

    const req = { params: { slug: "coach-alpha" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    const payload = res.body as {
      success: boolean;
      data: { achievements: Array<{ slug: string }> };
    };
    expect(payload.data.achievements.length).toBe(1);
    expect(payload.data.achievements[0].slug).toBe("first-match");
  });

  it("includes recent teams in the response (S26.3h)", async () => {
    mockedGetProfile.mockResolvedValue({
      id: "u-1",
      slug: "coach-alpha",
      coachName: "Coach Alpha",
      eloRating: 1234,
      isSupporter: false,
      supporterTier: null,
      memberSince: "2025-12-01T00:00:00.000Z",
    });
    mockedGetShowcase.mockResolvedValue([]);
    mockedGetRecentTeams.mockResolvedValue([
      {
        id: "t-1",
        name: "Skaven Stars",
        roster: "skaven",
        currentValue: 1500,
        createdAt: "2026-04-15T12:00:00.000Z",
      },
    ]);

    const req = { params: { slug: "coach-alpha" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    const payload = res.body as {
      success: boolean;
      data: { recentTeams: Array<{ id: string }> };
    };
    expect(payload.data.recentTeams.length).toBe(1);
    expect(payload.data.recentTeams[0].id).toBe("t-1");
  });

  it("does not call the showcase / recent-teams services when the profile is missing", async () => {
    mockedGetProfile.mockResolvedValue(null);

    const req = { params: { slug: "ghost-slug" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    expect(res.statusCode).toBe(404);
    expect(mockedGetShowcase).not.toHaveBeenCalled();
    expect(mockedGetRecentTeams).not.toHaveBeenCalled();
  });

  it("returns 404 when the slug does not match any coach", async () => {
    mockedGetProfile.mockResolvedValue(null);

    const req = { params: { slug: "ghost-slug" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: "Coach introuvable",
    });
  });

  it("returns 400 when the slug param is empty / missing", async () => {
    const req = { params: { slug: "" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ success: false });
    expect(mockedGetProfile).not.toHaveBeenCalled();
  });

  it("returns 500 when the service throws", async () => {
    mockedGetProfile.mockRejectedValue(new Error("DB down"));

    const req = { params: { slug: "coach-alpha" } } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachPublicProfile(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ success: false });
  });
});

describe("GET /coach — handleListPublicCoachSlugs (S26.3g)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 200 + ApiResponse with the slugs list", async () => {
    mockedListSlugs.mockResolvedValue(["coach-alpha", "emile"]);

    const req = {} as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleListPublicCoachSlugs(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { slugs: ["coach-alpha", "emile"] },
    });
  });

  it("returns 200 with empty list when no public coach exists", async () => {
    mockedListSlugs.mockResolvedValue([]);

    const req = {} as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleListPublicCoachSlugs(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: { slugs: [] } });
  });

  it("returns 500 when the service throws", async () => {
    mockedListSlugs.mockRejectedValue(new Error("DB down"));

    const req = {} as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleListPublicCoachSlugs(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ success: false });
  });
});

describe("GET /coach/:slug/elo-history — handleGetCoachEloHistory (S26.3m)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function buildProfile(id = "u-1") {
    return {
      id,
      slug: "coach-alpha",
      coachName: "Coach Alpha",
      eloRating: 1234,
      isSupporter: false,
      supporterTier: null,
      memberSince: "2025-12-01T00:00:00.000Z",
    };
  }

  it("returns 200 + ApiResponse with snapshots when the coach exists", async () => {
    mockedGetProfile.mockResolvedValue(buildProfile());
    mockedGetEloHistory.mockResolvedValue([
      { rating: 1015, delta: 15, recordedAt: "2026-03-01T08:00:00.000Z" },
    ]);

    const req = {
      params: { slug: "coach-alpha" },
      query: {},
    } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachEloHistory(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        snapshots: [
          { rating: 1015, delta: 15, recordedAt: "2026-03-01T08:00:00.000Z" },
        ],
      },
    });
    expect(mockedGetEloHistory).toHaveBeenCalledWith("u-1", 90);
  });

  it("forwards a custom days query to the service", async () => {
    mockedGetProfile.mockResolvedValue(buildProfile());
    mockedGetEloHistory.mockResolvedValue([]);

    const req = {
      params: { slug: "coach-alpha" },
      query: { days: "30" },
    } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachEloHistory(req, res);

    expect(mockedGetEloHistory).toHaveBeenCalledWith("u-1", 30);
  });

  it("ignores a non-numeric days query (falls back to 90)", async () => {
    mockedGetProfile.mockResolvedValue(buildProfile());
    mockedGetEloHistory.mockResolvedValue([]);

    const req = {
      params: { slug: "coach-alpha" },
      query: { days: "lol" },
    } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachEloHistory(req, res);

    expect(mockedGetEloHistory).toHaveBeenCalledWith("u-1", 90);
  });

  it("returns 404 when the slug does not match any coach", async () => {
    mockedGetProfile.mockResolvedValue(null);

    const req = {
      params: { slug: "ghost" },
      query: {},
    } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachEloHistory(req, res);

    expect(res.statusCode).toBe(404);
    expect(res.body).toMatchObject({ success: false });
    expect(mockedGetEloHistory).not.toHaveBeenCalled();
  });

  it("returns 400 when the slug param is empty", async () => {
    const req = {
      params: { slug: " " },
      query: {},
    } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachEloHistory(req, res);

    expect(res.statusCode).toBe(400);
    expect(mockedGetProfile).not.toHaveBeenCalled();
  });

  it("returns 500 when the service throws", async () => {
    mockedGetProfile.mockResolvedValue(buildProfile());
    mockedGetEloHistory.mockRejectedValue(new Error("DB down"));

    const req = {
      params: { slug: "coach-alpha" },
      query: {},
    } as unknown as Request;
    const res = buildRes() as Response & { statusCode: number; body: unknown };
    await handleGetCoachEloHistory(req, res);

    expect(res.statusCode).toBe(500);
    expect(res.body).toMatchObject({ success: false });
  });
});

describe("GET /coach/:slug/badges", () => {
  it("does not fetch or expose badges for a private or missing coach, and disables caching", async () => {
    vi.clearAllMocks();
    mockedGetProfile.mockResolvedValue(null);
    const res = buildRes();
    res.setHeader = vi.fn().mockReturnValue(res);
    await handleGetCoachBadges({ params: { slug: "private" } } as unknown as Request, res);
    expect(res.statusCode).toBe(404);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    expect(listPublicCoachBadges).not.toHaveBeenCalled();
  });
});

it("does not compute stats for private or missing coaches",async()=>{
  vi.clearAllMocks();
  mockedGetProfile.mockResolvedValue(null);
  const res=buildRes();
  res.setHeader=vi.fn().mockReturnValue(res);
  await handleGetCoachStats({params:{slug:"~private"}} as unknown as Request,res);
  expect(res.statusCode).toBe(404);
  expect(getPublicCoachStats).not.toHaveBeenCalled();
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control","no-store");
});
