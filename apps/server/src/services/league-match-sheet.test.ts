/**
 * Lot G — Tests du service `league-match-sheet` (machine a etats +
 * autorisation). Mocke prisma ; le summarizer pur est reutilise tel quel.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../prisma", () => ({
  prisma: {
    leaguePairing: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() },
    // Résolution POLYMORPHE de la rencontre (ligue puis coupe) : le mock
    // doit déclarer les deux, sinon `resolveCompetitionPairing` casse.
    // Non renseigné (undefined) ⇒ ce n'est pas une coupe, comme avant.
    cupPairing: { findUnique: vi.fn() },
    cupParticipant: { findMany: vi.fn() },
    leagueMatchSheet: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    leagueMatchEvent: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      delete: vi.fn(),
    },
    leagueMatchEventRequest: { findUnique: vi.fn(), create: vi.fn() },
    team: { findMany: vi.fn() },
    match: { findFirst: vi.fn() },
    // E30 — `loadLeagueSPPContext` lit la règle « Bagarreurs Brutaux » du
    // roster. Non renseigné (undefined) ⇒ contexte neutre, comme avant.
    roster: { findMany: vi.fn() },
    // Droit admin sur les feuilles : le rôle est relu en base. Non
    // renseigné (undefined) ⇒ pas admin, comme avant.
    user: { findUnique: vi.fn() },
  },
}));

// Lot G.2 — mock du pipeline offline branche a la validation.
vi.mock("./league-offline-result", () => ({
  recordOfflineLeagueResult: vi.fn(),
  OFFLINE_MATCH_MODE: "offline",
}));

// Polish — mock de la reversion (invalidation).
vi.mock("./league-offline-edit", () => ({
  reverseOfflineLeagueResult: vi.fn(),
}));

// Lot H — mock du push commissaire (fire-and-forget).
// E11 — snapshot roster figé à la soumission (module mocké, testé à part).
// NB : `vi.resetAllMocks()` efface l'implémentation → la re-poser dans le test.
vi.mock("./cup-roster-snapshot", () => ({
  captureRosterSnapshot: vi.fn(),
  parseRosterSnapshot: vi.fn(() => null),
}));

vi.mock("./push-notifications", () => ({
  sendLeagueMatchValidationPush: vi.fn(),
}));

// Pronostics : la feuille pose leur clôture (premier évènement, première
// soumission) ; le service est testé à part, on vérifie ici l'appel.
vi.mock("./league-predictions-settlement", () => ({
  markPairingPredictionsClosed: vi.fn(),
}));

// VE/VEA rafraîchies avant capture / à la lecture d'une feuille non figée
// (la VEA exclut les absents). Service testé à part ; ici on vérifie la
// délégation et la composition avec les journaliers.
vi.mock("../utils/team-values", async () => {
  // Règles spéciales d'équipe résolues en BASE (elles arbitrent les remises
  // et plafonds de coups de pouce). Le mock doit déclarer TOUTES les
  // méthodes utilisées (cf. CLAUDE.md). Ici on reproduit le comportement du
  // vrai résolveur quand la base ne répond pas : repli sur le catalogue.
  const { getSpecialRulesForTeam } = await import("@bb/game-engine");
  return {
    updateTeamValues: vi.fn(),
    resolveSpecialRulesForTeam: vi.fn(
      (_db: unknown, rosterSlug: string, ruleset: string) =>
        Promise.resolve(getSpecialRulesForTeam(rosterSlug, ruleset as never)),
    ),
  };
});

// Accès apothicaire lu en base (`RosterStaffConfig.apothecaryAllowed`) :
// il conditionne l'apothicaire itinérant / Igor.
vi.mock("./roster-staff-config", () => ({
  resolveStaffConfigBySlug: vi.fn(() =>
    Promise.resolve({ apothecaryAllowed: true }),
  ),
}));

// Évolutions stagées : application/reversal mockés (testés à part dans
// league-sheet-advancements.test.ts). Le parse reste une vraie fonction
// (non-vi.fn) pour survivre à resetAllMocks.
vi.mock("./league-sheet-advancements", () => ({
  parseStagedAdvancements: (raw: unknown) => (Array.isArray(raw) ? raw : []),
  applyStagedAdvancements: vi.fn(),
  reverseAppliedAdvancements: vi.fn(),
}));

import { prisma } from "../prisma";
import {
  updateRaisedDead,
  setInducementsDone,
  createMatchSheet,
  refreshMatchSheetSnapshots,
  addEvent,
  removeEvent,
  updatePreMatch,
  updatePostMatch,
  rollJourneymanRandomPrimary,
  submitByCoach,
  unsubmitByCoach,
  validateByCommissioner,
  invalidateMatchSheet,
  canInvalidateMatchSheet,
  getMatchSheet,
  buildOfflineInputFromSummary,
  listPendingValidationsForCommissioner,
  buildMatchSheetReference,
  collectViolentInnovators,
  collectFatalFlighters,
  MatchSheetError,
} from "./league-match-sheet";
import { recordOfflineLeagueResult } from "./league-offline-result";
import { reverseOfflineLeagueResult } from "./league-offline-edit";
import {
  applyStagedAdvancements,
  reverseAppliedAdvancements,
} from "./league-sheet-advancements";
import { sendLeagueMatchValidationPush } from "./push-notifications";
import { markPairingPredictionsClosed } from "./league-predictions-settlement";
import { captureRosterSnapshot } from "./cup-roster-snapshot";
import {
  getSpecialRulesForTeam,
  RANDOM_PRIMARY_SKILL_TABLE_2025,
  surchargeForAdvancement,
} from "@bb/game-engine";
import { resolveSpecialRulesForTeam } from "../utils/team-values";
import { resolveStaffConfigBySlug } from "./roster-staff-config";
import { updateTeamValues } from "../utils/team-values";
import type { MatchSummary } from "./league-match-summary";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mockPrisma = prisma as any;
const mockResolveStaffConfig =
  resolveStaffConfigBySlug as unknown as ReturnType<typeof vi.fn>;
const mockResolveSpecialRules =
  resolveSpecialRulesForTeam as unknown as ReturnType<typeof vi.fn>;
const mockRecordOffline = recordOfflineLeagueResult as ReturnType<typeof vi.fn>;
const mockReverse = reverseOfflineLeagueResult as ReturnType<typeof vi.fn>;
const mockPush = sendLeagueMatchValidationPush as ReturnType<typeof vi.fn>;
const mockMarkPredictionsClosed = markPairingPredictionsClosed as ReturnType<
  typeof vi.fn
>;
const mockApplyStaged = applyStagedAdvancements as ReturnType<typeof vi.fn>;
const mockReverseStaged = reverseAppliedAdvancements as ReturnType<
  typeof vi.fn
>;

const HOME = "home-owner";
const AWAY = "away-owner";
const COMMISH = "commish";

function mockPairing() {
  mockPrisma.leaguePairing.findUnique.mockResolvedValue({
    id: "pair-1",
    round: { season: { league: { id: "L1", creatorId: COMMISH } } },
    homeParticipant: { team: { ownerId: HOME } },
    awayParticipant: { team: { ownerId: AWAY } },
  });
}

describe("Lot G — league-match-sheet", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    // `resetAllMocks` vide aussi les implémentations : on repose les
    // résolveurs base-d'abord branchés sur la feuille (accès apothicaire et
    // règles spéciales d'équipe).
    mockResolveStaffConfig.mockResolvedValue({ apothecaryAllowed: true });
    mockResolveSpecialRules.mockImplementation(
      (_db: unknown, rosterSlug: string, ruleset: string) =>
        Promise.resolve(getSpecialRulesForTeam(rosterSlug, ruleset as never)),
    );
    mockPairing();
  });

  describe("droit administrateur", () => {
    it("un admin tiers agit comme commissaire", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        role: "user",
        roles: ["admin"],
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      // Passe le contrôle de rôle : l'erreur est celle de l'état, pas un 403.
      await expect(
        validateByCommissioner({ pairingId: "pair-1", userId: "admin-1" }),
      ).rejects.toMatchObject({ code: "already_validated" });
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: "admin-1" },
        select: { role: true, roles: true },
      });
    });

    it("un compte non admin reste refusé", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ role: "user", roles: [] });
      await expect(
        validateByCommissioner({ pairingId: "pair-1", userId: "stranger" }),
      ).rejects.toMatchObject({ code: "forbidden" });
    });

    it("un admin qui joue la rencontre n'est pas juge de son match", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ roles: ["admin"] });
      await expect(
        validateByCommissioner({ pairingId: "pair-1", userId: HOME }),
      ).rejects.toMatchObject({ code: "forbidden" });
      // Coach du match : le rôle n'est même pas consulté.
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    });

    it("le créateur n'entraîne aucune lecture de rôle", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      await expect(
        validateByCommissioner({ pairingId: "pair-1", userId: COMMISH }),
      ).rejects.toMatchObject({ code: "already_validated" });
      expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe("createMatchSheet", () => {
    it("returns the winning sheet if another coach creates it first", async () => {
      const sheet = { id: "created-by-other-coach", status: "draft" };
      mockPrisma.leagueMatchSheet.findUnique
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(sheet);
      mockPrisma.leagueMatchSheet.create.mockRejectedValueOnce(
        Object.assign(new Error("Unique constraint"), { code: "P2002" }),
      );

      await expect(
        createMatchSheet({ pairingId: "pair-1", userId: HOME }),
      ).resolves.toEqual(sheet);
    });
    it("rejects a non-participant", async () => {
      await expect(
        createMatchSheet({ pairingId: "pair-1", userId: "stranger" }),
      ).rejects.toMatchObject({ code: "not_a_participant" });
    });

    it("returns existing sheet (idempotent)", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      const out = await createMatchSheet({ pairingId: "pair-1", userId: HOME });
      expect(out).toMatchObject({ id: "ms1" });
      expect(mockPrisma.leagueMatchSheet.create).not.toHaveBeenCalled();
    });

    it("creates a draft sheet for a coach", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(null);
      mockPrisma.leagueMatchSheet.create.mockResolvedValue({
        id: "ms-new",
        status: "draft",
      });
      const out = await createMatchSheet({ pairingId: "pair-1", userId: AWAY });
      expect(out).toMatchObject({ status: "draft" });
    });

    it("allows the commissioner to open it", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(null);
      mockPrisma.leagueMatchSheet.create.mockResolvedValue({ id: "ms" });
      await expect(
        createMatchSheet({ pairingId: "pair-1", userId: COMMISH }),
      ).resolves.toBeDefined();
    });

    it("fige l'état complet (roster, staff, VE/VEA, trésorerie, fans) au démarrage", async () => {
      vi.mocked(updateTeamValues).mockResolvedValue({
        teamValue: 1_000_000,
        currentValue: 950_000,
      });
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(null);
      mockPrisma.leagueMatchSheet.create.mockResolvedValue({
        id: "ms-new",
        status: "draft",
      });
      // 11 joueurs disponibles de chaque côté : aucun journalier à baker
      // dans la CTV figée.
      const elevenPlayers = Array.from({ length: 11 }, (_, i) => ({
        id: `p${i + 1}`,
        number: i + 1,
        name: `J${i + 1}`,
        position: "human_lineman",
        dead: false,
        missNextMatch: false,
      }));
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", teamValue: 1, currentValue: 1, treasury: 60_000, dedicatedFans: 3, players: elevenPlayers },
        { id: "team-away", name: "Gouged Eye", roster: "orc", teamValue: 1, currentValue: 1, treasury: 25_000, dedicatedFans: 1, players: elevenPlayers },
      ]);
      // Le gel de démarrage capture le roster COMPLET (staff inclus), lu
      // APRÈS le refresh VE/VEA (d'où les valeurs rafraîchies ici).
      vi.mocked(captureRosterSnapshot).mockImplementation(
        async (teamId: string) =>
          ({
            capturedAt: 1,
            roster: teamId === "team-home" ? "human" : "orc",
            players: [],
            teamValue: 1_000_000,
            currentValue: 950_000,
            treasury: teamId === "team-home" ? 60_000 : 25_000,
            dedicatedFans: teamId === "team-home" ? 3 : 1,
            rerolls: 3,
            cheerleaders: 2,
            assistants: 1,
            apothecary: true,
          }) as never,
      );
      mockPrisma.leagueMatchSheet.create.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms-new",
          ...a.data,
        }),
      );

      const out = await createMatchSheet({ pairingId: "pair-1", userId: HOME });

      const data = mockPrisma.leagueMatchSheet.create.mock.calls[0][0].data;
      const home = JSON.parse(data.rosterSnapshotHome as string);
      expect(home).toMatchObject({
        // VE/VEA rafraîchies juste avant le gel.
        teamValue: 1_000_000,
        currentValue: 950_000,
        // Trésorerie ET fans figés au démarrage, comme la VE/VEA.
        treasury: 60_000,
        dedicatedFans: 3,
        // Staff figé au démarrage (relances, pom-pom, assistants, apo).
        rerolls: 3,
        cheerleaders: 2,
        assistants: 1,
        apothecary: true,
      });
      const away = JSON.parse(data.rosterSnapshotAway as string);
      expect(away).toMatchObject({ treasury: 25_000, dedicatedFans: 1 });
      // Le roster est figé DÈS LE DÉMARRAGE (plus à la 1re soumission).
      expect(Array.isArray(home.players)).toBe(true);
      expect(
        (out as { rosterSnapshotHome?: unknown }).rosterSnapshotHome,
      ).toBeDefined();
    });

    // Retour testeur : une feuille de J3 ouverte avant la validation de J2
    // figeait l'état d'avant J2. Une rencontre antérieure encore ouverte
    // bloque désormais l'ouverture — sauf si le commissaire force.
    describe("garde d'ouverture : rencontre antérieure non close", () => {
      function arrangeBlocked() {
        mockPrisma.leaguePairing.findUnique.mockResolvedValue({
          id: "pair-1",
          round: {
            seasonId: "S1",
            roundNumber: 3,
            season: { league: { id: "L1", creatorId: COMMISH } },
          },
          homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
          awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
        });
        mockPrisma.leaguePairing.findMany.mockResolvedValue([
          {
            id: "pair-j2",
            status: "scheduled",
            round: { roundNumber: 2, name: null },
            homeParticipant: { teamId: "team-home", team: { name: "Paladins" } },
            awayParticipant: { teamId: "team-x", team: { name: "Elfes" } },
          },
        ]);
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(null);
        mockPrisma.leagueMatchSheet.create.mockResolvedValue({
          id: "ms-new",
          status: "draft",
        });
      }

      it("refuse un coach, rencontres bloquantes à l'appui", async () => {
        arrangeBlocked();
        const err = await createMatchSheet({
          pairingId: "pair-1",
          userId: HOME,
        }).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(MatchSheetError);
        expect(err).toMatchObject({
          code: "previous_match_pending",
          details: {
            canForce: false,
            blocking: [
              expect.objectContaining({
                pairingId: "pair-j2",
                roundLabel: "journée 2",
                teamNames: ["Paladins"],
              }),
            ],
          },
        });
        expect(mockPrisma.leagueMatchSheet.create).not.toHaveBeenCalled();
        // La requête ne lit que les journées antérieures de la saison, non
        // closes, des deux équipes.
        expect(mockPrisma.leaguePairing.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              id: { not: "pair-1" },
              status: { notIn: ["played", "forfeit_home", "forfeit_away", "cancelled"] },
              round: { seasonId: "S1", roundNumber: { lt: 3 } },
            }),
          }),
        );
      });

      it("un coach ne peut pas forcer", async () => {
        arrangeBlocked();
        await expect(
          createMatchSheet({ pairingId: "pair-1", userId: HOME, force: true }),
        ).rejects.toMatchObject({ code: "previous_match_pending" });
        expect(mockPrisma.leagueMatchSheet.create).not.toHaveBeenCalled();
      });

      it("le commissaire est prévenu qu'il peut forcer…", async () => {
        arrangeBlocked();
        await expect(
          createMatchSheet({ pairingId: "pair-1", userId: COMMISH }),
        ).rejects.toMatchObject({
          code: "previous_match_pending",
          details: { canForce: true },
        });
      });

      it("… et ouvre la feuille quand il force", async () => {
        arrangeBlocked();
        const out = await createMatchSheet({
          pairingId: "pair-1",
          userId: COMMISH,
          force: true,
        });
        expect(out).toMatchObject({ id: "ms-new" });
        expect(mockPrisma.leagueMatchSheet.create).toHaveBeenCalled();
      });

      it("aucune rencontre antérieure ouverte : la feuille s'ouvre", async () => {
        arrangeBlocked();
        mockPrisma.leaguePairing.findMany.mockResolvedValue([]);
        const out = await createMatchSheet({ pairingId: "pair-1", userId: HOME });
        expect(out).toMatchObject({ id: "ms-new" });
      });

      it("une feuille déjà ouverte se relit sans garde", async () => {
        arrangeBlocked();
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "draft",
        });
        const out = await createMatchSheet({ pairingId: "pair-1", userId: HOME });
        expect(out).toMatchObject({ id: "ms1" });
        expect(mockPrisma.leaguePairing.findMany).not.toHaveBeenCalled();
      });

      it("garde illisible : best-effort, la feuille s'ouvre", async () => {
        arrangeBlocked();
        mockPrisma.leaguePairing.findMany.mockRejectedValue(new Error("db down"));
        const out = await createMatchSheet({ pairingId: "pair-1", userId: HOME });
        expect(out).toMatchObject({ id: "ms-new" });
      });
    });

    it("gel de démarrage best-effort : un échec n'empêche pas l'ouverture", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(null);
      mockPrisma.leagueMatchSheet.create.mockResolvedValue({
        id: "ms-new",
        status: "draft",
      });
      mockPrisma.team.findMany.mockRejectedValue(new Error("db down"));
      const out = await createMatchSheet({ pairingId: "pair-1", userId: HOME });
      expect(out).toMatchObject({ id: "ms-new", status: "draft" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });
  });

  describe("collaborative sheet patches", () => {
    it("refuses a stale change to the same shared field", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        weatherTable: "classic",
        weather: "rain",
      });
      await expect(updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { weather: "snow", base: { weatherTable: "classic", weather: "sun" } },
      })).rejects.toMatchObject({
        code: "sheet_conflict",
        details: { fields: { weather: "rain" } },
      });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("merges the player's own MVP without removing the opposing MVP", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "submitted_home",
        submittedByHomeAt: new Date("2026-01-01"),
        motmPlayerIds: ["home-mvp"],
      });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", roster: "human", players: [{ id: "home-mvp" }] },
        { id: "team-away", roster: "orc", players: [{ id: "away-mvp" }] },
      ]);
      await updatePostMatch({
        pairingId: "pair-1",
        userId: AWAY,
        payload: { motmAway: "away-mvp", base: { motmAway: null } },
      });
      expect(mockPrisma.leagueMatchSheet.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({
          motmPlayerIds: ["home-mvp", "away-mvp"],
        }) }),
      );
    });
  });

  // Retour testeur : une feuille ouverte avant la validation (ou après
  // l'invalidation) d'une rencontre précédente garde un état périmé. Un
  // coach ou le commissaire la met à jour tant que personne n'a soumis.
  describe("refreshMatchSheetSnapshots", () => {
    const elevenPlayers = Array.from({ length: 11 }, (_, i) => ({
      id: `p${i + 1}`,
      number: i + 1,
      name: `J${i + 1}`,
      position: "human_lineman",
      dead: false,
      missNextMatch: false,
    }));

    function arrangeDraft(over: Record<string, unknown> = {}) {
      vi.mocked(updateTeamValues).mockResolvedValue({
        teamValue: 1_100_000,
        currentValue: 1_050_000,
      });
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", teamValue: 1, currentValue: 1, treasury: 60_000, dedicatedFans: 3, players: elevenPlayers },
        { id: "team-away", name: "Gouged Eye", roster: "orc", teamValue: 1, currentValue: 1, treasury: 25_000, dedicatedFans: 1, players: elevenPlayers },
      ]);
      // Ancien gel : un joueur « p-dead » que le roster courant n'a plus.
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        rosterSnapshotHome: JSON.stringify({
          capturedAt: 1,
          treasury: 10_000,
          players: [
            { id: "p1", number: 1, name: "J1" },
            { id: "p-dead", number: 9, name: "Mort en J2" },
          ],
        }),
        rosterSnapshotAway: JSON.stringify({ capturedAt: 1, players: [] }),
        ...over,
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      vi.mocked(captureRosterSnapshot).mockImplementation(
        async (teamId: string) =>
          ({
            capturedAt: 2,
            roster: teamId === "team-home" ? "human" : "orc",
            players:
              teamId === "team-home" ? [{ id: "p1", number: 1, name: "J1" }] : [],
            teamValue: 1_100_000,
            currentValue: 1_050_000,
            treasury: teamId === "team-home" ? 70_000 : 25_000,
            dedicatedFans: 3,
            rerolls: 3,
            cheerleaders: 0,
            assistants: 0,
            apothecary: false,
          }) as never,
      );
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          status: "draft",
          ...a.data,
        }),
      );
    }

    it("refait le gel des deux côtés depuis l'état courant, sans préserver l'ancien", async () => {
      arrangeDraft();
      await refreshMatchSheetSnapshots({ pairingId: "pair-1", userId: HOME });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      const home = JSON.parse(data.rosterSnapshotHome as string);
      // La trésorerie figée (10 000) n'est PAS préservée : c'est l'état
      // courant (après la rencontre précédente) qui fait foi.
      expect(home).toMatchObject({ capturedAt: 2, treasury: 70_000 });
      expect(home.players.map((p: { id: string }) => p.id)).toEqual(["p1"]);
      expect(data.rosterSnapshotAway).toBeDefined();
    });

    it("le commissaire peut mettre la feuille à jour", async () => {
      arrangeDraft();
      await expect(
        refreshMatchSheetSnapshots({ pairingId: "pair-1", userId: COMMISH }),
      ).resolves.toBeDefined();
    });

    it("refuse un tiers", async () => {
      arrangeDraft();
      await expect(
        refreshMatchSheetSnapshots({ pairingId: "pair-1", userId: "stranger" }),
      ).rejects.toMatchObject({ code: "not_a_participant" });
    });

    it("refuse une feuille déjà soumise : la soumission porte sur l'ancien état", async () => {
      arrangeDraft({ status: "submitted_home" });
      await expect(
        refreshMatchSheetSnapshots({ pairingId: "pair-1", userId: AWAY }),
      ).rejects.toMatchObject({ code: "invalid_status" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("refuse si la saisie cite un joueur que le nouveau gel ne connaît plus", async () => {
      arrangeDraft();
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([
        { actorPlayerId: "p-dead", targetPlayerId: null },
      ]);
      const err = await refreshMatchSheetSnapshots({
        pairingId: "pair-1",
        userId: HOME,
      }).catch((e: unknown) => e);
      expect(err).toMatchObject({
        code: "refresh_orphan_players",
        details: { players: [{ id: "p-dead", label: "n°9 Mort en J2" }] },
      });
      expect((err as Error).message).toContain("n°9 Mort en J2");
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("gel impossible : rien n'est écrit", async () => {
      arrangeDraft();
      mockPrisma.team.findMany.mockRejectedValue(new Error("db down"));
      await expect(
        refreshMatchSheetSnapshots({ pairingId: "pair-1", userId: HOME }),
      ).rejects.toMatchObject({ code: "refresh_failed" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });
  });

  describe("addEvent", () => {
    it("replays a successful request without adding the goal again", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({ id: "ms1", status: "draft" });
      mockPrisma.leagueMatchEventRequest.findUnique.mockResolvedValue({ eventId: "e1" });
      mockPrisma.leagueMatchEvent.findUnique.mockResolvedValue({ id: "e1" });

      await expect(addEvent({
        pairingId: "pair-1",
        userId: HOME,
        event: { kind: "touchdown", team: "home", mutationId: "one-request" },
      })).resolves.toMatchObject({ id: "e1" });
      expect(mockPrisma.leagueMatchEvent.create).not.toHaveBeenCalled();
    });

    it("requires confirmation when the opposing coach already logged the goal", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({ id: "ms1", status: "draft" });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([
        { id: "e1", kind: "touchdown", team: "home", meta: { half: 1, turn: 3 } },
      ]);
      const event = { kind: "touchdown", team: "home", mutationId: "away-request", half: 1, turn: 3 } as const;
      await expect(addEvent({ pairingId: "pair-1", userId: AWAY, event }))
        .rejects.toMatchObject({
          code: "sheet_event_duplicate",
          details: { event: { id: "e1" } },
        });
      expect(mockPrisma.leagueMatchEvent.create).not.toHaveBeenCalled();

      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e2" });
      await expect(addEvent({
        pairingId: "pair-1",
        userId: AWAY,
        event: { ...event, confirmDuplicateOf: "e1" },
      })).resolves.toMatchObject({ id: "e2" });
    });
    it("rejects invalid kind", async () => {
      await expect(
        addEvent({
          pairingId: "pair-1",
          userId: HOME,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          event: { kind: "nope" as any },
        }),
      ).rejects.toMatchObject({ code: "invalid_event" });
    });

    it("rejects when sheet missing", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(null);
      await expect(
        addEvent({
          pairingId: "pair-1",
          userId: HOME,
          event: { kind: "touchdown", team: "home" },
        }),
      ).rejects.toMatchObject({ code: "sheet_not_found" });
    });

    it("rejects editing a validated sheet", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      await expect(
        addEvent({
          pairingId: "pair-1",
          userId: HOME,
          event: { kind: "touchdown", team: "home" },
        }),
      ).rejects.toMatchObject({ code: "already_validated" });
    });

    it("creates an event for a coach", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e1" });
      const out = await addEvent({
        pairingId: "pair-1",
        userId: AWAY,
        event: {
          kind: "casualty",
          team: "away",
          actorPlayerId: "a1",
          targetPlayerId: "h2",
          injurySeverity: "dead",
        },
      });
      expect(out).toMatchObject({ id: "e1" });
      const args = mockPrisma.leagueMatchEvent.create.mock.calls[0][0];
      expect(args.data.kind).toBe("casualty");
      expect(args.data.injurySeverity).toBe("dead");
    });

    it("ferme les pronostics de la rencontre au premier évènement consigné", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e1" });
      await addEvent({
        pairingId: "pair-1",
        userId: HOME,
        event: { kind: "touchdown", team: "home" },
      });
      expect(mockMarkPredictionsClosed).toHaveBeenCalledWith("pair-1");
    });

    it("ne touche à aucun pronostic sur une rencontre de COUPE", async () => {
      mockPrisma.leaguePairing.findUnique.mockReset();
      mockPrisma.leaguePairing.findUnique.mockResolvedValue(null);
      mockPrisma.cupPairing.findUnique.mockResolvedValue({
        id: "pair-1",
        homeTeamId: "team-home",
        awayTeamId: "team-away",
        homeTeam: { ownerId: HOME },
        awayTeam: { ownerId: AWAY },
        round: { cup: { id: "cup-1", name: "Coupe", creatorId: COMMISH } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e1" });
      await addEvent({
        pairingId: "pair-1",
        userId: HOME,
        event: { kind: "touchdown", team: "home" },
      });
      expect(mockMarkPredictionsClosed).not.toHaveBeenCalled();
    });

    it("accepte tout évènement sur une coupe en saisie SIMPLIFIÉE (le mode ne gouverne que le formulaire)", async () => {
      mockPrisma.leaguePairing.findUnique.mockReset();
      mockPrisma.leaguePairing.findUnique.mockResolvedValue(null);
      mockPrisma.cupPairing.findUnique.mockResolvedValue({
        id: "pair-1",
        homeTeamId: "team-home",
        awayTeamId: "team-away",
        homeTeam: { ownerId: HOME },
        awayTeam: { ownerId: AWAY },
        round: {
          cup: {
            id: "cup-1",
            name: "Coupe",
            creatorId: COMMISH,
            sheetEntryMode: "simplified",
          },
        },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e1" });
      await addEvent({
        pairingId: "pair-1",
        userId: HOME,
        event: { kind: "kickoff", team: "home", half: 2, turn: 3 },
      });
      const args = mockPrisma.leagueMatchEvent.create.mock.calls[0][0];
      expect(args.data.kind).toBe("kickoff");
      expect(args.data.meta).toEqual({ half: 2, turn: 3 });
    });

    it("merges half/turn into meta", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e1" });
      await addEvent({
        pairingId: "pair-1",
        userId: HOME,
        event: { kind: "touchdown", team: "home", half: 2, turn: 5 },
      });
      const args = mockPrisma.leagueMatchEvent.create.mock.calls[0][0];
      expect(args.data.meta).toEqual({ half: 2, turn: 5 });
    });

    it("preserves provided meta alongside half/turn", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e1" });
      await addEvent({
        pairingId: "pair-1",
        userId: HOME,
        event: {
          kind: "casualty",
          team: "home",
          half: 1,
          meta: { stat: "st" },
        },
      });
      const args = mockPrisma.leagueMatchEvent.create.mock.calls[0][0];
      expect(args.data.meta).toEqual({ stat: "st", half: 1 });
    });

    it("leaves meta undefined when no half/turn/meta", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.create.mockResolvedValue({ id: "e1" });
      await addEvent({
        pairingId: "pair-1",
        userId: HOME,
        event: { kind: "touchdown", team: "home" },
      });
      const args = mockPrisma.leagueMatchEvent.create.mock.calls[0][0];
      expect(args.data.meta).toBeUndefined();
    });
  });

  describe("removeEvent", () => {
    it("rejects event from another sheet", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.findUnique.mockResolvedValue({
        id: "e1",
        matchSheetId: "OTHER",
      });
      await expect(
        removeEvent({ pairingId: "pair-1", userId: HOME, eventId: "e1" }),
      ).rejects.toMatchObject({ code: "event_not_found" });
    });

    it("deletes an event", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.findUnique.mockResolvedValue({
        id: "e1",
        matchSheetId: "ms1",
      });
      mockPrisma.leagueMatchEvent.delete.mockResolvedValue({});
      await expect(
        removeEvent({ pairingId: "pair-1", userId: HOME, eventId: "e1" }),
      ).resolves.toMatchObject({ deleted: true });
    });
  });

  describe("submitByCoach", () => {
    it("refuses approval of content that changed after the coach read it", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1", status: "draft", contentRevision: 7,
      });
      await expect(submitByCoach({
        pairingId: "pair-1", userId: HOME, contentRevision: 6,
      })).rejects.toMatchObject({ code: "sheet_content_changed" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });
    it("preserves both approvals and the original timestamp on repeated submit", async () => {
      const sheet = {
        id: "ms1",
        status: "both_submitted",
        submittedByHomeAt: new Date("2026-01-01"),
        submittedByAwayAt: new Date("2026-01-02"),
      };
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(sheet);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (args: { data: Record<string, unknown> }) => ({ ...sheet, ...args.data }),
      );

      await expect(
        submitByCoach({ pairingId: "pair-1", userId: HOME }),
      ).resolves.toEqual(sheet);
      expect(mockPush).not.toHaveBeenCalled();
    });
    it("rejects a non-coach (commissioner cannot submit)", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      await expect(
        submitByCoach({ pairingId: "pair-1", userId: COMMISH }),
      ).rejects.toMatchObject({ code: "not_a_participant" });
    });

    it("home submit on draft -> submitted_home", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        submittedByHomeAt: null,
        submittedByAwayAt: null,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await submitByCoach({ pairingId: "pair-1", userId: HOME });
      expect((out as { status: string }).status).toBe("submitted_home");
      // Une saisie soumise vaut match joué : les pronostics se ferment.
      expect(mockMarkPredictionsClosed).toHaveBeenCalledWith("pair-1");
    });

    it("away submit when home already submitted -> both_submitted + notifies commissioner", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "submitted_home",
        submittedByHomeAt: new Date(),
        submittedByAwayAt: null,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      // notifyCommissionerSheetReady re-reads the pairing for team names.
      mockPrisma.leaguePairing.findUnique.mockResolvedValueOnce({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leaguePairing.findUnique.mockResolvedValueOnce({
        homeParticipant: { team: { name: "Reikland" } },
        awayParticipant: { team: { name: "Gouged Eye" } },
      });
      const out = await submitByCoach({ pairingId: "pair-1", userId: AWAY });
      expect((out as { status: string }).status).toBe("both_submitted");
      // fire-and-forget : laisse la microtask s'executer.
      await Promise.resolve();
      expect(mockPush).toHaveBeenCalledWith(
        expect.objectContaining({
          commissionerUserId: COMMISH,
          leagueId: "L1",
          pairingId: "pair-1",
        }),
      );
    });

    it("E11 — fige les rosters des 2 équipes à la première soumission", async () => {
      vi.mocked(captureRosterSnapshot).mockImplementation(
        async (teamId: string) =>
          ({ capturedAt: 1, roster: "human", players: [], teamId }) as never,
      );
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        submittedByHomeAt: null,
        submittedByAwayAt: null,
        rosterSnapshotHome: null,
        rosterSnapshotAway: null,
      });
      // loadSheetTeams : pairing (teamIds) + teams.
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", currentValue: 1, treasury: 0, players: [] },
        { id: "team-away", name: "Gouged Eye", roster: "orc", currentValue: 1, treasury: 0, players: [] },
      ]);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      await submitByCoach({ pairingId: "pair-1", userId: HOME });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(JSON.parse(data.rosterSnapshotHome as string)).toMatchObject({
        teamId: "team-home",
      });
      expect(JSON.parse(data.rosterSnapshotAway as string)).toMatchObject({
        teamId: "team-away",
      });
      // Les joueurs absents (missNextMatch) ne participent pas au match :
      // la « version du match » figée les exclut.
      expect(captureRosterSnapshot).toHaveBeenCalledWith("team-home", {
        excludeMissNextMatch: true,
      });
      expect(captureRosterSnapshot).toHaveBeenCalledWith("team-away", {
        excludeMissNextMatch: true,
      });
    });

    it("fige une VEA fraîche + valeur des journaliers dans l'en-tête (CTV du match)", async () => {
      // VE 1000k, 2 absents (90k + 70k) -> VEA fraîche 840k. L'équipe
      // domicile aligne 9 joueurs -> 2 journaliers lineman humain (50k
      // chacun) -> CTV du match figée = 840k + 100k = 940k.
      vi.mocked(updateTeamValues).mockResolvedValue({
        teamValue: 1_000_000,
        currentValue: 840_000,
      });
      vi.mocked(captureRosterSnapshot).mockImplementation(
        async (teamId: string) =>
          ({
            capturedAt: 1,
            roster: "human",
            teamValue: 1_000_000,
            currentValue: 840_000,
            players: [],
            teamId,
          }) as never,
      );
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        submittedByHomeAt: null,
        submittedByAwayAt: null,
        rosterSnapshotHome: null,
        rosterSnapshotAway: null,
      });
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      const players = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `p${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "human_lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        // 9 joueurs disponibles -> 2 journaliers.
        { id: "team-home", name: "Reikland", roster: "human", currentValue: 1, treasury: 0, players: players(9) },
        // 11 joueurs -> aucun journalier, VEA figée telle quelle.
        { id: "team-away", name: "Gouged Eye", roster: "human", currentValue: 1, treasury: 0, players: players(11) },
      ]);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );

      await submitByCoach({ pairingId: "pair-1", userId: HOME });

      // VE/VEA rafraîchies AVANT capture pour les 2 équipes.
      expect(updateTeamValues).toHaveBeenCalledWith(expect.anything(), "team-home");
      expect(updateTeamValues).toHaveBeenCalledWith(expect.anything(), "team-away");
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      const home = JSON.parse(data.rosterSnapshotHome as string);
      const away = JSON.parse(data.rosterSnapshotAway as string);
      expect(home.currentValue).toBe(940_000); // 840k + 2 × 50k
      expect(home.players).toHaveLength(2); // les 2 journaliers figés
      expect(away.currentValue).toBe(840_000); // pas de journalier
    });

    it("E11 — ne re-capture pas si le snapshot existe déjà", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "submitted_home",
        submittedByHomeAt: new Date(),
        submittedByAwayAt: null,
        rosterSnapshotHome: '{"players":[]}',
        rosterSnapshotAway: '{"players":[]}',
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      // notifyCommissionerSheetReady re-lit le pairing.
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME, name: "R" } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY, name: "G" } },
      });
      await submitByCoach({ pairingId: "pair-1", userId: AWAY });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.rosterSnapshotHome).toBeUndefined();
      expect(data.rosterSnapshotAway).toBeUndefined();
    });

    it("remplace le gel d'en-tête (création) par le snapshot complet en PRÉSERVANT les valeurs figées", async () => {
      vi.mocked(captureRosterSnapshot).mockImplementation(
        async (teamId: string) =>
          ({
            capturedAt: 2,
            roster: "human",
            // Valeurs LIVE au moment de la soumission — elles ont bougé
            // depuis le démarrage et ne doivent PAS écraser le gel.
            teamValue: 1_200_000,
            currentValue: 1_150_000,
            treasury: 99_000,
            dedicatedFans: 4,
            players: [],
            teamId,
          }) as never,
      );
      const headerOnly = (treasury: number) =>
        JSON.stringify({
          capturedAt: 1,
          headerOnly: true,
          teamValue: 900_000,
          currentValue: 850_000,
          treasury,
          dedicatedFans: 2,
        });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        submittedByHomeAt: null,
        submittedByAwayAt: null,
        rosterSnapshotHome: headerOnly(35_000),
        rosterSnapshotAway: headerOnly(15_000),
      });
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      const players = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `p${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "human_lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", currentValue: 1, treasury: 0, players: players(11) },
        { id: "team-away", name: "Gouged Eye", roster: "human", currentValue: 1, treasury: 0, players: players(11) },
      ]);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );

      await submitByCoach({ pairingId: "pair-1", userId: HOME });

      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      const home = JSON.parse(data.rosterSnapshotHome as string);
      // Roster complet capturé (le snapshot n'est plus « en-tête seul »)…
      expect(Array.isArray(home.players)).toBe(true);
      expect(home.headerOnly).toBeUndefined();
      // …mais l'en-tête garde les valeurs du DÉMARRAGE du match.
      expect(home).toMatchObject({
        teamValue: 900_000,
        currentValue: 850_000,
        treasury: 35_000,
        dedicatedFans: 2,
      });
      const away = JSON.parse(data.rosterSnapshotAway as string);
      expect(away.treasury).toBe(15_000);
    });

    it("does not notify when only one coach submitted", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        submittedByHomeAt: null,
        submittedByAwayAt: null,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      await submitByCoach({ pairingId: "pair-1", userId: HOME });
      await Promise.resolve();
      expect(mockPush).not.toHaveBeenCalled();
    });
  });

  describe("unsubmitByCoach", () => {
    it("away unsubmit from both_submitted -> submitted_home", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        submittedByHomeAt: new Date(),
        submittedByAwayAt: new Date(),
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await unsubmitByCoach({ pairingId: "pair-1", userId: AWAY });
      expect((out as { status: string }).status).toBe("submitted_home");
    });

    it("home unsubmit when alone -> draft", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "submitted_home",
        submittedByHomeAt: new Date(),
        submittedByAwayAt: null,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await unsubmitByCoach({ pairingId: "pair-1", userId: HOME });
      expect((out as { status: string }).status).toBe("draft");
    });
  });

  describe("validateByCommissioner", () => {
    it("does not finalize a sheet after failure in the offline result pipeline", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      mockRecordOffline.mockResolvedValue({ skipped: true, reason: "record-failed" });

      await expect(validateByCommissioner({ pairingId: "pair-1", userId: COMMISH }))
        .rejects.toMatchObject({ code: "sheet_validation_failed" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("rejects a commissioner validation of an old version", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        contentRevision: 7,
      });

      await expect(validateByCommissioner({
        pairingId: "pair-1", userId: COMMISH, contentRevision: 6,
      })).rejects.toMatchObject({ code: "sheet_content_changed" });
      expect(mockRecordOffline).not.toHaveBeenCalled();
    });
    it("rejects a coach", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
      });
      await expect(
        validateByCommissioner({ pairingId: "pair-1", userId: HOME }),
      ).rejects.toMatchObject({ code: "forbidden" });
    });

    it("freezes derived score from events and applies offline effects", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([
        { kind: "touchdown", team: "home", actorPlayerId: "h1" },
        { kind: "touchdown", team: "home", actorPlayerId: "h1" },
        { kind: "touchdown", team: "away", actorPlayerId: "a1" },
      ]);
      mockRecordOffline.mockResolvedValue({
        recorded: true,
        pairingId: "pair-1",
        matchId: "m1",
        winner: "home",
        sppPlayersUpdated: 2,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await validateByCommissioner({
        pairingId: "pair-1",
        userId: COMMISH,
      });
      expect(out.summary.scoreHome).toBe(2);
      expect(out.summary.scoreAway).toBe(1);
      expect(out.effects).toEqual({ applied: true });
      // Le pipeline offline a bien ete appele avec le score derive.
      const offlineArgs = mockRecordOffline.mock.calls[0][0];
      expect(offlineArgs).toMatchObject({
        pairingId: "pair-1",
        scoreHome: 2,
        scoreAway: 1,
      });
      const updateArgs = mockPrisma.leagueMatchSheet.update.mock.calls[0][0];
      expect(updateArgs.data).toMatchObject({
        status: "validated",
        scoreHome: 2,
        scoreAway: 1,
        validatedById: COMMISH,
      });
    });

    // Une agression qui blesse n'est une sortie — persistée au classement
    // (casualtiesAway) et au joueur (casualties -> PSP) — que sous la Prière
    // « Frénésie d'Agression » de SON côté.
    it.each([
      {
        label: "sans prière : agression comptée en agression, pas en sortie",
        prayersAway: null,
        casualtiesAway: 0,
        casualties: 0,
      },
      {
        label: "sous Frénésie d'Agression : l'agression devient une sortie",
        prayersAway: [{ roll: 13, prayerId: "fouling-frenzy" }],
        casualtiesAway: 1,
        casualties: 1,
      },
      {
        label: "la prière du domicile ne qualifie pas l'agression de l'extérieur",
        prayersHome: [{ roll: 13, prayerId: "fouling-frenzy" }],
        prayersAway: null,
        casualtiesAway: 0,
        casualties: 0,
      },
    ])("$label", async ({ prayersHome, prayersAway, casualtiesAway, casualties }) => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
        prayersHome: prayersHome ?? null,
        prayersAway,
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([
        {
          kind: "casualty",
          team: "home",
          actorPlayerId: "h1",
          targetPlayerId: "a9",
          causeDetail: "block",
          // Une Commotion (badly_hurt) n'a pas de suite : seule une blessure
          // durable est persistée — d'où une BP ici, pour l'assertion.
          injurySeverity: "niggling",
        },
        {
          kind: "aggression",
          team: "away",
          actorPlayerId: "a3",
          targetPlayerId: "h2",
          injurySeverity: "mng",
        },
      ]);
      mockRecordOffline.mockResolvedValue({
        recorded: true,
        pairingId: "pair-1",
        matchId: "m1",
        winner: "draw",
        sppPlayersUpdated: 2,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await validateByCommissioner({
        pairingId: "pair-1",
        userId: COMMISH,
      });
      // Le blocage est une sortie dans tous les cas.
      expect(out.summary.casualtiesHome).toBe(1);
      expect(out.summary.casualtiesAway).toBe(casualtiesAway);
      const offlineArgs = mockRecordOffline.mock.calls[0][0];
      expect(offlineArgs).toMatchObject({
        casualtiesHome: 1,
        casualtiesAway,
      });
      expect(offlineArgs.playerStats).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ teamPlayerId: "h1", casualties: 1 }),
          expect.objectContaining({ teamPlayerId: "a3", casualties }),
        ]),
      );
      // Les deux blessures sont appliquées quoi qu'il arrive.
      expect(offlineArgs.injuries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ teamPlayerId: "a9" }),
          expect.objectContaining({ teamPlayerId: "h2" }),
        ]),
      );
    });

    it("remonte les jets de Haine dans la reponse de validation", async () => {
      // Le D6 est lance serveur : sans ce retour, le commissaire ne saurait
      // jamais qu'un jet a eu lieu.
      const hateRolls = [
        {
          playerId: "h2",
          playerName: "Grognak",
          teamId: "team-home",
          keyword: "Orque",
          skillSlug: "hate-orque",
          roll: 5,
          granted: true,
        },
      ];
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      mockRecordOffline.mockResolvedValue({
        recorded: true,
        pairingId: "pair-1",
        matchId: "m1",
        winner: "home",
        sppPlayersUpdated: 0,
        hateRolls,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          ...a.data,
        }),
      );

      const out = await validateByCommissioner({
        pairingId: "pair-1",
        userId: COMMISH,
      });

      expect(out.hateRolls).toEqual(hateRolls);
    });

    it("rend une liste de jets vide quand le pipeline a ete saute", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      mockRecordOffline.mockResolvedValue({
        skipped: true,
        reason: "match-already-scored",
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          ...a.data,
        }),
      );

      const out = await validateByCommissioner({
        pairingId: "pair-1",
        userId: COMMISH,
      });

      expect(out.hateRolls).toEqual([]);
    });

    it("marks validated even when offline pipeline skips (already scored)", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      mockRecordOffline.mockResolvedValue({
        skipped: true,
        reason: "match-already-scored",
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await validateByCommissioner({
        pairingId: "pair-1",
        userId: COMMISH,
      });
      expect(out.effects).toEqual({
        applied: false,
        reason: "match-already-scored",
      });
      expect(mockPrisma.leagueMatchSheet.update).toHaveBeenCalled();
    });

    it("does not validate if offline pipeline throws", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      mockRecordOffline.mockRejectedValue(new Error("boom"));
      await expect(
        validateByCommissioner({ pairingId: "pair-1", userId: COMMISH }),
      ).rejects.toThrow(/boom/);
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("rejects double validation", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      await expect(
        validateByCommissioner({ pairingId: "pair-1", userId: COMMISH }),
      ).rejects.toMatchObject({ code: "already_validated" });
    });

    it("applique les évolutions à l'étape 3 de la séquence (avant les embauches) et réécrit les entrées enrichies", async () => {
      // Pairing avec teamIds pour loadSheetTeams (budget + application).
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "H", roster: "human", players: [] },
        { id: "team-away", name: "A", roster: "orc", players: [] },
      ]);
      const staged = [{ playerId: "h1", type: "primary", skillSlug: "block" }];
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
        advancementsHome: staged,
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      // Le hook d'évolutions est joué PAR le pipeline offline, entre les
      // PSP/blessures et les embauches (séquence BB, étape 3 puis 4).
      let hookReceived = false;
      mockRecordOffline.mockImplementation(
        async (i: { applyAdvancements?: () => Promise<void> }) => {
          hookReceived = typeof i.applyAdvancements === "function";
          await i.applyAdvancements?.();
          return { recorded: true };
        },
      );
      const enriched = [{ ...staged[0], applied: true, cost: 6 }];
      mockApplyStaged.mockResolvedValue(enriched);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          ...a.data,
        }),
      );

      await validateByCommissioner({ pairingId: "pair-1", userId: COMMISH });

      expect(hookReceived).toBe(true);
      expect(mockApplyStaged).toHaveBeenCalledWith({
        teamId: "team-home",
        entries: staged,
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.advancementsHome).toEqual(enriched);
    });

    // Évolutions des JOURNALIERS : vérifiées à la validation (pas de ligne
    // TeamPlayer), matérialisées au recrutement, tracées sur la feuille.
    describe("évolutions des journaliers (étape 3, recrutement à l'étape 4)", () => {
      const JOURNEYMAN = "journeyman-home-1";
      const HIRE = { kind: "journeyman", name: "", cost: 0, journeymanId: JOURNEYMAN };

      function mockJourneymanMatch(sheet: Record<string, unknown>) {
        mockPrisma.leaguePairing.findUnique.mockResolvedValue({
          id: "pair-1",
          round: { season: { league: { id: "L1", creatorId: COMMISH } } },
          homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
          awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
        });
        const players = (prefix: string, count: number) =>
          Array.from({ length: count }, (_, i) => ({
            id: `${prefix}${i + 1}`,
            number: i + 1,
            name: `J${i + 1}`,
            position: "human_blitzer",
            dead: false,
            missNextMatch: false,
            spp: 0,
            skills: "",
            advancements: "[]",
            ma: 7,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
          }));
        mockPrisma.team.findMany.mockResolvedValue([
          // 10 joueurs -> journeyman-home-1, Trois-quart humain (Principale G).
          { id: "team-home", name: "H", roster: "human", players: players("h", 10) },
          { id: "team-away", name: "A", roster: "orc", players: players("a", 11) },
        ]);
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "both_submitted",
          motmPlayerIds: [],
          ...sheet,
        });
        // Le journalier marque un TD : 3 PSP, de quoi payer un tirage « Hasard ».
        mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([
          { kind: "touchdown", team: "home", actorPlayerId: JOURNEYMAN },
        ]);
        mockRecordOffline.mockResolvedValue({ recorded: true, hateRolls: [] });
        mockPrisma.leagueMatchSheet.update.mockImplementation(
          async (a: { data: Record<string, unknown> }) => ({
            id: "ms1",
            ...a.data,
          }),
        );
      }

      it("recrute le journalier avec la compétence tirée au sort et trace l'entrée appliquée", async () => {
        mockJourneymanMatch({});
        // Le tirage serveur donne les deux seuls candidats acceptés.
        const roll = await rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: HOME,
          journeymanId: JOURNEYMAN,
          category: "G",
        });
        const skill = roll.candidates[0];
        const staged = {
          playerId: JOURNEYMAN,
          type: "random-primary",
          category: "G",
          skillSlug: skill,
        };
        mockJourneymanMatch({ purchasesHome: [HIRE], advancementsHome: [staged] });

        await validateByCommissioner({ pairingId: "pair-1", userId: COMMISH });

        const offline = mockRecordOffline.mock.calls[0][0];
        expect(offline.purchasesHome[0]).toMatchObject({
          kind: "journeyman",
          position: "human_trois_quart",
          // Prix du poste + surcoût de VALEUR d'une Principale au hasard.
          cost: 50_000 + surchargeForAdvancement({ type: "random-primary" }),
          // 3 PSP gagnés - 3 PSP du 1er palier « Hasard ».
          spp: 0,
        });
        expect(offline.purchasesHome[0].skills.split(",")).toContain(skill);
        expect(JSON.parse(offline.purchasesHome[0].advancements)).toEqual([
          { skillSlug: skill, type: "random-primary", isRandom: true, at: 0 },
        ]);
        const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
        expect(data.advancementsHome).toEqual([
          { ...staged, applied: true, cost: 3 },
        ]);
      });

      it("A138 — débite la trésorerie du prix RECALCULÉ du journalier (poste + évolution), pas du montant saisi", async () => {
        mockJourneymanMatch({});
        const roll = await rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: HOME,
          journeymanId: JOURNEYMAN,
          category: "G",
        });
        const staged = {
          playerId: JOURNEYMAN,
          type: "random-primary",
          category: "G",
          skillSlug: roll.candidates[0],
        };
        // Le montant saisi sur la feuille n'est qu'un pré-remplissage : ici
        // laissé à 0. Une relance saisie à côté garde son montant.
        mockJourneymanMatch({
          purchasesHome: [
            { ...HIRE, cost: 0 },
            { kind: "reroll", name: "Relance", cost: 60_000 },
          ],
          advancementsHome: [staged],
        });

        await validateByCommissioner({ pairingId: "pair-1", userId: COMMISH });

        const offline = mockRecordOffline.mock.calls[0][0];
        const hirePrice =
          50_000 + surchargeForAdvancement({ type: "random-primary" });
        expect(offline.purchasesHome[0].cost).toBe(hirePrice);
        expect(offline.purchasesHome[1].cost).toBe(60_000);
        // Relance 60k + journalier au prix serveur : le 0 saisi est ignoré.
        expect(offline.treasuryDebitHome).toBe(60_000 + hirePrice);
        expect(offline.treasuryDebitAway).toBe(0);
      });

      it("écarte une compétence hors des deux candidats (anti-triche) : recruté au prix du poste, entrée refusée", async () => {
        mockJourneymanMatch({});
        const roll = await rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: HOME,
          journeymanId: JOURNEYMAN,
          category: "G",
        });
        const other = RANDOM_PRIMARY_SKILL_TABLE_2025.G.find(
          (slug) => !roll.candidates.includes(slug),
        ) as string;
        const staged = {
          playerId: JOURNEYMAN,
          type: "random-primary",
          category: "G",
          skillSlug: other,
        };
        mockJourneymanMatch({ purchasesHome: [HIRE], advancementsHome: [staged] });

        await validateByCommissioner({ pairingId: "pair-1", userId: COMMISH });

        const offline = mockRecordOffline.mock.calls[0][0];
        expect(offline.purchasesHome[0]).toMatchObject({
          kind: "journeyman",
          cost: 50_000,
          spp: 3,
          advancements: "[]",
        });
        expect(offline.purchasesHome[0].skills.split(",")).not.toContain(other);
        const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
        expect(data.advancementsHome).toEqual([
          { ...staged, applied: false, skipReason: "random-not-in-candidates" },
        ]);
      });

      it("journalier non recruté : l'entrée est CONSERVÉE et tracée, avec celle du roster, dans l'ordre", async () => {
        const journeymanEntry = {
          playerId: JOURNEYMAN,
          type: "primary",
          skillSlug: "block",
        };
        const rosterEntry = { playerId: "h1", type: "primary", skillSlug: "block" };
        mockJourneymanMatch({ advancementsHome: [journeymanEntry, rosterEntry] });
        mockRecordOffline.mockImplementation(
          async (i: { applyAdvancements?: () => Promise<void> }) => {
            await i.applyAdvancements?.();
            return { recorded: true, hateRolls: [] };
          },
        );
        const rosterApplied = { ...rosterEntry, applied: true, cost: 6 };
        mockApplyStaged.mockResolvedValue([rosterApplied]);

        await validateByCommissioner({ pairingId: "pair-1", userId: COMMISH });

        // Le roster passe par `applyStagedAdvancements`, SANS le journalier.
        expect(mockApplyStaged).toHaveBeenCalledWith({
          teamId: "team-home",
          entries: [rosterEntry],
        });
        const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
        expect(data.advancementsHome).toEqual([
          { ...journeymanEntry, applied: false, skipReason: "journeyman-not-hired" },
          rosterApplied,
        ]);
      });

      it("PSP du match insuffisants : recruté SANS son évolution (insufficient-spp)", async () => {
        const staged = { playerId: JOURNEYMAN, type: "primary", skillSlug: "block" };
        mockJourneymanMatch({ purchasesHome: [HIRE], advancementsHome: [staged] });
        // Aucun évènement : 0 PSP, une Principale coûte 6.
        mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);

        await validateByCommissioner({ pairingId: "pair-1", userId: COMMISH });

        const offline = mockRecordOffline.mock.calls[0][0];
        expect(offline.purchasesHome[0]).toMatchObject({
          kind: "journeyman",
          cost: 50_000,
          spp: 0,
          advancements: "[]",
        });
        const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
        expect(data.advancementsHome).toEqual([
          { ...staged, applied: false, skipReason: "insufficient-spp" },
        ]);
      });
    });

    it("n'applique PAS les évolutions quand le pipeline offline skip (déjà compté)", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        motmPlayerIds: [],
        advancementsHome: [
          { playerId: "h1", type: "primary", skillSlug: "block" },
        ],
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([]);
      mockRecordOffline.mockResolvedValue({
        skipped: true,
        reason: "match-already-scored",
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          ...a.data,
        }),
      );
      await validateByCommissioner({ pairingId: "pair-1", userId: COMMISH });
      expect(mockApplyStaged).not.toHaveBeenCalled();
    });
  });

  describe("getMatchSheet", () => {
    // Retour testeur : une J3 ouverte le 16/09 « reste comme si nos 2 teams
    // n'avaient pas joué ». La feuille signale désormais un gel périmé.
    describe("fraîcheur du gel", () => {
      const T0 = Date.parse("2026-09-16T10:00:00.000Z");
      function arrangeFrozen(status = "draft") {
        mockPrisma.leaguePairing.findUnique.mockResolvedValue({
          id: "pair-1",
          round: { season: { league: { id: "L1", creatorId: COMMISH } } },
          homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
          awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
        });
        mockPrisma.team.findMany.mockResolvedValue([]);
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms3",
          status,
          events: [],
          createdAt: new Date(T0),
          rosterSnapshotHome: JSON.stringify({ capturedAt: T0, players: [] }),
          rosterSnapshotAway: JSON.stringify({ capturedAt: T0, players: [] }),
        });
      }
      const validatedJ2 = {
        validatedAt: new Date(T0 + 3_600_000),
        invalidatedAt: null,
        pairing: {
          id: "pair-j2",
          round: { roundNumber: 2, name: null },
          homeParticipant: { teamId: "team-home", team: { name: "Paladins" } },
          awayParticipant: { teamId: "team-x", team: { name: "Elfes" } },
        },
      };

      it("une feuille de l'équipe validée après l'ouverture rend le gel périmé", async () => {
        arrangeFrozen();
        mockPrisma.leagueMatchSheet.findMany.mockResolvedValue([validatedJ2]);
        const out = await getMatchSheet({ pairingId: "pair-1", userId: HOME });
        expect(out.snapshotFreshness).toEqual({
          home: expect.objectContaining({
            pairingId: "pair-j2",
            kind: "validated",
            roundLabel: "journée 2",
          }),
          away: null,
          refreshable: true,
        });
        // Une seule lecture, bornée au plus ancien gel des deux côtés.
        expect(mockPrisma.leagueMatchSheet.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({
              id: { not: "ms3" },
              OR: [
                { validatedAt: { gt: new Date(T0) } },
                { invalidatedAt: { gt: new Date(T0) } },
              ],
            }),
          }),
        );
      });

      it("gel à jour : rien à signaler", async () => {
        arrangeFrozen();
        mockPrisma.leagueMatchSheet.findMany.mockResolvedValue([]);
        const out = await getMatchSheet({ pairingId: "pair-1", userId: HOME });
        expect(out.snapshotFreshness).toEqual({
          home: null,
          away: null,
          refreshable: true,
        });
      });

      it("feuille soumise : périmée, mais plus modifiable en l'état", async () => {
        arrangeFrozen("submitted_home");
        mockPrisma.leagueMatchSheet.findMany.mockResolvedValue([validatedJ2]);
        const out = await getMatchSheet({ pairingId: "pair-1", userId: HOME });
        expect(out.snapshotFreshness?.refreshable).toBe(false);
        expect(out.snapshotFreshness?.home?.pairingId).toBe("pair-j2");
      });

      it("feuille validée : elle garde la version du match joué", async () => {
        arrangeFrozen("validated");
        const out = await getMatchSheet({ pairingId: "pair-1", userId: HOME });
        expect(out.snapshotFreshness).toBeNull();
      });
    });

    it("returns sheet + summary + viewerRole", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [{ kind: "touchdown", team: "away", actorPlayerId: "a1" }],
      });
      const out = await getMatchSheet({ pairingId: "pair-1", userId: AWAY });
      expect(out.viewerRole).toBe("away");
      expect(out.summary.scoreAway).toBe(1);
    });

    it("sert la journee, la saison et la date prevue de la rencontre", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValueOnce({
        id: "pair-1",
        homeParticipant: { team: { ownerId: HOME } },
        awayParticipant: { team: { ownerId: AWAY } },
        scheduledAt: new Date("2026-10-04T18:30:00Z"),
        round: {
          roundNumber: 5,
          name: null,
          bracketSlot: null,
          season: { name: "Saison 3", league: { id: "L1", creatorId: COMMISH } },
        },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      const out = await getMatchSheet({ pairingId: "pair-1", userId: AWAY });
      expect(out.fixture).toEqual({
        roundNumber: 5,
        roundName: null,
        bracketSlot: null,
        seasonName: "Saison 3",
        scheduledAt: "2026-10-04T18:30:00.000Z",
      });
    });

    it("expose les jets de Haine persistes d'une feuille validee", async () => {
      // Le recap doit survivre a un rechargement de page : il est relu du
      // snapshot du match, pas de la reponse ponctuelle de validation.
      const hateRolls = [
        {
          playerId: "h2",
          playerName: "Grognak",
          teamId: "team-home",
          keyword: "Orque",
          skillSlug: "hate-orque",
          roll: 2,
          granted: false,
        },
      ];
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
      });
      mockPrisma.match.findFirst.mockResolvedValue({
        offlineResultInput: { hateRolls },
      });

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(out.hateRolls).toEqual(hateRolls);
    });

    it("relit un snapshot serialise en chaine (miroir sqlite)", async () => {
      const hateRolls = [
        {
          playerId: "h2",
          playerName: "Grognak",
          teamId: "team-home",
          keyword: "Orque",
          skillSlug: "hate-orque",
          roll: 6,
          granted: true,
        },
      ];
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
      });
      mockPrisma.match.findFirst.mockResolvedValue({
        offlineResultInput: JSON.stringify({ hateRolls }),
      });

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(out.hateRolls).toEqual(hateRolls);
    });

    it("ne lit aucun jet tant que la feuille n'est pas validee", async () => {
      // Le D6 est lance A la validation : rien a montrer avant, et surtout
      // pas de requete inutile.
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      mockPrisma.match.findFirst.mockClear();

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(out.hateRolls).toEqual([]);
      expect(mockPrisma.match.findFirst).not.toHaveBeenCalled();
    });

    it("degrade sans casser la feuille si la lecture des jets echoue", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
      });
      mockPrisma.match.findFirst.mockRejectedValue(new Error("db down"));

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(out.hateRolls).toEqual([]);
    });

    it("marks commissioner role", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });
      expect(out.viewerRole).toBe("commissioner");
      // Commissaire non-participant : aucune equipe possedee.
      expect(out.viewerTeamId).toBeNull();
    });

    it("expose viewerTeamId pour un commissaire qui participe avec sa propre equipe", async () => {
      // Regression : un commissaire (createur) possede AUSSI l'equipe away.
      // viewerRole reste "commissioner" (boutons valider/invalider), mais
      // viewerTeamId doit pointer sur son equipe pour que l'UI affiche
      // l'editeur d'evolutions de SES joueurs (sinon masque -> le coach ne
      // peut pas ameliorer son equipe malgre les SPP gagnes).
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: COMMISH } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
      });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", players: [] },
        { id: "team-away", name: "Test gob", roster: "goblin", players: [] },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });
      expect(out.viewerRole).toBe("commissioner");
      expect(out.viewerTeamId).toBe("team-away");
    });

    it("feuille non figée : VEA rafraîchie + valeur des journaliers dans la CTV et le budget", async () => {
      // VEA fraîche 840k (2 absents exclus) + 2 journaliers lineman humain
      // (50k chacun) -> CTV « du match » servie = 940k, aussi utilisée pour
      // le budget de coups de pouce.
      vi.mocked(updateTeamValues).mockResolvedValue({
        teamValue: 1_000_000,
        currentValue: 840_000,
      });
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
        rosterSnapshotHome: null,
        rosterSnapshotAway: null,
      });
      const players = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `p${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "human_lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", currentValue: 1_000_000, treasury: 0, players: players(9) },
        { id: "team-away", name: "Gouged Eye", roster: "human", currentValue: 1_000_000, treasury: 0, players: players(11) },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(out.teams.home?.currentValue).toBe(940_000); // 840k + 2 × 50k
      expect(out.teams.away?.currentValue).toBe(840_000);
      expect(out.reference.budget.home.ctv).toBe(940_000);
      // Underdog : l'écart de CTV (100k) alimente le petty cash de l'équipe
      // la moins chère.
      expect(out.reference.budget.away.pettyCash).toBeGreaterThanOrEqual(
        100_000,
      );
    });

    it("en-tête figé : la valeur du snapshot fait foi (journaliers déjà comptés)", async () => {
      vi.mocked(updateTeamValues).mockResolvedValue({
        teamValue: 1_000_000,
        currentValue: 840_000,
      });
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "submitted_home",
        events: [],
        // En-tête figé à la soumission (journaliers déjà bake).
        rosterSnapshotHome: JSON.stringify({ currentValue: 940_000 }),
        rosterSnapshotAway: JSON.stringify({ currentValue: 840_000 }),
      });
      const players = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `p${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "human_lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", currentValue: 1_000_000, treasury: 0, players: players(9) },
        { id: "team-away", name: "Gouged Eye", roster: "human", currentValue: 1_000_000, treasury: 0, players: players(11) },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // Aucun rafraîchissement live ni ré-ajout de journaliers : la
      // valeur figée est servie telle quelle.
      expect(updateTeamValues).not.toHaveBeenCalled();
      expect(out.teams.home?.currentValue).toBe(940_000);
      expect(out.teams.away?.currentValue).toBe(840_000);
    });

    it("feuille figée : les journaliers servis sont ceux du COUP D'ENVOI", async () => {
      // Régression : après validation, la feuille reprenait la dérivation
      // depuis le roster LIVE — sur lequel elle venait d'appliquer un mort et
      // deux « rate le prochain match ». Elle annonçait donc des journaliers
      // qui n'ont jamais joué ce match (ils sont pour le suivant).
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      const frozen = (realCount: number, journeymenNumbers: number[] = []) =>
        JSON.stringify({
          currentValue: 940_000,
          players: [
            ...Array.from({ length: realCount }, (_, i) => ({
              name: `J${i + 1}`,
              position: "human_lineman",
              number: i + 1,
              spp: 0,
            })),
            ...journeymenNumbers.map((number, i) => ({
              name: `Journalier ${i + 1}`,
              position: "Journalier (Lineman)",
              number,
              spp: 0,
            })),
          ],
        });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
        // Domicile : 10 joueurs au coup d'envoi -> 1 journalier baké.
        rosterSnapshotHome: frozen(10, [11]),
        // Extérieur : 11 joueurs -> aucun journalier.
        rosterSnapshotAway: frozen(11),
      });
      // Roster LIVE d'aujourd'hui : la feuille a tué un joueur et posé deux
      // absences -> 8 disponibles côté domicile, 9 côté extérieur.
      const players = (
        count: number,
        out: Array<Partial<{ dead: boolean; missNextMatch: boolean }>> = [],
      ) =>
        Array.from({ length: count }, (_, i) => ({
          id: `p${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "human_lineman",
          dead: out[i]?.dead ?? false,
          missNextMatch: out[i]?.missNextMatch ?? false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          players: players(10, [
            { dead: true },
            { missNextMatch: true },
          ]),
        },
        {
          id: "team-away",
          name: "Gouged Eye",
          roster: "human",
          players: players(11, [{ missNextMatch: true }, { missNextMatch: true }]),
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(out.teams.home?.journeymen).toHaveLength(1);
      expect(out.teams.home?.journeymen?.[0]?.number).toBe(11);
      // Le bandeau « aligne N journaliers » disparaît quand il n'y en a pas.
      expect(out.teams.away?.journeymen).toEqual([]);
    });

    it("exclut les licencies des pickers mais garde les morts", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", players: [] },
        { id: "team-away", name: "Gouged Eye", roster: "orc", players: [] },
      ]);

      await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // La requete des joueurs filtre les licencies (firedAt) mais garde les
      // MORTS, qui portent eux aussi `firedAt` (la mort sort du roster) et
      // dont les evenements de CETTE feuille doivent rester libelles.
      const call = mockPrisma.team.findMany.mock.calls[0][0];
      expect(call.select.players.where).toEqual({
        OR: [{ firedAt: null }, { dead: true }],
      });
    });

    it("Innovateur Violent : les PSP d'une Élimination sur Action Spéciale vont au porteur", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [
          {
            kind: "special_elim",
            team: "home",
            actorPlayerId: "h-violent",
            targetPlayerId: "a-victim",
            injurySeverity: "mng",
          },
          {
            kind: "special_elim",
            team: "home",
            actorPlayerId: "h-normal",
            targetPlayerId: "a-victim2",
            injurySeverity: "mng",
          },
        ],
      });
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          players: [
            {
              id: "h-violent",
              number: 1,
              name: "Sawyer",
              position: "human_lineman",
              dead: false,
              missNextMatch: false,
              spp: 0,
              skills: "chainsaw,violent-innovator",
              advancements: "[]",
              ma: 6,
              st: 3,
              ag: 3,
              pa: 4,
              av: 9,
            },
            {
              id: "h-normal",
              number: 2,
              name: "Bob",
              position: "human_lineman",
              dead: false,
              missNextMatch: false,
              spp: 0,
              skills: "chainsaw",
              advancements: "[]",
              ma: 6,
              st: 3,
              ag: 3,
              pa: 4,
              av: 9,
            },
          ],
        },
        { id: "team-away", name: "Gouged Eye", roster: "orc", players: [] },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // 2 PSP (valeur élimination vanilla) pour le porteur, rien pour
      // l'autre acteur (Action Spéciale sans Innovateur Violent).
      expect(out.computedSpp["h-violent"]).toBe(2);
      expect(out.computedSpp["h-normal"] ?? 0).toBe(0);
      // Seule l'élimination qui rapporte des PSP est une sortie de l'équipe :
      // l'Action Spéciale sans Innovateur Violent blesse, mais ne compte pas.
      expect(out.summary.casualtiesHome).toBe(1);
      expect(out.summary.injuries).toHaveLength(2);
    });

    it("agression : aucun PSP ni sortie sans « Frénésie d'Agression », 2 PSP et une sortie avec", async () => {
      const foul = {
        kind: "aggression",
        team: "home",
        actorPlayerId: "h-fouler",
        targetPlayerId: "a-v1",
        injurySeverity: "mng",
      };
      const human = (id: string, name: string) => ({
        id,
        number: 1,
        name,
        position: "human_lineman",
        dead: false,
        missNextMatch: false,
        spp: 0,
        skills: "",
        advancements: "[]",
        ma: 6,
        st: 3,
        ag: 3,
        pa: 4,
        av: 9,
      });
      const load = async (prayersHome: unknown) => {
        mockPrisma.leaguePairing.findUnique.mockResolvedValue({
          id: "pair-1",
          round: { season: { league: { id: "L1", creatorId: COMMISH } } },
          homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
          awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
        });
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "draft",
          prayersHome,
          events: [foul],
        });
        mockPrisma.team.findMany.mockResolvedValue([
          {
            id: "team-home",
            name: "Reikland",
            roster: "human",
            players: [human("h-fouler", "Brutus")],
          },
          { id: "team-away", name: "Gouged Eye", roster: "orc", players: [] },
        ]);
        return getMatchSheet({ pairingId: "pair-1", userId: COMMISH });
      };

      const plain = await load(null);
      expect(plain.computedSpp["h-fouler"] ?? 0).toBe(0);
      expect(plain.summary.casualtiesHome).toBe(0);
      expect(plain.summary.playerStats[0]).toMatchObject({
        aggressions: 1,
        casualtiesInflicted: 0,
      });
      // La victime est blessée quand même.
      expect(plain.summary.injuries.map((i) => i.playerId)).toEqual(["a-v1"]);

      const blessed = await load([{ roll: 13, prayerId: "fouling-frenzy" }]);
      expect(blessed.computedSpp["h-fouler"]).toBe(2);
      expect(blessed.summary.casualtiesHome).toBe(1);
    });

    it("E30 — Bagarreurs Brutaux : l'Action Spéciale ne rapporte rien sans Innovateur Violent, 3 PSP avec", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      // Le roster orque porte « Bagarreurs Brutaux » (Élimination à 3 PSP).
      mockPrisma.roster.findMany.mockResolvedValue([
        { slug: "orc", specialRules: "bagarreurs_brutaux" },
        { slug: "human", specialRules: "" },
      ]);
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [
          // Action Spéciale par le porteur d'Innovateur Violent.
          {
            kind: "special_elim",
            team: "home",
            actorPlayerId: "h-violent",
            targetPlayerId: "a-v1",
            injurySeverity: "mng",
          },
          // Action Spéciale par un joueur SANS la compétence.
          {
            kind: "special_elim",
            team: "home",
            actorPlayerId: "h-normal",
            targetPlayerId: "a-v2",
            injurySeverity: "mng",
          },
          // Élimination sur Blocage du même joueur : là, le barème
          // « Bagarreurs Brutaux » s'applique bien.
          {
            kind: "casualty",
            team: "home",
            actorPlayerId: "h-normal",
            targetPlayerId: "a-v3",
            injurySeverity: "mng",
          },
        ],
      });
      const orc = (id: string, name: string, skills: string) => ({
        id,
        number: 1,
        name,
        position: "orc_trois_quart_orque",
        dead: false,
        missNextMatch: false,
        spp: 0,
        skills,
        advancements: "[]",
        ma: 5,
        st: 3,
        ag: 3,
        pa: 4,
        av: 10,
      });
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Gouged Eye",
          roster: "orc",
          players: [
            orc("h-violent", "Grishnak", "chainsaw,violent-innovator"),
            orc("h-normal", "Ugrok", "chainsaw"),
          ],
        },
        { id: "team-away", name: "Reikland", roster: "human", players: [] },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // Innovateur Violent + Bagarreurs Brutaux : 3 PSP pour l'Action Spéciale.
      expect(out.computedSpp["h-violent"]).toBe(3);
      // Sans Innovateur Violent : l'Action Spéciale ne rapporte RIEN, même
      // en Bagarreurs Brutaux — seule l'élimination sur Blocage compte (3).
      expect(out.computedSpp["h-normal"]).toBe(3);
      // Sorties de l'équipe = éliminations qui rapportent des PSP : celle
      // d'Innovateur Violent et celle sur Blocage, pas l'Action Spéciale nue.
      expect(out.summary.casualtiesHome).toBe(2);
      expect(out.summary.injuries).toHaveLength(3);
    });

    it("credite les PSP du JDM sans stat-line (palier propose AVANT validation)", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        // Le JDM n'a AUCUN evenement : pas de stat-line dans le summary.
        motmPlayerIds: JSON.stringify(["h-mvp", "a-mvp"]),
        events: [],
      });
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          players: [
            {
              id: "h-mvp",
              number: 7,
              name: "Trois-quart",
              position: "human_lineman",
              dead: false,
              missNextMatch: false,
              spp: 1,
              skills: "",
              advancements: "[]",
              ma: 6,
              st: 3,
              ag: 3,
              pa: 4,
              av: 9,
            },
          ],
        },
        {
          id: "team-away",
          name: "Sotek",
          roster: "lizardmen",
          players: [
            {
              id: "a-mvp",
              number: 3,
              name: "Saurus",
              position: "lizardmen_saurus_blocker",
              dead: false,
              missNextMatch: false,
              spp: 1,
              skills: "",
              advancements: "[]",
              ma: 6,
              st: 4,
              ag: 5,
              pa: null,
              av: 10,
            },
          ],
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // JDM = 4 PSP (bareme officiel BB2020/S3), des deux cotes.
      expect(out.computedSpp["h-mvp"]).toBe(4);
      expect(out.computedSpp["a-mvp"]).toBe(4);
    });

    it("credite les PSP de JDM a un JOURNALIER sans stat-line (son cote se lit dans son id)", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
        // Le journalier est Joueur du Match SANS aucun evenement : il n'a
        // pas de ligne TeamPlayer, donc aucun cote via `players`.
        motmPlayerIds: ["journeyman-home-1"],
        events: [],
        rosterSnapshotHome: JSON.stringify({ currentValue: 900_000 }),
        rosterSnapshotAway: JSON.stringify({ currentValue: 900_000 }),
      });
      const players = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `p${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "human_trois_quart",
          dead: false,
          missNextMatch: false,
          spp: 0,
          skills: "",
          advancements: "[]",
          ma: 6,
          st: 3,
          ag: 3,
          pa: 4,
          av: 9,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        // 10 joueurs -> 1 journalier (journeyman-home-1).
        { id: "team-home", name: "Reikland", roster: "human", players: players(10) },
        { id: "team-away", name: "Gouged Eye", roster: "human", players: players(11) },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // JDM = 4 PSP : le palier d'evolution du journalier est propose DES la
      // saisie, et son recrutement en fin de match part de ces PSP.
      expect(out.computedSpp["journeyman-home-1"]).toBe(4);
      expect(out.teams.home?.journeymen?.map((j) => j.id)).toEqual([
        "journeyman-home-1",
      ]);
    });

    it("fige l'en-tete (TV/VEA/cagnotte/fans) aux valeurs du snapshot du match", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
        // Snapshot fige a la 1re soumission : valeurs du DEBUT du match.
        rosterSnapshotHome: JSON.stringify({
          teamValue: 855_000,
          currentValue: 875_000,
          treasury: 35_000,
          dedicatedFans: 2,
          players: [],
        }),
        rosterSnapshotAway: JSON.stringify({
          teamValue: 1_000_000,
          currentValue: 1_000_000,
          treasury: 15_000,
          dedicatedFans: 1,
          players: [],
        }),
      });
      // Les valeurs LIVE ont bouge apres validation (gains, evolutions...).
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Big Bazard",
          roster: "orc",
          teamValue: 905_000,
          currentValue: 925_000,
          treasury: 90_000,
          dedicatedFans: 3,
          players: [],
        },
        {
          id: "team-away",
          name: "Sotek",
          roster: "lizardmen",
          teamValue: 1_050_000,
          currentValue: 1_050_000,
          treasury: 40_000,
          dedicatedFans: 2,
          players: [],
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // L'en-tete sert les valeurs FIGEES, pas les valeurs live.
      expect(out.teams.home).toMatchObject({
        teamValue: 855_000,
        currentValue: 875_000,
        treasury: 35_000,
        dedicatedFans: 2,
      });
      expect(out.teams.away).toMatchObject({
        teamValue: 1_000_000,
        currentValue: 1_000_000,
        treasury: 15_000,
        dedicatedFans: 1,
      });
    });

    it("VE, VEA, trésorerie et staff sont figés ENSEMBLE : aucun ne suit le live", async () => {
      // Garde-fou d'invariant : le staff était bien figé, la question
      // portait sur la TV et la trésorerie. Les quatre valeurs sont
      // servies par le MÊME snapshot — ce test échoue si l'une d'elles
      // repasse un jour en lecture live.
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
        rosterSnapshotHome: JSON.stringify({
          teamValue: 1_000_000,
          currentValue: 950_000,
          treasury: 60_000,
          dedicatedFans: 3,
          rerolls: 3,
          cheerleaders: 2,
          assistants: 1,
          apothecary: true,
          players: [],
        }),
        rosterSnapshotAway: null,
      });
      // État live d'APRÈS le match : tout a bougé (gains, achats de staff,
      // évolutions) — l'en-tête de la feuille ne doit rien en voir.
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          teamValue: 1_120_000,
          currentValue: 1_120_000,
          treasury: 210_000,
          dedicatedFans: 5,
          rerolls: 5,
          cheerleaders: 4,
          assistants: 3,
          apothecary: false,
          players: [],
        },
        {
          id: "team-away",
          name: "Gouged Eye",
          roster: "orc",
          teamValue: 1,
          currentValue: 1,
          treasury: 1,
          players: [],
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(out.teams.home).toMatchObject({
        teamValue: 1_000_000,
        currentValue: 950_000,
        treasury: 60_000,
        dedicatedFans: 3,
        staff: {
          rerolls: 3,
          cheerleaders: 2,
          assistants: 1,
          apothecary: true,
        },
      });
    });

    it("gel « en-tête seul » (legacy) : complété à la lecture en préservant les valeurs figées", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      const headerOnly = (values: Record<string, number>) =>
        JSON.stringify({ capturedAt: 1, headerOnly: true, ...values });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
        rosterSnapshotHome: headerOnly({
          teamValue: 855_000,
          currentValue: 800_000,
          treasury: 35_000,
          dedicatedFans: 2,
        }),
        rosterSnapshotAway: headerOnly({
          teamValue: 1_000_000,
          currentValue: 1_000_000,
          treasury: 15_000,
          dedicatedFans: 1,
        }),
      });
      const players = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `p${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "human_lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        // 9 joueurs -> 2 journaliers lineman humain (50k chacun).
        { id: "team-home", name: "Big Bazard", roster: "human", teamValue: 905_000, currentValue: 925_000, treasury: 90_000, dedicatedFans: 3, players: players(9) },
        { id: "team-away", name: "Sotek", roster: "human", teamValue: 1_050_000, currentValue: 1_050_000, treasury: 40_000, dedicatedFans: 2, players: players(11) },
      ]);
      // Le rattrapage repart d'une capture complète du roster live…
      vi.mocked(captureRosterSnapshot).mockImplementation(
        async (teamId: string) =>
          ({
            capturedAt: 2,
            roster: "human",
            players: [],
            teamValue: 905_000,
            currentValue: 925_000,
            treasury: 90_000,
            dedicatedFans: 3,
            teamId,
          }) as never,
      );
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // …mais les valeurs DÉJÀ figées priment sur les valeurs live.
      const written = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      const home = JSON.parse(written.rosterSnapshotHome as string);
      expect(home).toMatchObject({
        teamValue: 855_000,
        treasury: 35_000,
        dedicatedFans: 2,
      });
      expect(home.headerOnly).toBeUndefined();

      // Trésorerie/VE/fans servis = valeurs figées au DÉMARRAGE.
      expect(out.teams.home).toMatchObject({
        teamValue: 855_000,
        treasury: 35_000,
        dedicatedFans: 2,
      });
      expect(out.teams.away).toMatchObject({ treasury: 15_000 });
      // CTV du match = VEA figée + valeur des journaliers, désormais bakée
      // dans le snapshot complété (plus de re-calcul live).
      expect(out.teams.home?.currentValue).toBe(800_000 + 2 * 50_000);
      expect(out.teams.away?.currentValue).toBe(1_000_000);
    });

    it("snapshot legacy sans tresorerie : retombe sur la valeur live", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        events: [],
        rosterSnapshotHome: JSON.stringify({
          teamValue: 855_000,
          currentValue: 875_000,
          players: [],
        }),
        rosterSnapshotAway: null,
      });
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Big Bazard",
          roster: "orc",
          teamValue: 905_000,
          currentValue: 925_000,
          treasury: 90_000,
          players: [],
        },
        {
          id: "team-away",
          name: "Sotek",
          roster: "lizardmen",
          teamValue: 1_050_000,
          currentValue: 1_050_000,
          treasury: 40_000,
          players: [],
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });
      expect(out.teams.home).toMatchObject({
        teamValue: 855_000,
        currentValue: 875_000,
        treasury: 90_000, // pas dans le snapshot legacy -> live
      });
      // Pas de snapshot away -> valeurs live inchangees.
      expect(out.teams.away).toMatchObject({
        teamValue: 1_050_000,
        treasury: 40_000,
      });
    });

    it("expose la reference (tables meteo, catalogue, budget) + identite equipe", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      // 11 joueurs disponibles par equipe : aucun journalier derive (la
      // CTV du match = VEA telle quelle).
      const elevenPlayers = (prefix: string) =>
        Array.from({ length: 11 }, (_, i) => ({
          id: `${prefix}${i + 1}`,
          number: i + 1,
          name: `${prefix}${i + 1}`,
          position: "lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          currentValue: 1_000_000,
          treasury: 50_000,
          owner: { coachName: "Sepp" },
          players: elevenPlayers("h"),
        },
        {
          id: "team-away",
          name: "Gouged Eye",
          roster: "orc",
          currentValue: 1_150_000,
          treasury: 0,
          owner: { coachName: "Grag" },
          players: elevenPlayers("a"),
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // Identite equipe.
      expect(out.teams.home).toMatchObject({
        raceName: "Humains",
        coachName: "Sepp",
        currentValue: 1_000_000,
        treasury: 50_000,
      });
      // Tables meteo + catalogue presents.
      expect(out.reference.weatherTables.length).toBeGreaterThan(0);
      const classique = out.reference.weatherTables.find(
        (t) => t.id === "classique",
      );
      expect(classique?.results.length).toBe(11); // 2..12
      expect(
        out.reference.inducements.home.some((i) => i.slug === "bribe"),
      ).toBe(true);
      // star_player exclu du catalogue generique.
      expect(
        out.reference.inducements.home.some((i) => i.slug === "star_player"),
      ).toBe(false);
      // Acces apothicaire par equipe : human (apothicaire autorise) -> peut
      // prendre l'apothicaire itinerant, pas Igor.
      const homeSlugs = out.reference.inducements.home.map((i) => i.slug);
      expect(homeSlugs).toContain("wandering_apothecary");
      expect(homeSlugs).not.toContain("igor");
      // Couleurs de roster exposees (hex).
      expect(out.reference.colors.home.primary).toMatch(/^#[0-9a-f]{6}$/);
      // Budget : home a la CTV la plus basse -> petty cash = diff 150k ;
      // A55 : l'extra vient de la tresorerie, plafonne a min(50k, 50k
      // dispo) -> maxBudget = 150k + 50k = 200k.
      expect(out.reference.budget.home.pettyCash).toBe(150_000);
      expect(out.reference.budget.home.maxBudget).toBe(200_000);
      expect(out.reference.budget.away.pettyCash).toBe(0);
    });

    it("budget servi = budget EFFECTIF : la dépense adverse STOCKÉE gonfle la Petite Monnaie de l'outsider", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      // Le favori (away, VEA 1,15 M) a déjà acheté 80 000 po de coups de
      // pouce, stockés sur la feuille.
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
        inducementsAway: JSON.stringify([
          { slug: "bribe", name: "Pot-de-vin", cost: 80_000, qty: 1 },
        ]),
      });
      const eleven = (prefix: string) =>
        Array.from({ length: 11 }, (_, i) => ({
          id: `${prefix}${i + 1}`,
          number: i + 1,
          name: `${prefix}${i + 1}`,
          position: "lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          currentValue: 1_000_000,
          treasury: 120_000,
          players: eleven("h"),
        },
        {
          id: "team-away",
          name: "Gouged Eye",
          roster: "orc",
          currentValue: 1_150_000,
          treasury: 200_000,
          players: eleven("a"),
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: HOME });

      // Outsider : écart 150k + dépense adverse 80k + 50k de trésorerie.
      expect(out.reference.budget.home).toMatchObject({
        ctvGap: 150_000,
        opponentSpent: 80_000,
        pettyCash: 230_000,
        treasuryAllowance: 50_000,
        maxBudget: 280_000,
      });
      // Favori : sa trésorerie, rien d'autre.
      expect(out.reference.budget.away).toMatchObject({
        pettyCash: 0,
        opponentSpent: 0,
        maxBudget: 200_000,
      });
      expect(out.reference.budget.favorite).toBe("away");
      // Ordre d'achat : le favori n'a pas confirmé, l'outsider attend.
      expect(out.inducementOrder).toEqual({
        favorite: "away",
        favoriteDone: false,
        waitingFor: "away",
        provisionalSide: "home",
      });
    });

    it("sous règlement de tournoi, sert la liste fermée et les prix du pack", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: {
          season: {
            league: {
              id: "L1",
              creatorId: COMMISH,
              allowedInducements: null,
              tournamentRuleset: "naf_world_cup_2027",
            },
          },
        },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      const elevenPlayers = (prefix: string) =>
        Array.from({ length: 11 }, (_, i) => ({
          id: `${prefix}${i + 1}`,
          number: i + 1,
          name: `${prefix}${i + 1}`,
          position: "lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          currentValue: 1_000_000,
          treasury: 50_000,
          owner: { coachName: "Sepp" },
          players: elevenPlayers("h"),
        },
        {
          id: "team-away",
          name: "Gouged Eye",
          roster: "orc",
          currentValue: 1_150_000,
          treasury: 0,
          owner: { coachName: "Grag" },
          players: elevenPlayers("a"),
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      const homeSlugs = out.reference.inducements.home.map((i) => i.slug);
      // Liste FERMÉE du pack : l'apothicaire itinérant n'y figure pas, même
      // si le roster humain y aurait droit au catalogue officiel.
      expect(homeSlugs).not.toContain("wandering_apothecary");
      expect(homeSlugs).toContain("bribe");
      expect(homeSlugs).toContain("team_mascot");
      // Prix et quantité imposés par le règlement.
      const bribe = out.reference.inducements.home.find(
        (i) => i.slug === "bribe",
      );
      expect(bribe?.cost).toBe(100_000);
      const kegs = out.reference.inducements.home.find(
        (i) => i.slug === "bloodweiser_kegs",
      );
      expect(kegs?.cost).toBe(50_000);
      expect(kegs?.maxQuantity).toBe(2);
    });

    it("sous règlement, applique ses remises aux équipes que le catalogue désigne", async () => {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: {
          season: {
            league: {
              id: "L1",
              creatorId: COMMISH,
              allowedInducements: null,
              tournamentRuleset: "naf_world_cup_2027",
            },
          },
        },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      const elevenPlayers = (prefix: string) =>
        Array.from({ length: 11 }, (_, i) => ({
          id: `${prefix}${i + 1}`,
          number: i + 1,
          name: `${prefix}${i + 1}`,
          position: "lineman",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Gobbos",
          roster: "goblin",
          currentValue: 1_000_000,
          treasury: 0,
          owner: { coachName: "Snik" },
          players: elevenPlayers("h"),
        },
        {
          id: "team-away",
          name: "Petits Pieds",
          roster: "halfling",
          currentValue: 1_000_000,
          treasury: 0,
          owner: { coachName: "Bilbo" },
          players: elevenPlayers("a"),
        },
      ]);

      const out = await getMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      const find = (side: "home" | "away", slug: string) =>
        out.reference.inducements[side].find((i) => i.slug === slug);
      // Goblin = Chantage et Corruption : 50 000 po et 6 au plus.
      expect(find("home", "bribe")).toMatchObject({
        cost: 50_000,
        maxQuantity: 6,
      });
      // Halflings : Chef Cuistot à 100 000 po ; les Gobelins le paient 300 000.
      expect(find("away", "halfling_master_chef")?.cost).toBe(100_000);
      expect(find("home", "halfling_master_chef")?.cost).toBe(300_000);
      expect(find("away", "bribe")?.cost).toBe(100_000);
    });
  });

  // Lot H — liste des matchs a valider pour le commissaire.
  describe("listPendingValidationsForCommissioner", () => {
    it("maps both_submitted sheets to a flat pending list", async () => {
      const homeAt = new Date("2026-06-01T10:00:00Z");
      const awayAt = new Date("2026-06-01T11:00:00Z");
      mockPrisma.leagueMatchSheet.findMany.mockResolvedValue([
        {
          id: "ms1",
          pairingId: "pair-1",
          submittedByHomeAt: homeAt,
          submittedByAwayAt: awayAt,
          pairing: {
            round: {
              roundNumber: 3,
              season: {
                id: "s1",
                name: "Saison 1",
                league: { id: "L1", name: "Ma Ligue" },
              },
            },
            homeParticipant: { team: { name: "Reikland" } },
            awayParticipant: { team: { name: "Gouged Eye" } },
          },
        },
      ]);
      const out = await listPendingValidationsForCommissioner(COMMISH);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatchObject({
        pairingId: "pair-1",
        matchSheetId: "ms1",
        leagueId: "L1",
        leagueName: "Ma Ligue",
        seasonId: "s1",
        roundNumber: 3,
        homeTeamName: "Reikland",
        awayTeamName: "Gouged Eye",
      });
      // bothSubmittedAt = max(home, away)
      expect(out[0].bothSubmittedAt?.toISOString()).toBe(awayAt.toISOString());
      // Filtre Prisma : creatorId du commissaire + status both_submitted.
      const where = mockPrisma.leagueMatchSheet.findMany.mock.calls[0][0].where;
      expect(where.status).toBe("both_submitted");
      expect(where.pairing.round.season.league.creatorId).toBe(COMMISH);
    });

    it("returns empty list when nothing pending", async () => {
      mockPrisma.leagueMatchSheet.findMany.mockResolvedValue([]);
      const out = await listPendingValidationsForCommissioner(COMMISH);
      expect(out).toEqual([]);
    });
  });

  // A63 — pre-match auto-calcule les winnings : moyenne des deux
  // popularites × 10k + 10k par TD (events) + 10k si l'equipe n'a pas
  // temporise (aucun event stalling).
  describe("updatePreMatch (auto winnings)", () => {
    it("computes winningsHome/Away = (popH+popA)*10k/2 + 10k/TD + bonus sans temporisation", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([
        { kind: "touchdown", team: "home", actorPlayerId: "h1" },
        { kind: "touchdown", team: "home", actorPlayerId: "h1" },
        { kind: "touchdown", team: "away", actorPlayerId: "a1" },
      ]);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { popularityHome: 3, popularityAway: 2 },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      // Exemple du log QA : (3+2)*10000/2 + TD*10000 -> 45k / 35k, +10k de
      // bonus chacun (aucun event stalling sur la feuille).
      expect(data.winningsHome).toBe(55_000);
      expect(data.winningsAway).toBe(45_000);
    });

    it("l'equipe qui a temporise perd son bonus de 10k", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchEvent.findMany.mockResolvedValue([
        { kind: "touchdown", team: "home", actorPlayerId: "h1" },
        { kind: "touchdown", team: "home", actorPlayerId: "h1" },
        { kind: "touchdown", team: "away", actorPlayerId: "a1" },
        { kind: "stalling", team: "home", actorPlayerId: "h2" },
      ]);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { popularityHome: 3, popularityAway: 2 },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      // Domicile a temporise : 45k sans bonus ; exterieur garde ses 35k+10k.
      expect(data.winningsHome).toBe(45_000);
      expect(data.winningsAway).toBe(45_000);
    });
  });

  describe("updatePreMatch (toss)", () => {
    beforeEach(() => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          ...a.data,
        }),
      );
    });

    it("persiste le vainqueur du toss et son choix", async () => {
      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { tossWinner: "away", tossChoice: "kick" },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.tossWinner).toBe("away");
      expect(data.tossChoice).toBe("kick");
    });

    it("ne touche pas au toss quand le payload ne le mentionne pas (PATCH partiel)", async () => {
      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { weather: "perfect" },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect("tossWinner" in data).toBe(false);
      expect("tossChoice" in data).toBe(false);
    });

    it("accepte l'effacement explicite (null)", async () => {
      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { tossWinner: null, tossChoice: null },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.tossWinner).toBeNull();
      expect(data.tossChoice).toBeNull();
    });
  });

  // Coups de pouce : budget = petty cash (diff de CTV) + tresorerie.
  describe("updatePreMatch (budget coups de pouce)", () => {
    function mockTeamsForBudget() {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      // home CTV 1.0M / cagnotte 50k ; away CTV 1.15M -> petty cash home
      // diff 150k + bonus underdog FR14 50k = 200k. Budget home = 200k + 50k.
      mockPrisma.team.findMany.mockResolvedValue([
        {
          id: "team-home",
          name: "Reikland",
          roster: "human",
          currentValue: 1_000_000,
          treasury: 50_000,
          players: [],
        },
        {
          id: "team-away",
          name: "Gouged Eye",
          roster: "orc",
          currentValue: 1_150_000,
          treasury: 0,
          players: [],
        },
      ]);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
    }

    it("rejects an over-budget inducement selection", async () => {
      mockTeamsForBudget();
      await expect(
        updatePreMatch({
          pairingId: "pair-1",
          userId: HOME,
          payload: {
            // Budget home = 250k (200k cagnotte + 50k tréso) -> 300k dépasse.
            inducementsHome: [{ slug: "wizard", cost: 300_000, qty: 1 }],
          },
        }),
      ).rejects.toMatchObject({ code: "inducement_over_budget" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("accepts an inducement selection within budget", async () => {
      mockTeamsForBudget();
      await expect(
        updatePreMatch({
          pairingId: "pair-1",
          userId: HOME,
          payload: {
            inducementsHome: [{ slug: "wizard", cost: 150_000, qty: 1 }],
          },
        }),
      ).resolves.toBeDefined();
      expect(mockPrisma.leagueMatchSheet.update).toHaveBeenCalled();
    });

    it("FR17 — rejette un coup de pouce hors allowlist ligue", async () => {
      mockTeamsForBudget();
      // La ligue n'autorise que "bribe" : wizard doit être refusé.
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: {
          season: {
            league: {
              id: "L1",
              creatorId: COMMISH,
              allowedInducements: JSON.stringify(["bribe"]),
            },
          },
        },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      await expect(
        updatePreMatch({
          pairingId: "pair-1",
          userId: HOME,
          payload: {
            inducementsHome: [{ slug: "wizard", cost: 150_000, qty: 1 }],
          },
        }),
      ).rejects.toMatchObject({ code: "inducement_not_allowed" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("FR17 — autorise les Star Players même hors allowlist", async () => {
      mockTeamsForBudget();
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: {
          season: {
            league: {
              id: "L1",
              creatorId: COMMISH,
              allowedInducements: JSON.stringify(["bribe"]),
            },
          },
        },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      await expect(
        updatePreMatch({
          pairingId: "pair-1",
          userId: HOME,
          payload: {
            inducementsHome: [
              { slug: "star_player", starPlayerSlug: "griff", cost: 150_000, qty: 1 },
            ],
          },
        }),
      ).resolves.toBeDefined();
    });

    it("un coach n'écrase pas les coups de pouce adverses (liste ignorée, stockée conservée)", async () => {
      mockTeamsForBudget();
      const storedAway = [{ slug: "bribe", name: "Pot-de-vin", cost: 100_000, qty: 1 }];
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        inducementsAway: storedAway,
      });
      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: {
          inducementsHome: [{ slug: "wizard", cost: 150_000, qty: 1 }],
          // Liste périmée (page ouverte avant l'achat adverse) : vide.
          inducementsAway: [],
        },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.inducementsHome).toEqual([
        { slug: "wizard", cost: 150_000, qty: 1 },
      ]);
      expect("inducementsAway" in data).toBe(false);
    });

    it("le budget de l'outsider au PATCH compte la dépense adverse STOCKÉE, pas celle renvoyée par le coach", async () => {
      mockTeamsForBudget();
      // Away (favori) a acheté 100k : home = 150k + 100k + 50k = 300k.
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        inducementsAway: [{ slug: "bribe", cost: 100_000, qty: 1 }],
      });
      await expect(
        updatePreMatch({
          pairingId: "pair-1",
          userId: HOME,
          payload: {
            inducementsHome: [{ slug: "wizard", cost: 300_000, qty: 1 }],
            inducementsAway: [],
          },
        }),
      ).resolves.toBeDefined();
    });

    it("le commissaire écrit les deux côtés", async () => {
      mockTeamsForBudget();
      await updatePreMatch({
        pairingId: "pair-1",
        userId: COMMISH,
        payload: {
          inducementsHome: [],
          inducementsAway: [{ slug: "bribe", cost: 0, qty: 1 }],
        },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.inducementsHome).toEqual([]);
      expect(data.inducementsAway).toEqual([{ slug: "bribe", cost: 0, qty: 1 }]);
    });

    it("VEA égales : aucune trésorerie mobilisable (étape 4)", async () => {
      mockTeamsForBudget();
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Reikland", roster: "human", currentValue: 1_000_000, treasury: 200_000, players: [] },
        { id: "team-away", name: "Gouged Eye", roster: "orc", currentValue: 1_000_000, treasury: 200_000, players: [] },
      ]);
      await expect(
        updatePreMatch({
          pairingId: "pair-1",
          userId: HOME,
          payload: { inducementsHome: [{ slug: "bribe", cost: 100_000, qty: 1 }] },
        }),
      ).rejects.toMatchObject({ code: "inducement_over_budget" });
    });
  });

  describe("ordre d'achat des coups de pouce (« J'ai fini mes achats »)", () => {
    beforeEach(() => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
    });

    it("un coach confirme pour son côté, sans le préciser", async () => {
      await setInducementsDone({ pairingId: "pair-1", userId: AWAY, done: true });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.inducementsDoneAwayAt).toBeInstanceOf(Date);
      expect("inducementsDoneHomeAt" in data).toBe(false);
    });

    it("done: false retire la confirmation", async () => {
      await setInducementsDone({ pairingId: "pair-1", userId: HOME, done: false });
      expect(
        mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data,
      ).toEqual({ inducementsDoneHomeAt: null });
    });

    it("un coach ne confirme pas pour l'adversaire (403)", async () => {
      await expect(
        setInducementsDone({ pairingId: "pair-1", userId: HOME, side: "away", done: true }),
      ).rejects.toMatchObject({ code: "forbidden" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("le commissaire désigne le côté (sinon 400 side_required)", async () => {
      await expect(
        setInducementsDone({ pairingId: "pair-1", userId: COMMISH, done: true }),
      ).rejects.toMatchObject({ code: "side_required" });
      await setInducementsDone({
        pairingId: "pair-1",
        userId: COMMISH,
        side: "home",
        done: true,
      });
      expect(
        mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data.inducementsDoneHomeAt,
      ).toBeInstanceOf(Date);
    });

    it("refusé sur une feuille validée", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      await expect(
        setInducementsDone({ pairingId: "pair-1", userId: AWAY, done: true }),
      ).rejects.toMatchObject({ code: "already_validated" });
    });

    it("modifier SA liste efface sa confirmation ; renvoyer la même liste non", async () => {
      const list = [{ slug: "bribe", cost: 0, qty: 1 }];
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        inducementsAway: list,
        inducementsDoneAwayAt: new Date(),
      });
      mockPrisma.team.findMany.mockResolvedValue([]);
      await updatePreMatch({
        pairingId: "pair-1",
        userId: AWAY,
        payload: { inducementsAway: list },
      });
      expect(
        "inducementsDoneAwayAt" in
          mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data,
      ).toBe(false);
      await updatePreMatch({
        pairingId: "pair-1",
        userId: AWAY,
        payload: { inducementsAway: [] },
      });
      expect(
        mockPrisma.leagueMatchSheet.update.mock.calls[1][0].data
          .inducementsDoneAwayAt,
      ).toBeNull();
    });
  });

  describe("un coach possède les DEUX équipes", () => {
    const BOTH = "both-owner";
    function mockDoubleOwner() {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: BOTH } },
        awayParticipant: { teamId: "team-away", team: { ownerId: BOTH } },
      });
    }
    /** Code d'erreur d'une action, "ok" si elle aboutit. */
    async function codeOf(p: Promise<unknown>): Promise<string> {
      try {
        await p;
        return "ok";
      } catch (e: unknown) {
        return (e as { code?: string }).code ?? "error";
      }
    }
    const awayActions: ReadonlyArray<
      [string, (userId: string) => Promise<unknown>, string]
    > = [
      [
        "relever un mort côté extérieur",
        (userId) =>
          updateRaisedDead({
            pairingId: "pair-1",
            userId,
            side: "away",
            victimId: "h1",
          }),
        "raise_dead_wrong_side",
      ],
      [
        "évolutions côté extérieur",
        (userId) =>
          updatePostMatch({
            pairingId: "pair-1",
            userId,
            payload: { advancementsAway: [] },
          }),
        "advancement_wrong_side",
      ],
      [
        "tirage d'un journalier extérieur",
        (userId) =>
          rollJourneymanRandomPrimary({
            pairingId: "pair-1",
            userId,
            journeymanId: "journeyman-away-1",
            category: "G",
          }),
        "advancement_wrong_side",
      ],
    ];

    it.each(awayActions)(
      "%s : refusé au coach de domicile, accepté au double propriétaire",
      async (_label, act, wrongSide) => {
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "draft",
        });
        expect(await codeOf(act(HOME))).toBe(wrongSide);
        mockDoubleOwner();
        expect(await codeOf(act(BOTH))).not.toBe(wrongSide);
      },
    );

    it("soumission sans côté : 400 side_required", async () => {
      mockDoubleOwner();
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      await expect(
        submitByCoach({ pairingId: "pair-1", userId: BOTH }),
      ).rejects.toMatchObject({ code: "side_required" });
      await expect(
        unsubmitByCoach({ pairingId: "pair-1", userId: BOTH }),
      ).rejects.toMatchObject({ code: "side_required" });
    });

    it("un coach simple ne soumet pas le côté adverse (403)", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      await expect(
        submitByCoach({ pairingId: "pair-1", userId: HOME, side: "away" }),
      ).rejects.toMatchObject({ code: "forbidden" });
    });

    it("soumission domicile puis extérieur ⇒ both_submitted + commissaire notifié", async () => {
      mockDoubleOwner();
      let stored: Record<string, unknown> = {
        id: "ms1",
        status: "draft",
        submittedByHomeAt: null,
        submittedByAwayAt: null,
      };
      mockPrisma.leagueMatchSheet.findUnique.mockImplementation(async () => stored);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => {
          stored = { ...stored, ...a.data };
          return stored;
        },
      );
      const first = await submitByCoach({
        pairingId: "pair-1",
        userId: BOTH,
        side: "home",
      });
      expect((first as { status: string }).status).toBe("submitted_home");
      const second = await submitByCoach({
        pairingId: "pair-1",
        userId: BOTH,
        side: "away",
      });
      expect((second as { status: string }).status).toBe("both_submitted");
      expect(stored.submittedByAwayAt).toBeInstanceOf(Date);
      await Promise.resolve();
      await Promise.resolve();
      expect(mockPush).toHaveBeenCalledWith(
        expect.objectContaining({ commissionerUserId: COMMISH, pairingId: "pair-1" }),
      );

      // Retrait côté extérieur : retour à submitted_home.
      const back = await unsubmitByCoach({
        pairingId: "pair-1",
        userId: BOTH,
        side: "away",
      });
      expect((back as { status: string }).status).toBe("submitted_home");
    });

    it("getMatchSheet expose viewerSides et suit ?side= pour viewerRole / viewerTeamId", async () => {
      mockDoubleOwner();
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
      });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "A", roster: "human", currentValue: 1, treasury: 0, players: [] },
        { id: "team-away", name: "B", roster: "orc", currentValue: 1, treasury: 0, players: [] },
      ]);
      const def = await getMatchSheet({ pairingId: "pair-1", userId: BOTH });
      expect(def.viewerSides).toEqual(["home", "away"]);
      // Avertissement servi à tous, commissaire compris.
      expect(def.sameOwner).toBe(true);
      expect(
        (await getMatchSheet({ pairingId: "pair-1", userId: COMMISH })).sameOwner,
      ).toBe(true);
      expect(def.viewerRole).toBe("home");
      const away = await getMatchSheet({
        pairingId: "pair-1",
        userId: BOTH,
        side: "away",
      });
      expect(away.viewerRole).toBe("away");
      expect(away.viewerTeamId).toBe("team-away");
      // Un coach simple ne peut pas se faire passer pour l'autre côté.
      mockPairing();
      const single = await getMatchSheet({
        pairingId: "pair-1",
        userId: HOME,
        side: "away",
      });
      expect(single.viewerSides).toEqual(["home"]);
      expect(single.viewerRole).toBe("home");
      expect(single.sameOwner).toBe(false);
    });
  });

  // Polish — apres-match.
  // Le gel bake les journaliers ET leur valeur dans la VEA figée : changer
  // le poste d'un journalier doit re-geler le côté (VEA, roster du match).
  describe("updatePreMatch — poste des journaliers (re-gel du snapshot)", () => {
    const realPlayers = Array.from({ length: 9 }, (_, i) => ({
      name: `J${i + 1}`,
      position: "orc_blitzer",
      number: i + 1,
      spp: 0,
    }));
    const bakedOrc = (number: number) => ({
      name: `Journalier ${number - 11}`,
      position: "Journalier (Trois-quart Orque)",
      number,
      ma: 5,
      st: 3,
      ag: 3,
      pa: 4,
      av: 10,
      skills: "loner-4",
      spp: 0,
      advancements: "[]",
    });
    const bakedGoblin = (number: number) => ({
      ...bakedOrc(number),
      position: "Journalier (Trois-quart Gobelin)",
      ma: 6,
      st: 2,
      av: 8,
      skills: "stunty,right-stuff,dodge,loner-4",
    });
    /** 9 joueurs + 2 Trois-quarts Orques : VEA figée 840k + 2 × 50k. */
    const frozenHome = (extra: Record<string, unknown> = {}) =>
      JSON.stringify({
        capturedAt: 1,
        roster: "orc",
        currentValue: 940_000,
        treasury: 30_000,
        players: [...realPlayers, bakedOrc(12), bakedOrc(13)],
        ...extra,
      });

    function mockOrcSheet(sheet: Record<string, unknown>) {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      const players = (prefix: string, count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `${prefix}${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "orc_blitzer",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "H", roster: "orc", currentValue: 1, treasury: 0, players: players("h", 9) },
        { id: "team-away", name: "A", roster: "orc", currentValue: 1, treasury: 0, players: players("a", 11) },
      ]);
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
        events: [],
        ...sheet,
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
    }

    it("un Trois-quart Gobelin (0-4) choisi n'est plus suivi (p.94) : le gel reste à 2 Trois-quarts Orques", async () => {
      mockOrcSheet({
        rosterSnapshotHome: frozenHome(),
        rosterSnapshotAway: JSON.stringify({ currentValue: 900_000, players: [] }),
      });

      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { journeymenChoicesHome: ["orc_trois_quart_gobelin", null] },
      });

      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      const snap = JSON.parse(data.rosterSnapshotHome as string);
      // Rien ne bouge : le Gobelin n'est pas un poste de journalier.
      expect(snap.currentValue).toBe(940_000);
      expect(snap.journeymenValue).toBe(100_000);
      expect(snap.players).toHaveLength(11);
      expect(snap.players[9]).toMatchObject({
        number: 12,
        name: "Journalier 1",
        position: "Journalier (Trois-quart Orque)",
        ma: 5,
        st: 3,
        av: 10,
      });
      // L'autre côté n'est pas touché.
      expect(data.rosterSnapshotAway).toBeUndefined();
    });

    it("revenir au poste initial rend la VEA figée d'origine", async () => {
      mockOrcSheet({
        rosterSnapshotHome: frozenHome({
          currentValue: 930_000,
          journeymenValue: 90_000,
          players: [...realPlayers, bakedGoblin(12), bakedOrc(13)],
        }),
        journeymenHome: { positions: ["orc_trois_quart_gobelin", null] },
      });

      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { journeymenChoicesHome: ["orc_trois_quart_orque", null] },
      });

      const snap = JSON.parse(
        mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data
          .rosterSnapshotHome as string,
      );
      expect(snap.currentValue).toBe(940_000);
      expect(snap.journeymenValue).toBe(100_000);
      expect(snap.players[9]).toMatchObject({
        number: 12,
        position: "Journalier (Trois-quart Orque)",
        ma: 5,
      });
    });

    it("feuille antérieure au re-gel (poste changé sans re-gel) : la VEA repart des journaliers BAKÉS", async () => {
      // Gel de 2 Trois-quarts Gobelins (840k + 2 × 40k), choix STOCKÉ
      // divergent (aucun) : c'est la valeur bakée qui sort de la VEA, pas
      // celle re-dérivée du choix stocké (2 Orques, 100k).
      mockOrcSheet({
        rosterSnapshotHome: frozenHome({
          currentValue: 920_000,
          players: [...realPlayers, bakedGoblin(12), bakedGoblin(13)],
        }),
      });

      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { journeymenChoicesHome: [null, "orc_trois_quart_orque"] },
      });

      const snap = JSON.parse(
        mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data
          .rosterSnapshotHome as string,
      );
      // 920k − 80k (bakés) + 100k (2 Orques) — et non 920k.
      expect(snap.currentValue).toBe(940_000);
      expect(snap.journeymenValue).toBe(100_000);
    });

    it("gel « en-tête seul » : le choix est stocké, rien n'est re-baké (journaliers dérivés en live)", async () => {
      mockOrcSheet({
        rosterSnapshotHome: JSON.stringify({ headerOnly: true, currentValue: 940_000 }),
      });

      await updatePreMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: { journeymenChoicesHome: ["orc_trois_quart_gobelin"] },
      });

      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.journeymenHome).toEqual({
        positions: ["orc_trois_quart_gobelin"],
      });
      expect(data.rosterSnapshotHome).toBeUndefined();
      expect(mockPrisma.team.findMany).not.toHaveBeenCalled();
    });

    it("la lecture sert ensuite la VEA re-figée, le budget et le journalier au nouveau poste", async () => {
      mockOrcSheet({
        rosterSnapshotHome: frozenHome({
          currentValue: 930_000,
          journeymenValue: 90_000,
          players: [...realPlayers, bakedGoblin(12), bakedOrc(13)],
        }),
        rosterSnapshotAway: JSON.stringify({ currentValue: 900_000, players: [] }),
        journeymenHome: { positions: ["orc_trois_quart_gobelin", null] },
      });

      const out = await getMatchSheet({ pairingId: "pair-1", userId: HOME });

      expect(out.teams.home?.currentValue).toBe(930_000);
      expect(out.reference.budget.home.ctv).toBe(930_000);
      expect(out.teams.home?.journeymen?.map((j) => [j.number, j.position])).toEqual([
        [12, "orc_trois_quart_gobelin"],
        [13, "orc_trois_quart_orque"],
      ]);
      expect(out.teams.home?.journeymenChoices).toEqual([
        "orc_trois_quart_gobelin",
        "orc_trois_quart_orque",
      ]);
      // Le Gobelin baké (antérieur à la règle p.94) reste affichable dans le
      // picker, après le seul poste éligible.
      expect(out.teams.home?.journeymenOptions?.map((o) => o.slug)).toEqual([
        "orc_trois_quart_orque",
        "orc_trois_quart_gobelin",
      ]);
    });
  });

  describe("updatePostMatch", () => {
    it.each([{ rankingBonusHome: 0 }, { rankingBonusAway: null }])(
      "rejects a coach writing ranking bonuses (%j)",
      async (payload) => {
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({ id: "ms1", status: "draft" });
        await expect(
          updatePostMatch({ pairingId: "pair-1", userId: HOME, payload }),
        ).rejects.toMatchObject({ code: "forbidden" });
        expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
      },
    );

    it("lets the commissioner set or clear ranking bonuses", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({ id: "ms1", status: "draft" });
      const payload = { rankingBonusHome: 2, rankingBonusAway: null };
      await updatePostMatch({ pairingId: "pair-1", userId: COMMISH, payload });
      expect(mockPrisma.leagueMatchSheet.update).toHaveBeenCalledWith({
        where: { id: "ms1" }, data: expect.objectContaining(payload),
      });
    });

    it("rejects a non-participant", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "draft",
      });
      await expect(
        updatePostMatch({
          pairingId: "pair-1",
          userId: "stranger",
          payload: { winningsHomeManual: 50000 },
        }),
      ).rejects.toMatchObject({ code: "forbidden" });
    });

    it("rejects editing a validated sheet", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      await expect(
        updatePostMatch({
          pairingId: "pair-1",
          userId: COMMISH,
          payload: { winningsHomeManual: 50000 },
        }),
      ).rejects.toMatchObject({ code: "already_validated" });
    });

    it("updates winnings override, fans, MVP", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await updatePostMatch({
        pairingId: "pair-1",
        userId: HOME,
        payload: {
          winningsHomeManual: 60000,
          dedicatedFansDeltaHome: 1,
          motmPlayerIds: ["h1", "h2"],
        },
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data).toMatchObject({
        winningsHomeManual: 60000,
        dedicatedFansDeltaHome: 1,
        motmPlayerIds: ["h1", "h2"],
      });
      expect(out).toBeDefined();
    });

    // Nouveau workflow évolutions : staging par coach sur la feuille.
    describe("évolutions stagées (staging)", () => {
      function mockPairingWithTeams() {
        mockPrisma.leaguePairing.findUnique.mockResolvedValue({
          id: "pair-1",
          round: { season: { league: { id: "L1", creatorId: COMMISH } } },
          homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
          awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
        });
        mockPrisma.team.findMany.mockResolvedValue([
          {
            id: "team-home",
            name: "Home",
            roster: "human",
            players: [{ id: "h1", position: "human_blitzer" }],
          },
          {
            id: "team-away",
            name: "Away",
            roster: "orc",
            players: [{ id: "a1", position: "orc_blitzer" }],
          },
        ]);
      }

      it("un coach ne peut pas stager les évolutions de l'équipe adverse", async () => {
        mockPairingWithTeams();
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "draft",
        });
        await expect(
          updatePostMatch({
            pairingId: "pair-1",
            userId: HOME,
            payload: {
              advancementsAway: [
                { playerId: "a1", type: "primary", skillSlug: "block" },
              ],
            },
          }),
        ).rejects.toMatchObject({ code: "advancement_wrong_side" });
      });

      it("rejette un joueur hors de l'équipe du côté visé", async () => {
        mockPairingWithTeams();
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "draft",
        });
        await expect(
          updatePostMatch({
            pairingId: "pair-1",
            userId: HOME,
            payload: {
              advancementsHome: [
                { playerId: "a1", type: "primary", skillSlug: "block" },
              ],
            },
          }),
        ).rejects.toMatchObject({ code: "advancement_invalid_player" });
      });

      // Un journalier n'a pas de ligne TeamPlayer : l'appartenance passait
      // par `team.players` seulement, et l'API refusait « Joueur
      // journeyman-away-1 hors de l'équipe extérieur ».
      function mockPairingWithJourneymen() {
        mockPrisma.leaguePairing.findUnique.mockResolvedValue({
          id: "pair-1",
          round: { season: { league: { id: "L1", creatorId: COMMISH } } },
          homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
          awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
        });
        const players = (prefix: string, count: number) =>
          Array.from({ length: count }, (_, i) => ({
            id: `${prefix}${i + 1}`,
            number: i + 1,
            name: `J${i + 1}`,
            position: "orc_blitzer",
            dead: false,
            missNextMatch: false,
          }));
        mockPrisma.team.findMany.mockResolvedValue([
          // 11 joueurs : aucun journalier côté domicile.
          { id: "team-home", name: "Home", roster: "orc", players: players("h", 11) },
          // 10 joueurs : UN journalier (journeyman-away-1) côté extérieur.
          { id: "team-away", name: "Away", roster: "orc", players: players("a", 10) },
        ]);
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "draft",
        });
        mockPrisma.leagueMatchSheet.update.mockImplementation(
          async (a: { data: Record<string, unknown> }) => ({
            id: "ms1",
            ...a.data,
          }),
        );
      }

      it("accepte l'évolution d'un JOURNALIER aligné par le côté visé", async () => {
        mockPairingWithJourneymen();
        await updatePostMatch({
          pairingId: "pair-1",
          userId: AWAY,
          payload: {
            advancementsAway: [
              {
                playerId: "journeyman-away-1",
                type: "primary",
                skillSlug: "block",
              },
            ],
          },
        });
        const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
        expect(data.advancementsAway).toEqual([
          { playerId: "journeyman-away-1", type: "primary", skillSlug: "block" },
        ]);
      });

      it("refuse un journalier de l'autre côté ou hors contingent", async () => {
        mockPairingWithJourneymen();
        // `journeyman-home-1` n'existe pas (le domicile joue à 11) et, de
        // toute façon, ne serait pas un joueur de l'extérieur.
        await expect(
          updatePostMatch({
            pairingId: "pair-1",
            userId: AWAY,
            payload: {
              advancementsAway: [
                { playerId: "journeyman-home-1", type: "primary", skillSlug: "block" },
              ],
            },
          }),
        ).rejects.toMatchObject({ code: "advancement_invalid_player" });
        // Un seul journalier aligné : le rang 2 n'existe pas.
        await expect(
          updatePostMatch({
            pairingId: "pair-1",
            userId: AWAY,
            payload: {
              advancementsAway: [
                { playerId: "journeyman-away-2", type: "primary", skillSlug: "block" },
              ],
            },
          }),
        ).rejects.toMatchObject({ code: "advancement_invalid_player" });
      });

      it("stocke les évolutions stagées du coach pour son côté", async () => {
        mockPairingWithTeams();
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "draft",
        });
        mockPrisma.leagueMatchSheet.update.mockImplementation(
          async (a: { data: Record<string, unknown> }) => ({
            id: "ms1",
            ...a.data,
          }),
        );
        await updatePostMatch({
          pairingId: "pair-1",
          userId: HOME,
          payload: {
            advancementsHome: [
              { playerId: "h1", type: "primary", skillSlug: "block" },
            ],
          },
        });
        const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
        expect(data.advancementsHome).toEqual([
          { playerId: "h1", type: "primary", skillSlug: "block" },
        ]);
      });

      it("le commissaire peut corriger les deux côtés", async () => {
        mockPairingWithTeams();
        mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
          id: "ms1",
          status: "both_submitted",
        });
        mockPrisma.leagueMatchSheet.update.mockImplementation(
          async (a: { data: Record<string, unknown> }) => ({
            id: "ms1",
            ...a.data,
          }),
        );
        await expect(
          updatePostMatch({
            pairingId: "pair-1",
            userId: COMMISH,
            payload: {
              advancementsHome: [
                { playerId: "h1", type: "primary", skillSlug: "block" },
              ],
              advancementsAway: [
                { playerId: "a1", type: "secondary", skillSlug: "dodge" },
              ],
            },
          }),
        ).resolves.toBeDefined();
      });
    });
  });

  // Tirage « Hasard » d'un journalier : servi par la feuille (pas de ligne
  // TeamPlayer pour l'endpoint d'équipe), autoritaire et déterministe.
  describe("rollJourneymanRandomPrimary", () => {
    function mockOrcPairing(
      sheet: Record<string, unknown> = { id: "ms1", status: "draft" },
    ) {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        round: { season: { league: { id: "L1", creatorId: COMMISH } } },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
      const players = (prefix: string, count: number) =>
        Array.from({ length: count }, (_, i) => ({
          id: `${prefix}${i + 1}`,
          number: i + 1,
          name: `J${i + 1}`,
          position: "orc_blitzer",
          dead: false,
          missNextMatch: false,
        }));
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "Home", roster: "orc", players: players("h", 11) },
        // 10 joueurs : UN journalier, Trois-quart Orque par défaut (G,S).
        { id: "team-away", name: "Away", roster: "orc", players: players("a", 10) },
      ]);
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue(sheet);
    }

    it("tire 2 candidats de la catégorie, sans doublon avec les compétences du poste", async () => {
      mockOrcPairing();
      const out = await rollJourneymanRandomPrimary({
        pairingId: "pair-1",
        userId: AWAY,
        journeymanId: "journeyman-away-1",
        category: "S",
      });
      expect(out.rolled).toBe(true);
      expect(out.category).toBe("S");
      expect(out.candidates).toHaveLength(2);
      expect(new Set(out.candidates).size).toBe(2);
      for (const slug of out.candidates) {
        expect(RANDOM_PRIMARY_SKILL_TABLE_2025.S).toContain(slug);
      }
    });

    it("est DÉTERMINISTE : relancer donne la même paire", async () => {
      mockOrcPairing();
      const first = await rollJourneymanRandomPrimary({
        pairingId: "pair-1",
        userId: AWAY,
        journeymanId: "journeyman-away-1",
        category: "G",
      });
      const again = await rollJourneymanRandomPrimary({
        pairingId: "pair-1",
        userId: COMMISH,
        journeymanId: "journeyman-away-1",
        category: "G",
      });
      expect(again.candidates).toEqual(first.candidates);
    });

    it("ne suit plus un Trois-quart Gobelin choisi sur une feuille non figée (p.94)", async () => {
      mockOrcPairing({
        id: "ms1",
        status: "draft",
        journeymenAway: { positions: ["orc_trois_quart_gobelin"] },
      });
      // Le journalier reste un Trois-quart Orque (G,S) : Agilité refusée.
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: AWAY,
          journeymanId: "journeyman-away-1",
          category: "A",
        }),
      ).rejects.toMatchObject({ code: "category_not_primary" });
    });

    it("suit le Gobelin BAKÉ dans le gel d'une feuille antérieure (Agilité Principale, Esquive exclue)", async () => {
      mockOrcPairing({
        id: "ms1",
        status: "draft",
        journeymenAway: { positions: ["orc_trois_quart_gobelin"] },
        rosterSnapshotAway: JSON.stringify({
          currentValue: 900_000,
          players: [
            ...Array.from({ length: 10 }, (_, i) => ({
              name: `J${i + 1}`,
              position: "orc_blitzer",
              number: i + 1,
            })),
            {
              name: "Journalier 1",
              position: "Journalier (Trois-quart Gobelin)",
              number: 11,
            },
          ],
        }),
      });
      const out = await rollJourneymanRandomPrimary({
        pairingId: "pair-1",
        userId: AWAY,
        journeymanId: "journeyman-away-1",
        category: "A",
      });
      expect(out.candidates).toHaveLength(2);
      // Le Trois-quart Gobelin possède déjà Esquive : jamais tirée.
      expect(out.candidates).not.toContain("dodge");
      for (const slug of out.candidates) {
        expect(RANDOM_PRIMARY_SKILL_TABLE_2025.A).toContain(slug);
      }
    });

    it("refuse une catégorie qui n'est pas Principale pour le poste", async () => {
      mockOrcPairing();
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: AWAY,
          journeymanId: "journeyman-away-1",
          category: "A",
        }),
      ).rejects.toMatchObject({ code: "category_not_primary" });
    });

    it("refuse une catégorie inconnue", async () => {
      mockOrcPairing();
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: AWAY,
          journeymanId: "journeyman-away-1",
          category: "Z",
        }),
      ).rejects.toMatchObject({ code: "invalid_category" });
    });

    it("un coach ne tire que pour SES journaliers (le commissaire pour les deux)", async () => {
      mockOrcPairing();
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: HOME,
          journeymanId: "journeyman-away-1",
          category: "G",
        }),
      ).rejects.toMatchObject({ code: "advancement_wrong_side" });
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: "stranger",
          journeymanId: "journeyman-away-1",
          category: "G",
        }),
      ).rejects.toMatchObject({ code: "forbidden" });
    });

    it("journalier inconnu : id mal formé ou rang au-delà du contingent", async () => {
      mockOrcPairing();
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: AWAY,
          journeymanId: "journeyman-away-2",
          category: "G",
        }),
      ).rejects.toMatchObject({ code: "journeyman_not_found" });
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: COMMISH,
          journeymanId: "a1",
          category: "G",
        }),
      ).rejects.toMatchObject({ code: "journeyman_not_found" });
    });

    it("feuille validée : plus de tirage", async () => {
      mockOrcPairing({ id: "ms1", status: "validated" });
      await expect(
        rollJourneymanRandomPrimary({
          pairingId: "pair-1",
          userId: AWAY,
          journeymanId: "journeyman-away-1",
          category: "G",
        }),
      ).rejects.toMatchObject({ code: "already_validated" });
    });
  });

  // Polish — fenetre d'invalidation.
  describe("canInvalidateMatchSheet", () => {
    function mockCurrentPairing() {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        homeParticipantId: "ph",
        awayParticipantId: "pa",
        round: { seasonId: "s1", roundNumber: 3 },
      });
    }

    it("ok when neither team played a later match", async () => {
      mockCurrentPairing();
      mockPrisma.leaguePairing.count.mockResolvedValue(0);
      const out = await canInvalidateMatchSheet({ pairingId: "pair-1" });
      expect(out).toEqual({ ok: true });
    });

    it("ok when only one team played a later match", async () => {
      mockCurrentPairing();
      // home played 1 later, away played 0
      mockPrisma.leaguePairing.count
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0);
      const out = await canInvalidateMatchSheet({ pairingId: "pair-1" });
      expect(out).toEqual({ ok: true });
    });

    it("closed when BOTH teams played a later match", async () => {
      mockCurrentPairing();
      mockPrisma.leaguePairing.count
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(2);
      const out = await canInvalidateMatchSheet({ pairingId: "pair-1" });
      expect(out).toEqual({ ok: false, reason: "both_teams_played_later" });
    });
  });

  describe("invalidateMatchSheet", () => {
    it("rejects a coach", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      await expect(
        invalidateMatchSheet({ pairingId: "pair-1", userId: HOME }),
      ).rejects.toMatchObject({ code: "forbidden" });
    });

    it("rejects when sheet is not validated", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "both_submitted",
      });
      await expect(
        invalidateMatchSheet({ pairingId: "pair-1", userId: COMMISH }),
      ).rejects.toMatchObject({ code: "not_validated" });
    });

    // Forme fusionnee : satisfait loadPairingContext (league/owners)
    // ET canInvalidateMatchSheet (participants/round).
    function mockMergedPairing() {
      mockPrisma.leaguePairing.findUnique.mockResolvedValue({
        id: "pair-1",
        homeParticipantId: "ph",
        awayParticipantId: "pa",
        round: {
          seasonId: "s1",
          roundNumber: 3,
          season: { league: { id: "L1", creatorId: COMMISH } },
        },
        homeParticipant: { teamId: "team-home", team: { ownerId: HOME } },
        awayParticipant: { teamId: "team-away", team: { ownerId: AWAY } },
      });
    }

    it("rejects when the invalidation window is closed", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      mockMergedPairing();
      mockPrisma.leaguePairing.count.mockResolvedValue(1); // both teams later
      await expect(
        invalidateMatchSheet({ pairingId: "pair-1", userId: COMMISH }),
      ).rejects.toMatchObject({ code: "invalidation_window_closed" });
    });

    it("reverses the offline match and sets status invalidated", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      mockMergedPairing();
      mockPrisma.leaguePairing.count.mockResolvedValue(0); // window open
      mockPrisma.match.findFirst.mockResolvedValue({ id: "m1" });
      mockReverse.mockResolvedValue({
        reversed: true,
        matchId: "m1",
        pairingId: "pair-1",
      });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );
      const out = await invalidateMatchSheet({
        pairingId: "pair-1",
        userId: COMMISH,
        reason: "erreur de saisie",
      });
      expect(mockReverse).toHaveBeenCalledWith("m1", {
        sheetAppliedAdvancements: new Map(),
        removeConsumedAdvancements: false,
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data).toMatchObject({
        status: "invalidated",
        invalidationReason: "erreur de saisie",
      });
      expect(out).toBeDefined();
    });

    it("reverse les évolutions appliquées et nettoie les marqueurs", async () => {
      const applied = [
        {
          playerId: "h1",
          type: "primary",
          skillSlug: "block",
          applied: true,
          cost: 6,
        },
      ];
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        advancementsHome: applied,
      });
      mockMergedPairing();
      mockPrisma.leaguePairing.count.mockResolvedValue(0);
      mockPrisma.match.findFirst.mockResolvedValue({ id: "m1" });
      mockReverse.mockResolvedValue({ reversed: true, matchId: "m1" });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "H", roster: "human", players: [] },
        { id: "team-away", name: "A", roster: "orc", players: [] },
      ]);
      const cleaned = [
        { playerId: "h1", type: "primary", skillSlug: "block" },
      ];
      mockReverseStaged.mockResolvedValue(cleaned);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          ...a.data,
        }),
      );

      await invalidateMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      expect(mockReverseStaged).toHaveBeenCalledWith({
        teamId: "team-home",
        entries: applied,
      });
      // Le garde-fou advancement-consumed recoit le decompte des
      // evolutions appliquees par la feuille (elles vont etre reversees).
      expect(mockReverse).toHaveBeenCalledWith("m1", {
        sheetAppliedAdvancements: new Map([["h1", 1]]),
        removeConsumedAdvancements: false,
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.advancementsHome).toEqual(cleaned);
    });

    it("ne reverse pas l'évolution d'un JOURNALIER (elle part avec son recrutement) : marqueurs nettoyés", async () => {
      const journeymanEntry = {
        playerId: "journeyman-home-1",
        type: "random-primary",
        category: "G",
        skillSlug: "block",
        applied: true,
        cost: 3,
      };
      const rosterEntry = {
        playerId: "h1",
        type: "primary",
        skillSlug: "block",
        applied: true,
        cost: 6,
      };
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
        advancementsHome: [journeymanEntry, rosterEntry],
      });
      mockMergedPairing();
      mockPrisma.leaguePairing.count.mockResolvedValue(0);
      mockPrisma.match.findFirst.mockResolvedValue({ id: "m1" });
      mockReverse.mockResolvedValue({ reversed: true, matchId: "m1" });
      mockPrisma.team.findMany.mockResolvedValue([
        { id: "team-home", name: "H", roster: "human", players: [] },
        { id: "team-away", name: "A", roster: "orc", players: [] },
      ]);
      const cleanedRoster = { playerId: "h1", type: "primary", skillSlug: "block" };
      mockReverseStaged.mockResolvedValue([cleanedRoster]);
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({
          id: "ms1",
          ...a.data,
        }),
      );

      await invalidateMatchSheet({ pairingId: "pair-1", userId: COMMISH });

      // Seul le roster est reversé ; le journalier n'a pas de ligne TeamPlayer.
      expect(mockReverseStaged).toHaveBeenCalledWith({
        teamId: "team-home",
        entries: [rosterEntry],
      });
      expect(mockReverse).toHaveBeenCalledWith("m1", {
        sheetAppliedAdvancements: new Map([["h1", 1]]),
        removeConsumedAdvancements: false,
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data.advancementsHome).toEqual([
        {
          ...journeymanEntry,
          applied: undefined,
          cost: undefined,
          skipReason: undefined,
        },
        cleanedRoster,
      ]);
    });

    it("aborts when reversion is impossible (e.g. a consumed level-up)", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      mockMergedPairing();
      mockPrisma.leaguePairing.count.mockResolvedValue(0);
      mockPrisma.match.findFirst.mockResolvedValue({ id: "m1" });
      mockReverse.mockResolvedValue({
        skipped: true,
        reason: "advancement-consumed",
      });
      await expect(
        invalidateMatchSheet({ pairingId: "pair-1", userId: COMMISH }),
      ).rejects.toMatchObject({ code: "invalidation_failed" });
      expect(mockPrisma.leagueMatchSheet.update).not.toHaveBeenCalled();
    });

    it("transmet removeConsumedAdvancements à la reversion (déblocage advancement-consumed)", async () => {
      mockPrisma.leagueMatchSheet.findUnique.mockResolvedValue({
        id: "ms1",
        status: "validated",
      });
      mockMergedPairing();
      mockPrisma.leaguePairing.count.mockResolvedValue(0);
      mockPrisma.match.findFirst.mockResolvedValue({ id: "m1" });
      mockReverse.mockResolvedValue({ reversed: true, matchId: "m1" });
      mockPrisma.leagueMatchSheet.update.mockImplementation(
        async (a: { data: Record<string, unknown> }) => ({ id: "ms1", ...a.data }),
      );

      await invalidateMatchSheet({
        pairingId: "pair-1",
        userId: COMMISH,
        reason: "correction",
        removeConsumedAdvancements: true,
      });

      expect(mockReverse).toHaveBeenCalledWith("m1", {
        sheetAppliedAdvancements: new Map(),
        removeConsumedAdvancements: true,
      });
      const data = mockPrisma.leagueMatchSheet.update.mock.calls[0][0].data;
      expect(data).toMatchObject({ status: "invalidated" });
    });
  });

  describe("MatchSheetError", () => {
    it("preserves code", () => {
      const e = new MatchSheetError("forbidden", "x");
      expect(e.code).toBe("forbidden");
      expect(e).toBeInstanceOf(Error);
    });
  });

  // Lot G.2 — mapping pur summary -> input offline.
  describe("buildOfflineInputFromSummary (Lot G.2)", () => {
    const baseSummary: MatchSummary = {
      scoreHome: 2,
      scoreAway: 1,
      casualtiesHome: 1,
      casualtiesAway: 0,
      injuries: [],
      playerStats: [
        {
          playerId: "h1",
          side: "home",
          touchdowns: 2,
          casualtiesInflicted: 1,
          completions: 0,
          interceptions: 0,
          aggressions: 0,
        },
      ],
    };

    it("maps player stats and flags MVP from motmPlayerIds", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        { motmPlayerIds: ["h1"] },
        [],
      );
      expect(out.scoreHome).toBe(2);
      expect(out.casualtiesHome).toBe(1);
      expect(out.playerStats).toEqual([
        {
          teamPlayerId: "h1",
          touchdowns: 2,
          casualties: 1,
          completions: 0,
          interceptions: 0,
          mvp: true,
        },
      ]);
    });

    // Le Lancer Sécurisé doit entrer dans le snapshot de validation : c'est
    // lui que l'invalidation relit pour reprendre les PSP crédités.
    it("transmet les Lancers Sécurisés et les atterrissages au résultat offline", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        {
          ...baseSummary,
          playerStats: [
            {
              playerId: "h4",
              side: "home",
              touchdowns: 0,
              casualtiesInflicted: 0,
              completions: 0,
              receptions: 0,
              interceptions: 0,
              aggressions: 0,
              ttmLandings: 1,
              safeThrows: 2,
            },
          ],
        },
        {},
        [],
      );
      expect(out.playerStats).toEqual([
        expect.objectContaining({
          teamPlayerId: "h4",
          ttmLandings: 1,
          safeThrows: 2,
        }),
      ]);
    });

    it("Haine (X) : propose un candidat par sortie d'au moins un match", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          {
            playerId: "a5",
            side: "away",
            severity: "mng",
            cause: "block",
            causedByPlayerId: "h1",
          },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        {},
        [],
        { home: 0, away: 0 },
        new Map([["h1", "Orque, Blitzer"]]),
      );
      // X = la lignee de l'auteur, jamais son poste.
      expect(out.hateCandidates).toEqual([
        { victimPlayerId: "a5", keyword: "Orque" },
      ]);
    });

    it("Haine (X) : aucun candidat sans mots-cles fournis (retro-compat)", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          {
            playerId: "a5",
            side: "away",
            severity: "mng",
            cause: "block",
            causedByPlayerId: "h1",
          },
        ],
      };
      const out = buildOfflineInputFromSummary("pair-1", summary, {}, []);
      expect(out.hateCandidates).toEqual([]);
    });

    it("Haine (X) : une mort n'ouvre aucun candidat", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          {
            playerId: "a5",
            side: "away",
            severity: "dead",
            cause: "block",
            causedByPlayerId: "h1",
          },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        {},
        [],
        { home: 0, away: 0 },
        new Map([["h1", "Orque, Blitzer"]]),
      );
      expect(out.hateCandidates).toEqual([]);
    });

    it("filtre les journaliers de toute la persistance (ids synthétiques)", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          {
            playerId: "journeyman-home-1",
            side: "home",
            severity: "mng",
            cause: "block",
          },
          { playerId: "h2", side: "home", severity: "mng", cause: "block" },
        ],
        playerStats: [
          ...baseSummary.playerStats,
          {
            playerId: "journeyman-home-1",
            side: "home",
            touchdowns: 1,
            casualtiesInflicted: 0,
            completions: 0,
            interceptions: 0,
            aggressions: 0,
          },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        {
          motmPlayerIds: ["journeyman-home-1"],
          sppBonus: [
            { playerId: "journeyman-home-1", spp: 2 },
            { playerId: "h1", spp: 1 },
          ],
          firedPlayerIds: ["journeyman-home-1", "h1"],
        },
        [
          {
            id: "e1",
            kind: "casualty",
            team: "home",
            actorPlayerId: "h1",
            targetPlayerId: "h2",
            injurySeverity: "mng",
          } as never,
        ],
      );
      // Les stats du journalier restent sur la feuille (score/summary) mais
      // aucune écriture Prisma ne doit le viser.
      expect(out.playerStats.map((p) => p.teamPlayerId)).toEqual(["h1"]);
      expect(out.injuries.map((i) => i.teamPlayerId)).toEqual(["h2"]);
      expect(out.sppBonus).toEqual([{ teamPlayerId: "h1", spp: 1 }]);
      expect(out.firedPlayerIds).toEqual(["h1"]);
      // Le score, lui, garde la contribution du journalier.
      expect(out.scoreHome).toBe(2);
    });

    it("derive le debit treasury (coups de pouce + erreurs couteuses + achats)", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        {
          motmPlayerIds: [],
          // home : 2x coup de pouce 50k + erreur couteuse 100k + achat 60k
          inducementsHome: [{ id: "bribe", name: "Pot-de-vin", cost: 50000, qty: 2 }],
          costlyErrorsHome: [{ cost: 100000, reason: "Crise" }],
          purchasesHome: [{ kind: "reroll", name: "Relance", cost: 60000 }],
          // away : string serialisee (sqlite mirror)
          inducementsAway: JSON.stringify([{ name: "Apo", cost: 50000 }]),
        },
        [],
      );
      // home = 50000*2 + 100000 + 60000 = 260000
      expect(out.treasuryDebitHome).toBe(260000);
      expect(out.treasuryDebitAway).toBe(50000);
    });

    it("ne debite la treasury que de l'excedent au-dela du petty cash", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        {
          motmPlayerIds: [],
          // 100k de coup de pouce + 60k d'achat ; petty cash home = 70k.
          inducementsHome: [{ slug: "wizard", cost: 100000, qty: 1 }],
          purchasesHome: [{ kind: "reroll", name: "Relance", cost: 60000 }],
          // away : 40k de coup de pouce entierement couvert par 50k de petty cash.
          inducementsAway: [{ slug: "bribe", cost: 40000, qty: 1 }],
        },
        [],
        { home: 70000, away: 50000 },
      );
      // home : max(0, 100000-70000) + 60000 = 90000 (achat non couvert).
      expect(out.treasuryDebitHome).toBe(90000);
      // away : max(0, 40000-50000) = 0.
      expect(out.treasuryDebitAway).toBe(0);
    });

    it("adds MVP-only players who had no stat line", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        { motmPlayerIds: ["h1", "bench9"] },
        [],
      );
      const bench = out.playerStats.find((p) => p.teamPlayerId === "bench9");
      expect(bench).toEqual({ teamPlayerId: "bench9", mvp: true });
    });

    it("maps mng/niggling/dead injuries; skips badly_hurt", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          { playerId: "a1", severity: "dead", side: "away", cause: "block" },
          { playerId: "a2", severity: "mng", side: "away", cause: "block" },
          { playerId: "a3", severity: "niggling", side: "away", cause: "block" },
          { playerId: "a4", severity: "badly_hurt", side: "away", cause: "block" },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        { motmPlayerIds: [] },
        [],
      );
      expect(out.injuries).toEqual([
        { teamPlayerId: "a1", type: "dead" },
        { teamPlayerId: "a2", type: "mng" },
        { teamPlayerId: "a3", type: "niggling" },
      ]);
    });

    it("maps stat_loss using event meta.stat", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          { playerId: "a5", severity: "stat_loss", side: "away", cause: "block" },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        { motmPlayerIds: [] },
        [
          {
            kind: "casualty",
            team: "home",
            targetPlayerId: "a5",
            injurySeverity: "stat_loss",
            meta: { stat: "st" },
          },
        ],
      );
      expect(out.injuries).toEqual([{ teamPlayerId: "a5", type: "st" }]);
    });

    it("A62/A68 — stat_loss d'un other_elim (victime = acteur) matche via actorPlayerId", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          { playerId: "h7", severity: "stat_loss", side: "home", cause: "other_elim" },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        { motmPlayerIds: [] },
        [
          {
            kind: "other_elim",
            team: "home",
            actorPlayerId: "h7",
            injurySeverity: "stat_loss",
            meta: { stat: "av" },
          },
        ],
      );
      expect(out.injuries).toEqual([{ teamPlayerId: "h7", type: "av" }]);
    });

    it("A59/A61 — blessures sur crowd_surge et aggression appliquées au roster", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          { playerId: "a9", severity: "mng", side: "away", cause: "crowd_surge" },
          { playerId: "h2", severity: "niggling", side: "home", cause: "aggression" },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        { motmPlayerIds: [] },
        [],
      );
      expect(out.injuries).toEqual([
        { teamPlayerId: "a9", type: "mng" },
        { teamPlayerId: "h2", type: "niggling" },
      ]);
    });

    it("skips stat_loss when no specific stat is provided", () => {
      const summary: MatchSummary = {
        ...baseSummary,
        injuries: [
          { playerId: "a6", severity: "stat_loss", side: "away", cause: "block" },
        ],
      };
      const out = buildOfflineInputFromSummary(
        "pair-1",
        summary,
        { motmPlayerIds: [] },
        [],
      );
      expect(out.injuries).toEqual([]);
    });

    it("passes manual winnings and fans deltas through", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        {
          motmPlayerIds: [],
          winningsHomeManual: 60000,
          winningsAwayManual: 30000,
          dedicatedFansDeltaHome: 1,
          dedicatedFansDeltaAway: -1,
        },
        [],
      );
      expect(out.winningsHome).toBe(60000);
      expect(out.winningsAway).toBe(30000);
      expect(out.dedicatedFansDeltaHome).toBe(1);
      expect(out.dedicatedFansDeltaAway).toBe(-1);
    });

    it("falls back to auto-computed winnings when no manual override", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        {
          motmPlayerIds: [],
          // pas d'override -> on prend la valeur auto-calculee.
          winningsHome: 50000,
          winningsAway: 20000,
        },
        [],
      );
      expect(out.winningsHome).toBe(50000);
      expect(out.winningsAway).toBe(20000);
    });

    it("manual override beats the computed value", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        {
          motmPlayerIds: [],
          winningsHome: 50000,
          winningsHomeManual: 99000,
        },
        [],
      );
      expect(out.winningsHome).toBe(99000);
    });

    it("parses motmPlayerIds from a serialized JSON string (sqlite)", () => {
      const out = buildOfflineInputFromSummary(
        "pair-1",
        baseSummary,
        { motmPlayerIds: JSON.stringify(["h1"]) },
        [],
      );
      expect(out.playerStats[0].mvp).toBe(true);
    });
  });
});

describe("FR17 — filtrage des coups de pouce par allowlist ligue", () => {
  function team(roster: string, currentValue: number): {
    teamId: string;
    name: string;
    roster: string;
    raceName: string;
    coachName: string;
    teamValue: number;
    currentValue: number;
    treasury: number;
    players: [];
  } {
    return {
      teamId: `t-${roster}`,
      name: roster,
      roster,
      raceName: roster,
      coachName: "Coach",
      teamValue: currentValue,
      currentValue,
      treasury: 0,
      players: [],
    };
  }

  it("null = tous les coups de pouce sont proposés", async () => {
    const ref = await buildMatchSheetReference(
      { home: team("human", 1_000_000), away: team("orc", 1_000_000) },
      null,
    );
    expect(ref.inducements.home.length).toBeGreaterThan(1);
  });

  it("restreint la liste aux slugs autorisés (Star Players non concernés)", async () => {
    const full = await buildMatchSheetReference(
      { home: team("human", 1_000_000), away: team("orc", 1_000_000) },
      null,
    );
    const firstSlug = full.inducements.home[0]?.slug;
    expect(firstSlug).toBeTruthy();
    const restricted = await buildMatchSheetReference(
      { home: team("human", 1_000_000), away: team("orc", 1_000_000) },
      [firstSlug as string],
    );
    expect(restricted.inducements.home.map((i) => i.slug)).toEqual([firstSlug]);
    // Les Star Players ne sont pas filtrés par l'allowlist.
    expect(restricted.starPlayers.home).toEqual(full.starPlayers.home);
  });

  it("A53 — options selon les règles spéciales de l'équipe (p.142-148)", async () => {
    const ref = await buildMatchSheetReference(
      {
        home: team("goblin", 1_000_000),
        away: team("necromantic_horror", 1_000_000),
      },
      null,
    );
    // Goblin (Chantage et Corruption) : Pots-de-vin à 50k, 0-6.
    const bribeGob = ref.inducements.home.find((i) => i.slug === "bribe");
    expect(bribeGob).toMatchObject({ cost: 50_000, maxQuantity: 6 });
    // Arbitre Partial à 80k pour Goblin.
    const refGob = ref.inducements.home.find(
      (i) => i.slug === "biased_referee",
    );
    expect(refGob?.cost).toBe(80_000);
    // Assistant Funéraire : Maîtres de la Non-vie seulement.
    const homeSlugs = ref.inducements.home.map((i) => i.slug);
    const awaySlugs = ref.inducements.away.map((i) => i.slug);
    expect(homeSlugs).not.toContain("mortuary_assistant");
    expect(awaySlugs).toContain("mortuary_assistant");
    // Mercenaires : prix variable exposé à l'UI.
    const merc = ref.inducements.home.find(
      (i) => i.slug === "mercenary_players",
    );
    expect(merc?.variableCost).toBe(true);
    // igor (BB2020) n'est plus proposé.
    expect(homeSlugs).not.toContain("igor");
    // Nouveautés S2025 présentes.
    expect(homeSlugs).toEqual(
      expect.arrayContaining([
        "prayers_to_nuffle",
        "team_mascot",
        "weather_mage",
        "infamous_coaching_staff",
      ]),
    );
  });
});

describe("budget de coups de pouce d'une COUPE : jamais la trésorerie", () => {
  function team(currentValue: number, treasury: number) {
    return {
      teamId: `t-${currentValue}`,
      name: "Équipe",
      roster: "human",
      raceName: "Humains",
      coachName: "Coach",
      teamValue: currentValue,
      currentValue,
      treasury,
      players: [],
    };
  }
  const NO_DEAD = new Set<string>();

  it("favori à 300 000 po de trésorerie figée : budget nul", async () => {
    const ref = await buildMatchSheetReference(
      { home: team(1_100_000, 300_000), away: team(1_020_000, 0) },
      null,
      { home: 0, away: 0 },
      null,
      NO_DEAD,
      { kind: "cup" },
    );
    expect(ref.budget.home).toMatchObject({
      treasury: 0,
      pettyCash: 0,
      maxBudget: 0,
    });
  });

  it("outsider : l'écart de VEA, sans complément de trésorerie ni dépense adverse", async () => {
    const ref = await buildMatchSheetReference(
      { home: team(1_100_000, 0), away: team(1_020_000, 200_000) },
      null,
      { home: 60_000, away: 0 },
      null,
      NO_DEAD,
      { kind: "cup" },
    );
    expect(ref.budget.away).toMatchObject({
      treasury: 0,
      pettyCash: 80_000,
      maxBudget: 80_000,
    });
  });

  it("ligue : comportement inchangé (bonus d'outsider et trésorerie)", async () => {
    const ref = await buildMatchSheetReference(
      { home: team(1_100_000, 300_000), away: team(1_020_000, 200_000) },
      null,
      { home: 60_000, away: 0 },
    );
    expect(ref.budget.home).toMatchObject({ treasury: 300_000, maxBudget: 300_000 });
    // 80k d'écart + 60k dépensés par le favori + min(50k, 200k).
    expect(ref.budget.away).toMatchObject({
      pettyCash: 140_000,
      maxBudget: 190_000,
    });
  });
});

describe("collectViolentInnovators — E30", () => {
  const player = (id: string, skills: string | null) =>
    ({ id, skills }) as never;
  const side = (players: unknown[]) =>
    ({ players }) as unknown as Parameters<
      typeof collectViolentInnovators
    >[0]["home"];

  it("retient les joueurs des DEUX équipes portant la compétence", () => {
    const set = collectViolentInnovators({
      home: side([
        player("h1", "block,violent-innovator"),
        player("h2", "block"),
      ]),
      away: side([player("a1", "violent-innovator")]),
    });
    expect([...set].sort()).toEqual(["a1", "h1"]);
  });

  it("accepte la variante à underscore et la casse", () => {
    // Les CSV de compétences viennent de sources multiples (seed, admin,
    // évolution) : les deux orthographes circulent.
    const set = collectViolentInnovators({
      home: side([
        player("h1", "Violent_Innovator"),
        player("h2", " VIOLENT-INNOVATOR "),
      ]),
      away: null,
    });
    expect([...set].sort()).toEqual(["h1", "h2"]);
  });

  it("ne retient personne sans la compétence", () => {
    const set = collectViolentInnovators({
      home: side([player("h1", "block,dodge"), player("h2", null)]),
      away: side([player("a1", "")]),
    });
    expect(set.size).toBe(0);
  });

  it("ne confond pas une compétence dont le nom la contient", () => {
    const set = collectViolentInnovators({
      home: side([player("h1", "violent-innovator-plus")]),
      away: null,
    });
    expect(set.size).toBe(0);
  });

  it("tolère une équipe absente (forfait, feuille incomplète)", () => {
    expect(collectViolentInnovators({ home: null, away: null }).size).toBe(0);
  });

  // Une feuille PASSÉE ne doit pas bouger quand le roster bouge : la
  // compétence gagnée à l'étape 3 de la séquence de fin de match (p.68)
  // rétro-ajoutait +2 PSP à chaque élimination par Action Spéciale déjà
  // consignée.
  describe("gel de la feuille (« version du match »)", () => {
    const frozenPlayer = (number: number, name: string, skills: string) => ({
      number,
      name,
      skills,
    });
    const namedPlayer = (
      id: string,
      number: number,
      name: string,
      skills: string | null,
    ) => ({ id, number, name, skills }) as never;

    it("IGNORE une compétence acquise APRÈS le coup d'envoi", () => {
      const set = collectViolentInnovators(
        {
          home: side([
            namedPlayer("h1", 1, "Griff", "block,violent-innovator"),
          ]),
          away: null,
        },
        {
          home: { players: [frozenPlayer(1, "Griff", "block")] },
        },
      );
      expect(set.size).toBe(0);
    });

    it("retient la compétence déjà présente AU coup d'envoi", () => {
      const set = collectViolentInnovators(
        {
          home: side([
            namedPlayer("h1", 1, "Griff", "block,violent-innovator"),
          ]),
          away: null,
        },
        {
          home: {
            players: [frozenPlayer(1, "Griff", "block,violent-innovator")],
          },
        },
      );
      expect([...set]).toEqual(["h1"]);
    });

    it("gèle chaque côté INDÉPENDAMMENT", () => {
      const set = collectViolentInnovators(
        {
          home: side([namedPlayer("h1", 1, "Griff", "violent-innovator")]),
          away: side([namedPlayer("a1", 1, "Karla", "violent-innovator")]),
        },
        {
          // Domicile gelé sans la compétence, extérieur avec.
          home: { players: [frozenPlayer(1, "Griff", "block")] },
          away: { players: [frozenPlayer(1, "Karla", "violent-innovator")] },
        },
      );
      expect([...set]).toEqual(["a1"]);
    });

    it("retombe sur le roster live sans gel exploitable (feuille ancienne)", () => {
      const set = collectViolentInnovators(
        {
          home: side([namedPlayer("h1", 1, "Griff", "violent-innovator")]),
          away: null,
        },
        { home: { headerOnly: true } },
      );
      expect([...set]).toEqual(["h1"]);
    });

    it("se comporte comme avant quand aucun gel n'est passé", () => {
      const set = collectViolentInnovators({
        home: side([namedPlayer("h1", 1, "Griff", "violent-innovator")]),
        away: null,
      });
      expect([...set]).toEqual(["h1"]);
    });
  });
});

// « Vol Fatal » : le joueur LANCÉ qui atterrit sur une case occupée et
// plaque l'adversaire gagne les PSP d'Élimination si celui-ci sort.
describe("collectFatalFlighters", () => {
  const player = (id: string, skills: string | null) =>
    ({ id, skills }) as never;
  const side = (players: unknown[]) =>
    ({ players }) as unknown as Parameters<typeof collectFatalFlighters>[0]["home"];

  it("retient les joueurs des DEUX équipes portant la compétence", () => {
    const set = collectFatalFlighters({
      home: side([player("h1", "right-stuff,fatal-flight"), player("h2", "dodge")]),
      away: side([player("a1", "fatal-flight")]),
    });
    expect([...set].sort()).toEqual(["a1", "h1"]);
  });

  it("accepte la variante à underscore et la casse", () => {
    const set = collectFatalFlighters({
      home: side([player("h1", "Fatal_Flight"), player("h2", " FATAL-FLIGHT ")]),
      away: null,
    });
    expect([...set].sort()).toEqual(["h1", "h2"]);
  });

  it("ne retient personne sans la compétence", () => {
    const set = collectFatalFlighters({
      home: side([player("h1", "stunty,right-stuff"), player("h2", null)]),
      away: side([player("a1", "")]),
    });
    expect(set.size).toBe(0);
  });

  it("ne confond pas une compétence dont le nom la contient", () => {
    const set = collectFatalFlighters({
      home: side([player("h1", "fatal-flight-plus")]),
      away: null,
    });
    expect(set.size).toBe(0);
  });

  it("tolère une équipe absente (forfait, feuille incomplète)", () => {
    expect(collectFatalFlighters({ home: null, away: null }).size).toBe(0);
  });

  it("lit les compétences DU COUP D'ENVOI, pas celles du roster live", () => {
    const named = (
      id: string,
      number: number,
      name: string,
      skills: string | null,
    ) => ({ id, number, name, skills }) as never;
    const set = collectFatalFlighters(
      {
        home: side([named("h1", 3, "Wilhelm", "right-stuff,fatal-flight")]),
        away: null,
      },
      { home: { players: [{ number: 3, name: "Wilhelm", skills: "right-stuff" }] } },
    );
    expect(set.size).toBe(0);
  });
});
