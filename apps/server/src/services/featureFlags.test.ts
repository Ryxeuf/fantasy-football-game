import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("../prisma", () => ({
  prisma: {
    featureFlag: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    featureFlagUser: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
  },
}));

import { prisma } from "../prisma";
import {
  isEnabled,
  listEnabledKeysForUser,
  listAll,
  createFlag,
  updateFlag,
  deleteFlag,
  addUserOverride,
  removeUserOverride,
  invalidateFeatureFlagsCache,
  syncFlagsFromCode,
  KNOWN_FLAGS,
  isKnownInCode,
  ONLINE_PLAY_FLAG,
  AI_TRAINING_FLAG,
  NUFFLE_COACH_FLAG,
} from "./featureFlags";

const mockPrisma = prisma as any;

const now = new Date("2026-04-17T10:00:00Z");

function flag(
  id: string,
  key: string,
  enabled: boolean,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    key,
    description: null,
    enabled,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

describe("featureFlags service", () => {
  // La CI peut exporter FEATURE_FLAGS_FORCE_ENABLED=true ; on la neutralise
  // dans les tests unitaires pour pouvoir observer le comportement par défaut.
  const savedForceEnv = process.env.FEATURE_FLAGS_FORCE_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    invalidateFeatureFlagsCache();
    delete process.env.FEATURE_FLAGS_FORCE_ENABLED;
  });

  afterEach(() => {
    if (savedForceEnv === undefined) {
      delete process.env.FEATURE_FLAGS_FORCE_ENABLED;
    } else {
      process.env.FEATURE_FLAGS_FORCE_ENABLED = savedForceEnv;
    }
  });

  describe("isEnabled", () => {
    it("returns false when flag does not exist", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([]);
      expect(await isEnabled("missing")).toBe(false);
    });

    it("returns true when the flag is globally enabled", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", true),
      ]);
      expect(await isEnabled("beta")).toBe(true);
      expect(await isEnabled("beta", "user-1")).toBe(true);
    });

    it("returns false when flag is globally disabled and no userId provided", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", false),
      ]);
      expect(await isEnabled("beta")).toBe(false);
    });

    it("returns true for a user with an override when flag is disabled", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", false),
      ]);
      mockPrisma.featureFlagUser.findUnique.mockResolvedValue({
        id: "o1",
        flagId: "f1",
        userId: "user-1",
      });
      expect(await isEnabled("beta", "user-1")).toBe(true);
    });

    it("returns false when user has no override and flag is disabled", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", false),
      ]);
      mockPrisma.featureFlagUser.findUnique.mockResolvedValue(null);
      expect(await isEnabled("beta", "user-1")).toBe(false);
    });

    it("reuses the cache across calls within TTL", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", true),
      ]);
      await isEnabled("beta");
      await isEnabled("beta");
      await isEnabled("beta");
      expect(mockPrisma.featureFlag.findMany).toHaveBeenCalledTimes(1);
    });

    it("returns true when FEATURE_FLAGS_FORCE_ENABLED=true (CI/tests)", async () => {
      process.env.FEATURE_FLAGS_FORCE_ENABLED = "true";
      // Pas de mock : le bypass doit court-circuiter l'accès DB.
      expect(await isEnabled("never_created_anywhere")).toBe(true);
      expect(mockPrisma.featureFlag.findMany).not.toHaveBeenCalled();
    });

    it("Lot O.B.1 — KILL_SWITCH flags ne sont PAS force-enabled par FEATURE_FLAGS_FORCE_ENABLED", async () => {
      // Le kill-switch `registration_requires_validation` doit etre
      // evalue normalement meme en CI, sinon les E2E (qui attendent un
      // auto-approve avec token) cassent.
      process.env.FEATURE_FLAGS_FORCE_ENABLED = "true";
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f-reg", "registration_requires_validation", false),
      ]);
      expect(await isEnabled("registration_requires_validation")).toBe(false);
      // Et lookup DB exectue (pas de short-circuit).
      expect(mockPrisma.featureFlag.findMany).toHaveBeenCalled();
    });

    it("Lot O.B.1 — KILL_SWITCH flag retourne true si vraiment enabled en DB", async () => {
      process.env.FEATURE_FLAGS_FORCE_ENABLED = "true";
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f-reg", "registration_requires_validation", true),
      ]);
      expect(await isEnabled("registration_requires_validation")).toBe(true);
    });

    it('accepts "1" as a truthy value for FEATURE_FLAGS_FORCE_ENABLED', async () => {
      process.env.FEATURE_FLAGS_FORCE_ENABLED = "1";
      expect(await isEnabled("anything")).toBe(true);
    });

    it("does not bypass when FEATURE_FLAGS_FORCE_ENABLED=false", async () => {
      process.env.FEATURE_FLAGS_FORCE_ENABLED = "false";
      mockPrisma.featureFlag.findMany.mockResolvedValue([]);
      expect(await isEnabled("missing")).toBe(false);
    });

    it("returns true for admin role regardless of flag state", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", false),
      ]);
      expect(
        await isEnabled("beta", "user-1", { roles: ["user", "admin"] }),
      ).toBe(true);
      expect(await isEnabled("beta", undefined, { roles: ["admin"] })).toBe(
        true,
      );
      // Le bypass admin ne doit pas déclencher la lookup d'override.
      expect(mockPrisma.featureFlagUser.findUnique).not.toHaveBeenCalled();
    });

    it("does not grant bypass to non-admin roles", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", false),
      ]);
      mockPrisma.featureFlagUser.findUnique.mockResolvedValue(null);
      expect(
        await isEnabled("beta", "user-1", { roles: ["user", "moderator"] }),
      ).toBe(false);
    });
  });

  describe("listEnabledKeysForUser", () => {
    it("combines globally-enabled flags with user overrides", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "global_on", true),
        flag("f2", "global_off", false),
        flag("f3", "other_off", false),
      ]);
      mockPrisma.featureFlagUser.findMany.mockResolvedValue([
        {
          id: "o1",
          userId: "user-1",
          flagId: "f2",
          flag: { key: "global_off", enabled: false },
        },
      ]);
      const keys = await listEnabledKeysForUser("user-1");
      expect(keys).toEqual(["global_off", "global_on"]);
    });

    it("deduplicates flags enabled globally and via override", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "beta", true),
      ]);
      mockPrisma.featureFlagUser.findMany.mockResolvedValue([
        {
          id: "o1",
          userId: "user-1",
          flagId: "f1",
          flag: { key: "beta", enabled: true },
        },
      ]);
      expect(await listEnabledKeysForUser("user-1")).toEqual(["beta"]);
    });

    it("keeps optional play controls hidden for admins unless enabled", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "play_matchmaking", false),
        flag("f2", "play_advanced_options", true),
        flag("f3", "beta", false),
      ]);
      mockPrisma.featureFlagUser.findMany.mockResolvedValue([]);
      expect(await listEnabledKeysForUser("admin-id", { roles: ["admin"] })).toEqual(["beta", "play_advanced_options"]);
    });

    it("returns all flag keys for admin regardless of state", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "alpha", false),
        flag("f2", "beta", false),
        flag("f3", "gamma", true),
      ]);
      const keys = await listEnabledKeysForUser("admin-id", {
        roles: ["admin"],
      });
      expect(keys).toEqual(["alpha", "beta", "gamma"]);
      // Ne doit pas aller chercher les overrides si admin.
      expect(mockPrisma.featureFlagUser.findMany).not.toHaveBeenCalled();
    });

    it("returns all flag keys when FEATURE_FLAGS_FORCE_ENABLED=true", async () => {
      process.env.FEATURE_FLAGS_FORCE_ENABLED = "true";
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        flag("f1", "alpha", false),
        flag("f2", "beta", false),
      ]);
      const keys = await listEnabledKeysForUser("anybody");
      expect(keys).toEqual(["alpha", "beta"]);
    });
  });

  it.each(["admin", "force"])("keeps disabled kill switches off for %s", async mode => {
    if (mode === "force") process.env.FEATURE_FLAGS_FORCE_ENABLED = "true";
    const context = { roles: [mode] };
    const keys = ["maintenance_mode", "registration_requires_validation"];
    mockPrisma.featureFlag.findMany.mockResolvedValue(keys.map(key => flag(key, key, false)));
    mockPrisma.featureFlagUser.findMany.mockResolvedValue([]);
    mockPrisma.featureFlagUser.findUnique.mockResolvedValue(null);
    expect(await listEnabledKeysForUser("coach", context)).toEqual([]);
    for (const key of keys) expect(await isEnabled(key, "coach", context)).toBe(false);
  });

  it("revokes cached live access immediately after disabling the flag", async () => {
    const key = "match_sheet_live";
    const off = flag("live", key, false);
    mockPrisma.featureFlag.findMany.mockResolvedValueOnce([flag("live", key, true)]).mockResolvedValue([off]);
    mockPrisma.featureFlag.update.mockResolvedValue(off);
    mockPrisma.featureFlagUser.findMany.mockResolvedValue([]);
    mockPrisma.featureFlagUser.findUnique.mockResolvedValue(null);
    expect(await isEnabled(key, "coach")).toBe(true);
    await updateFlag("live", { enabled: false });
    expect(await listEnabledKeysForUser("coach")).toEqual([]);
    expect(await isEnabled(key, "coach")).toBe(false);
    expect(mockPrisma.featureFlag.findMany).toHaveBeenCalledTimes(2);
  });

  describe("listAll", () => {
    it("returns flags with userOverrideCount", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        { ...flag("f1", "beta", true), _count: { userOverrides: 3 } },
      ]);
      const result = await listAll();
      expect(result).toEqual([
        {
          id: "f1",
          key: "beta",
          description: null,
          enabled: true,
          createdAt: now,
          updatedAt: now,
          userOverrideCount: 3,
          knownInCode: false,
        },
      ]);
    });

    it("flags keys declared in KNOWN_FLAGS as known in code", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([
        { ...flag("f1", ONLINE_PLAY_FLAG, true), _count: { userOverrides: 0 } },
        { ...flag("f2", "league", true), _count: { userOverrides: 1 } },
      ]);
      const result = await listAll();
      expect(result.map((f) => [f.key, f.knownInCode])).toEqual([
        [ONLINE_PLAY_FLAG, true],
        // Flag retire du code (ligue ouverte a tous) : encore en base, il
        // doit etre signale comme absent du code.
        ["league", false],
      ]);
    });
  });

  describe("isKnownInCode", () => {
    it("is true for every KNOWN_FLAGS key", () => {
      for (const spec of KNOWN_FLAGS) {
        expect(isKnownInCode(spec.key)).toBe(true);
      }
    });

    it("is false for the retired league flag and unknown keys", () => {
      expect(isKnownInCode("league")).toBe(false);
      expect(isKnownInCode("leagues_v2_ui")).toBe(false);
      expect(isKnownInCode("")).toBe(false);
    });
  });

  describe("mutation invalidates cache", () => {
    it("createFlag refreshes the cached list on next read", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([
        flag("f1", "old", false),
      ]);
      await isEnabled("old");

      mockPrisma.featureFlag.create.mockResolvedValue(
        flag("f2", "fresh", true),
      );
      await createFlag({ key: "fresh", enabled: true });

      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([
        flag("f1", "old", false),
        flag("f2", "fresh", true),
      ]);
      expect(await isEnabled("fresh")).toBe(true);
      expect(mockPrisma.featureFlag.findMany).toHaveBeenCalledTimes(2);
    });

    it("updateFlag invalidates cache", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([
        flag("f1", "beta", false),
      ]);
      expect(await isEnabled("beta")).toBe(false);

      mockPrisma.featureFlag.update.mockResolvedValue(flag("f1", "beta", true));
      await updateFlag("f1", { enabled: true });

      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([
        flag("f1", "beta", true),
      ]);
      expect(await isEnabled("beta")).toBe(true);
    });

    it("deleteFlag invalidates cache", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([
        flag("f1", "beta", true),
      ]);
      expect(await isEnabled("beta")).toBe(true);

      mockPrisma.featureFlag.delete.mockResolvedValue(undefined);
      await deleteFlag("f1");

      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([]);
      expect(await isEnabled("beta")).toBe(false);
    });
  });

  describe("addUserOverride / removeUserOverride", () => {
    it("upserts the override to stay idempotent", async () => {
      mockPrisma.featureFlagUser.upsert.mockResolvedValue({
        id: "o1",
        flagId: "f1",
        userId: "user-1",
      });
      await addUserOverride("f1", "user-1");
      expect(mockPrisma.featureFlagUser.upsert).toHaveBeenCalledWith({
        where: { flagId_userId: { flagId: "f1", userId: "user-1" } },
        create: { flagId: "f1", userId: "user-1" },
        update: {},
      });
    });

    it("removeUserOverride ignores missing records", async () => {
      mockPrisma.featureFlagUser.delete.mockRejectedValue(
        new Error("not found"),
      );
      await expect(removeUserOverride("f1", "user-1")).resolves.toBeUndefined();
    });
  });

  describe("syncFlagsFromCode", () => {
    it("creates every known flag when the DB is empty", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue([]);
      mockPrisma.featureFlag.create.mockImplementation(
        async ({ data }: { data: { key: string } }) =>
          flag("new", data.key, false),
      );

      const result = await syncFlagsFromCode();

      expect(result.total).toBe(KNOWN_FLAGS.length);
      expect(result.created).toEqual(KNOWN_FLAGS.map((f) => f.key).sort());
      expect(result.skipped).toEqual([]);
      expect(mockPrisma.featureFlag.create).toHaveBeenCalledTimes(
        KNOWN_FLAGS.length,
      );
      // Les flags sont créés désactivés : jamais d'activation auto en prod.
      for (const call of mockPrisma.featureFlag.create.mock.calls) {
        expect(call[0].data.enabled).toBe(false);
      }
    });

    it("only creates flags missing from the DB and skips existing ones", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue(
        KNOWN_FLAGS.filter((f) => f.key !== NUFFLE_COACH_FLAG).map((f, i) =>
          flag(`f${i}`, f.key, false),
        ),
      );
      mockPrisma.featureFlag.create.mockResolvedValue(
        flag("new", NUFFLE_COACH_FLAG, false),
      );

      const result = await syncFlagsFromCode();

      expect(result.created).toEqual([NUFFLE_COACH_FLAG]);
      expect(result.skipped).toContain(ONLINE_PLAY_FLAG);
      expect(result.skipped).not.toContain(NUFFLE_COACH_FLAG);
      expect(mockPrisma.featureFlag.create).toHaveBeenCalledTimes(1);
      expect(mockPrisma.featureFlag.create).toHaveBeenCalledWith({
        data: {
          key: NUFFLE_COACH_FLAG,
          description: expect.any(String),
          enabled: false,
        },
      });
    });

    it("is a no-op (no create) when all flags already exist", async () => {
      mockPrisma.featureFlag.findMany.mockResolvedValue(
        KNOWN_FLAGS.map((f, i) => flag(`f${i}`, f.key, false)),
      );

      const result = await syncFlagsFromCode();

      expect(result.created).toEqual([]);
      expect(result.skipped).toHaveLength(KNOWN_FLAGS.length);
      expect(mockPrisma.featureFlag.create).not.toHaveBeenCalled();
    });

    it("invalidates the cache after creating new flags", async () => {
      // Amorce le cache avec un état "vide" pour beta.
      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([]);
      expect(await isEnabled("beta")).toBe(false);

      // Sync crée un flag manquant → doit invalider le cache.
      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([]);
      mockPrisma.featureFlag.create.mockResolvedValue(
        flag("n", "anything", false),
      );
      await syncFlagsFromCode();

      // Le prochain isEnabled doit retaper la DB (cache invalidé).
      mockPrisma.featureFlag.findMany.mockResolvedValueOnce([
        flag("f1", "beta", true),
      ]);
      expect(await isEnabled("beta")).toBe(true);
    });
  });

  describe("KNOWN_FLAGS registry", () => {
    it("has unique, non-empty keys and descriptions", () => {
      const keys = KNOWN_FLAGS.map((f) => f.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const spec of KNOWN_FLAGS) {
        expect(spec.key.length).toBeGreaterThan(0);
        expect(spec.description.length).toBeGreaterThan(0);
      }
    });

    it("includes the canonical flag constants", () => {
      const keys = KNOWN_FLAGS.map((f) => f.key);
      expect(keys).toContain(ONLINE_PLAY_FLAG);
      expect(keys).toContain(NUFFLE_COACH_FLAG);
    });
  });

  describe("ONLINE_PLAY_FLAG constant", () => {
    it('exports the canonical "online_play" key', () => {
      expect(ONLINE_PLAY_FLAG).toBe("online_play");
    });
  });

  describe("AI_TRAINING_FLAG constant", () => {
    it('exports the canonical "ai_training" key', () => {
      expect(AI_TRAINING_FLAG).toBe("ai_training");
    });
  });
});
