import { describe, it, expect, afterEach } from "vitest";
import type { TeamSpriteManifest } from "@bb/game-engine";
import { TEAM_SPRITE_MANIFESTS, TABLETOP_MINIATURE_ROSTERS } from "@bb/game-engine";
import { buildSpriteLoadPlan } from "./useSpriteTextures";

/** Registers fake sprites for the duration of a test. */
function registerFakeSprite(slug: string): TeamSpriteManifest {
  const manifest: TeamSpriteManifest = {
    atlasUrl: `/images/team-sprites/${slug}.png`,
    frames: {
      idle: { x: 0, y: 0, w: 32, h: 32 },
      down: { x: 32, y: 0, w: 32, h: 32 },
      carrying: { x: 64, y: 0, w: 32, h: 32 },
    },
  };
  (TEAM_SPRITE_MANIFESTS as Record<string, TeamSpriteManifest>)[slug] =
    manifest;
  return manifest;
}

function unregisterFakeSprite(slug: string): void {
  delete (TEAM_SPRITE_MANIFESTS as Record<string, TeamSpriteManifest>)[slug];
}

describe("Regle: buildSpriteLoadPlan (H.6 sprite sheets - sub-task 5)", () => {
  const TEST_SLUGS = ["__test_load_a__", "__test_load_b__"];

  afterEach(() => {
    for (const slug of TEST_SLUGS) {
      unregisterFakeSprite(slug);
    }
  });

  it("returns empty plan when no teamRosters provided", () => {
    expect(buildSpriteLoadPlan(undefined)).toEqual([]);
    expect(buildSpriteLoadPlan({})).toEqual([]);
  });

  it("returns empty plan when rosters have no registered sprites", () => {
    expect(
      buildSpriteLoadPlan({ teamA: "unknown_a", teamB: "unknown_b" }),
    ).toEqual([]);
  });

  it.each(TABLETOP_MINIATURE_ROSTERS)("loads all three layers and deduplicates mirror matches for %s", slug => {
    const plan = buildSpriteLoadPlan({ teamA: slug, teamB: slug });
    expect(plan).toHaveLength(1);
    expect(plan[0].slug).toBe(slug);
    expect(plan[0].manifest.primaryMaskUrl).toContain(slug + "-primary.webp");
    expect(plan[0].manifest.secondaryMaskUrl).toContain(slug + "-secondary.webp");
  });

  it("loads the Chaos Dwarf, Imperial Nobility and Bretonnian atlases with both masks", () => {
    const plan = [...buildSpriteLoadPlan({ teamA: "chaos_dwarf", teamB: "imperial_nobility" }), ...buildSpriteLoadPlan({ teamA: "bretonnian", teamB: "bretonnian" })];
    expect(plan.map(entry => entry.slug)).toEqual(["chaos_dwarf", "imperial_nobility", "bretonnian"]);
    for (const { manifest } of plan) {
      expect(manifest.primaryMaskUrl).toBeTruthy();
      expect(manifest.secondaryMaskUrl).toBeTruthy();
    }
  });

  it("loads the Black Orc, High Elf and Ogre atlases with both masks", () => {
    const plan = [...buildSpriteLoadPlan({ teamA: "black_orc", teamB: "high_elf" }), ...buildSpriteLoadPlan({ teamA: "ogre", teamB: "ogre" })];
    expect(plan.map(entry => entry.slug)).toEqual(["black_orc", "high_elf", "ogre"]);
    for (const { manifest } of plan) {
      expect(manifest.primaryMaskUrl).toBeTruthy();
      expect(manifest.secondaryMaskUrl).toBeTruthy();
    }
  });

  it("loads the Tomb Kings, Vampire and Nurgle atlases with both masks", () => {
    const plan = [...buildSpriteLoadPlan({ teamA: "tomb_kings", teamB: "vampire" }), ...buildSpriteLoadPlan({ teamA: "nurgle", teamB: "nurgle" })];
    expect(plan.map(entry => entry.slug)).toEqual(["tomb_kings", "vampire", "nurgle"]);
    for (const { manifest } of plan) {
      expect(manifest.primaryMaskUrl).toBeTruthy();
      expect(manifest.secondaryMaskUrl).toBeTruthy();
    }
  });

  it("loads the Amazon, Necromantic Horror and Halfling atlases with both masks", () => {
    const plan = [...buildSpriteLoadPlan({ teamA: "amazon", teamB: "necromantic_horror" }), ...buildSpriteLoadPlan({ teamA: "halfling", teamB: "halfling" })];
    expect(plan.map(entry => entry.slug)).toEqual(["amazon", "necromantic_horror", "halfling"]);
    for (const { manifest } of plan) {
      expect(manifest.primaryMaskUrl).toBeTruthy();
      expect(manifest.secondaryMaskUrl).toBeTruthy();
    }
  });

  it("loads the new elf and Chaos atlases with both masks", () => {
    const plan = [...buildSpriteLoadPlan({ teamA: "wood_elf", teamB: "dark_elf" }), ...buildSpriteLoadPlan({ teamA: "chaos_chosen", teamB: "chaos_chosen" })];
    expect(plan.map(entry => entry.slug)).toEqual(["wood_elf", "dark_elf", "chaos_chosen"]);
    for (const { manifest } of plan) {
      expect(manifest.primaryMaskUrl).toBeTruthy();
      expect(manifest.secondaryMaskUrl).toBeTruthy();
    }
  });

  it("loads the Lizardmen and Undead packs with three layers each and deduplicates a mirror match", () => {
    const plan = buildSpriteLoadPlan({ teamA: "lizardmen", teamB: "undead" });
    expect(plan.map(entry => entry.slug)).toEqual(["lizardmen", "undead"]);
    for (const { manifest } of plan) {
      expect(manifest.primaryMaskUrl).toBeTruthy();
      expect(manifest.secondaryMaskUrl).toBeTruthy();
    }
    expect(buildSpriteLoadPlan({ teamA: "undead", teamB: "undead" })).toHaveLength(1);
  });

  it("loads the Orc and Dwarf packs with three layers each and deduplicates a mirror match", () => {
    const plan = buildSpriteLoadPlan({ teamA: "orc", teamB: "dwarf" });
    expect(plan.map(entry => entry.slug)).toEqual(["orc", "dwarf"]);
    for (const { manifest } of plan) {
      expect(manifest.primaryMaskUrl).toBeTruthy();
      expect(manifest.secondaryMaskUrl).toBeTruthy();
    }
    expect(buildSpriteLoadPlan({ teamA: "orc", teamB: "orc" })).toHaveLength(1);
  });

  it("loads the Skaven and Goblin packs and deduplicates a mirror match", () => {
    expect(buildSpriteLoadPlan({ teamA: "skaven", teamB: "goblin" }).map(entry => entry.slug)).toEqual(["skaven", "goblin"]);
    expect(buildSpriteLoadPlan({ teamA: "goblin", teamB: "goblin" })).toHaveLength(1);
  });

  it("includes only rosters that have registered sprite manifests", () => {
    const slugA = TEST_SLUGS[0];
    const manifest = registerFakeSprite(slugA);

    const plan = buildSpriteLoadPlan({ teamA: slugA, teamB: "unknown_roster" });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toEqual({ slug: slugA, manifest });
  });

  it("includes both teams when both have registered sprites", () => {
    const [slugA, slugB] = TEST_SLUGS;
    registerFakeSprite(slugA);
    registerFakeSprite(slugB);

    const plan = buildSpriteLoadPlan({ teamA: slugA, teamB: slugB });
    expect(plan).toHaveLength(2);
    expect(plan.map((p) => p.slug).sort()).toEqual(
      [slugA, slugB].sort(),
    );
  });

  it("deduplicates when both teams use the same roster slug", () => {
    const slug = TEST_SLUGS[0];
    registerFakeSprite(slug);

    const plan = buildSpriteLoadPlan({ teamA: slug, teamB: slug });
    expect(plan).toHaveLength(1);
    expect(plan[0].slug).toBe(slug);
  });

  it("ignores undefined roster slugs", () => {
    const slug = TEST_SLUGS[0];
    registerFakeSprite(slug);

    const plan = buildSpriteLoadPlan({ teamA: slug });
    expect(plan).toHaveLength(1);
    expect(plan[0].slug).toBe(slug);
  });
});
