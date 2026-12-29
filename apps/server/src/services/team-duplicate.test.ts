import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  updateValues: vi.fn(),
  audit: vi.fn(),
}));
vi.mock("../prisma", () => ({
  prisma: {
    $transaction: (fn: (tx: unknown) => unknown) =>
      fn({ team: { findFirst: mocks.findFirst, create: mocks.create } }),
  },
}));
vi.mock("../utils/team-values", () => ({
  updateTeamValues: mocks.updateValues,
}));
vi.mock("./team-audit", () => ({ safeRecordTeamAudit: mocks.audit }));

import { duplicateTeam, TeamDuplicateError } from "./team-duplicate";

const input = {
  teamId: "original",
  ownerId: "coach",
  name: "Les Rats (Copie)",
};
const player = {
  id: "original-player",
  teamId: "original",
  name: "Rat",
  position: "lineman",
  number: 1,
  ma: 7,
  st: 3,
  ag: 3,
  pa: 4,
  av: 8,
  skills: "block",
  advancements: '[{"type":"primary"}]',
  valueOverride: 70000,
  spp: 3,
  isCaptain: true,
  nigglingInjuries: 1,
  maReduction: 1,
  totalTouchdowns: 7,
  matchesPlayed: 4,
  missNextMatch: true,
  imageUrl: "/images/player-images/rat.png",
};
const source = {
  id: "original",
  ownerId: "coach",
  name: "Les Rats",
  roster: "skaven",
  ruleset: "season_3",
  format: "bb11",
  treasury: 35000,
  initialBudget: 1100,
  tournamentRuleset: "pack",
  regionalLeague: "underworld",
  startingPspPool: 8,
  rerolls: 2,
  cheerleaders: 1,
  assistants: 1,
  apothecary: true,
  dedicatedFans: 3,
  leagueFreeFan: true,
  description: "Fluff",
  jerseyPrimary: "#123456",
  jerseySecondary: "#abcdef",
  isPublic: true,
  shareToken: "secret",
  logoUrl: "/images/team-logos/rat.png",
  leagueParticipations: [{ id: "league" }],
  cupParticipants: [{ id: "cup" }],
  localMatchesAsTeamA: [{ id: "match" }],
  matchQueue: [{ id: "queue" }],
  players: [player],
  starPlayers: [{ id: "old-star", starPlayerSlug: "star", cost: 100000 }],
  inducements: [
    { id: "old-inducement", slug: "bribe", quantity: 1, unitCost: 50000 },
  ],
};

describe("duplicateTeam", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.findFirst.mockResolvedValue(source);
    mocks.create.mockResolvedValue({ id: "copy", name: input.name });
  });

  it("crée uniquement un roster indépendant, privé et sans carrière ni inscriptions", async () => {
    await expect(duplicateTeam(input)).resolves.toEqual({
      id: "copy",
      name: input.name,
    });
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: "original", ownerId: "coach", deletedAt: null },
      include: {
        players: { where: { dead: false, firedAt: null } },
        starPlayers: true,
        inducements: true,
      },
    });
    const data = mocks.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      name: input.name,
      ownerId: "coach",
      roster: "skaven",
      ruleset: "season_3",
      format: "bb11",
      tournamentRuleset: "pack",
      regionalLeague: "underworld",
      treasury: 35000,
      initialBudget: 1100,
      startingPspPool: 8,
      rerolls: 2,
      cheerleaders: 1,
      assistants: 1,
      apothecary: true,
      dedicatedFans: 2,
      leagueFreeFan: false,
      isPublic: false,
      starPlayers: { create: [{ starPlayerSlug: "star", cost: 100000 }] },
      inducements: {
        create: [{ slug: "bribe", quantity: 1, unitCost: 50000 }],
      },
      players: {
        create: [
          {
            name: "Rat",
            number: 1,
            skills: "block",
            spp: 3,
            advancements: player.advancements,
            valueOverride: 70000,
            nigglingInjuries: 1,
            maReduction: 1,
            isCaptain: true,
          },
        ],
      },
    });
    for (const key of [
      "id",
      "shareToken",
      "logoUrl",
      "leagueParticipations",
      "cupParticipants",
      "localMatchesAsTeamA",
      "matchQueue",
      "deletedAt",
    ]) {
      expect(data).not.toHaveProperty(key);
    }
    for (const key of [
      "id",
      "teamId",
      "matchesPlayed",
      "totalTouchdowns",
      "missNextMatch",
      "imageUrl",
    ]) {
      expect(data.players.create[0]).not.toHaveProperty(key);
    }
    expect(data.starPlayers.create[0]).not.toHaveProperty("id");
    expect(data.inducements.create[0]).not.toHaveProperty("id");
    expect(mocks.updateValues).toHaveBeenCalledWith(expect.anything(), "copy");
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        teamId: "copy",
        details: { mode: "duplicate", sourceTeamId: "original" },
      }),
    );
  });

  it.each([
    [false, 3],
    [null, 2],
  ])("respecte le marqueur de fan offert %s", async (marker, fans) => {
    mocks.findFirst.mockResolvedValue({ ...source, leagueFreeFan: marker });
    await duplicateTeam(input);
    expect(mocks.create.mock.calls[0][0].data.dedicatedFans).toBe(fans);
  });

  it("ne copie ni une équipe absente, ni celle d'un autre coach, ni une équipe supprimée", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(duplicateTeam(input)).rejects.toBeInstanceOf(
      TeamDuplicateError,
    );
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.updateValues).not.toHaveBeenCalled();
  });

  it("propage toute erreur de recalcul pour annuler la transaction", async () => {
    mocks.updateValues.mockRejectedValue(new Error("calculation failed"));
    await expect(duplicateTeam(input)).rejects.toThrow("calculation failed");
  });
});
