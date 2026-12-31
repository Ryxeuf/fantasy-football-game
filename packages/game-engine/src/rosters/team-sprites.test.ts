import { describe, it, expect } from 'vitest';
import {
  TEAM_SPRITE_MANIFESTS,
  getTeamSpriteManifest,
  hasTeamSprite,
  isTeamSpriteManifest,
  TABLETOP_MINIATURE_ROSTERS,
  getTabletopMiniatureRoles,
  resolveTabletopMiniatureFrame,
  type TeamSpriteManifest,
} from './team-sprites';
import { ROSTER_COLORS, getTeamColors } from './team-colors';
import { getTeamPositions, RULESETS } from './positions';
import { SEASON_THREE_ROSTERS } from './season3-rosters';
import { readFileSync } from 'node:fs';

describe('Regle: team-sprites (H.6 sprite sheets - sub-task 4)', () => {
  describe('TeamSpriteManifest shape', () => {
    it('accepts a minimal manifest (atlas + frames) via structural typing', () => {
      const manifest: TeamSpriteManifest = {
        atlasUrl: '/images/team-sprites/skaven.png',
        frames: {
          idle: { x: 0, y: 0, w: 32, h: 32 },
          down: { x: 32, y: 0, w: 32, h: 32 },
        },
      };
      expect(manifest.atlasUrl).toBe('/images/team-sprites/skaven.png');
      expect(manifest.frames.idle.w).toBe(32);
    });

    it('accepts an optional tint override', () => {
      const manifest: TeamSpriteManifest = {
        atlasUrl: '/images/team-sprites/dwarf.png',
        frames: { idle: { x: 0, y: 0, w: 32, h: 32 } },
        tint: 0xabcdef,
      };
      expect(manifest.tint).toBe(0xabcdef);
    });
  });

  describe('TEAM_SPRITE_MANIFESTS registry', () => {
    it('is a plain object (even if empty for now)', () => {
      expect(typeof TEAM_SPRITE_MANIFESTS).toBe('object');
      expect(TEAM_SPRITE_MANIFESTS).not.toBeNull();
    });

    it('every entry must be a structurally valid TeamSpriteManifest', () => {
      for (const [slug, manifest] of Object.entries(TEAM_SPRITE_MANIFESTS)) {
        expect(isTeamSpriteManifest(manifest), `${slug} manifest shape`).toBe(true);
      }
    });

    it('every entry key should correspond to a known roster color slug', () => {
      // Shipping a sprite for a roster that has no canonical colors would be a
      // consistency bug: the fallback tint would point to DEFAULT_TEAM_COLORS.
      for (const slug of Object.keys(TEAM_SPRITE_MANIFESTS)) {
        expect(ROSTER_COLORS[slug], `sprite for unknown roster "${slug}"`).toBeDefined();
      }
    });
  });

  describe('getTeamSpriteManifest()', () => {
    it('returns null when rosterSlug is undefined', () => {
      expect(getTeamSpriteManifest(undefined)).toBeNull();
    });

    it('returns null when rosterSlug is empty string', () => {
      expect(getTeamSpriteManifest('')).toBeNull();
    });

    it('returns null for an unknown roster slug', () => {
      expect(getTeamSpriteManifest('not_a_real_roster_zzz')).toBeNull();
    });

    it('returns the canonical manifest for a known registered slug', () => {
      // Register a temporary sprite for the sake of the test by monkey-patching
      // the read-only map at runtime. We restore it immediately after.
      const testSlug = '__test_sprite__';
      const fakeManifest: TeamSpriteManifest = {
        atlasUrl: '/images/team-sprites/test.png',
        frames: { idle: { x: 0, y: 0, w: 16, h: 16 } },
      };
      (TEAM_SPRITE_MANIFESTS as Record<string, TeamSpriteManifest>)[testSlug] =
        fakeManifest;
      try {
        expect(getTeamSpriteManifest(testSlug)).toEqual(fakeManifest);
      } finally {
        delete (TEAM_SPRITE_MANIFESTS as Record<string, TeamSpriteManifest>)[
          testSlug
        ];
      }
    });
  });

  describe('hasTeamSprite()', () => {
    it('returns false when rosterSlug is undefined', () => {
      expect(hasTeamSprite(undefined)).toBe(false);
    });

    it('returns false for an unknown roster slug', () => {
      expect(hasTeamSprite('not_a_real_roster_zzz')).toBe(false);
    });

    it('returns true when a manifest is registered for the slug', () => {
      const testSlug = '__test_sprite_has__';
      (TEAM_SPRITE_MANIFESTS as Record<string, TeamSpriteManifest>)[testSlug] = {
        atlasUrl: '/a.png',
        frames: { idle: { x: 0, y: 0, w: 1, h: 1 } },
      };
      try {
        expect(hasTeamSprite(testSlug)).toBe(true);
      } finally {
        delete (TEAM_SPRITE_MANIFESTS as Record<string, TeamSpriteManifest>)[
          testSlug
        ];
      }
    });

    it('covers every season-three roster with a layered pack', () => {
      expect([...TABLETOP_MINIATURE_ROSTERS].sort()).toEqual(Object.keys(SEASON_THREE_ROSTERS).sort());
      expect(getTeamSpriteManifest('human')?.primaryMaskUrl).toContain('human-primary');
      expect(getTeamSpriteManifest('human')?.secondaryMaskUrl).toContain('human-secondary');
      for (const slug of Object.keys(ROSTER_COLORS)) {
        expect(hasTeamSprite(slug)).toBe(TABLETOP_MINIATURE_ROSTERS.some(pack => pack === slug));
      }
    });
  });

  describe('isTeamSpriteManifest() type guard', () => {
    it('accepts a well-formed manifest', () => {
      expect(
        isTeamSpriteManifest({
          atlasUrl: '/a.png',
          frames: { idle: { x: 0, y: 0, w: 8, h: 8 } },
        }),
      ).toBe(true);
    });

    it('rejects null / undefined / primitives', () => {
      expect(isTeamSpriteManifest(null)).toBe(false);
      expect(isTeamSpriteManifest(undefined)).toBe(false);
      expect(isTeamSpriteManifest('a string')).toBe(false);
      expect(isTeamSpriteManifest(42)).toBe(false);
    });

    it('rejects objects missing atlasUrl', () => {
      expect(
        isTeamSpriteManifest({ frames: { idle: { x: 0, y: 0, w: 1, h: 1 } } }),
      ).toBe(false);
    });

    it('rejects objects missing frames map', () => {
      expect(isTeamSpriteManifest({ atlasUrl: '/a.png' })).toBe(false);
    });

    it('rejects manifests with a malformed frame entry', () => {
      expect(
        isTeamSpriteManifest({
          atlasUrl: '/a.png',
          frames: { idle: { x: 0, y: 0, w: 'not a number', h: 32 } },
        }),
      ).toBe(false);
    });
  });

  describe('integration with team-colors (fallback invariant)', () => {
    it('every roster that has colors can still be rendered (even without a sprite)', () => {
      // End-to-end fallback invariant: for any known roster, even with no
      // sprite registered, the renderer has enough information to fall back
      // to the circle+tint path via getTeamColors.
      for (const slug of Object.keys(ROSTER_COLORS)) {
        const colors = getTeamColors(slug);
        const sprite = getTeamSpriteManifest(slug);
        // Either a sprite exists, or colors are non-null so we can fall back.
        expect(sprite !== null || typeof colors.primary === 'number').toBe(true);
      }
    });
  });
});

describe("tabletop roster packs", () => {
  it.each(TABLETOP_MINIATURE_ROSTERS)("maps every %s position in both rulesets by slug and display name", roster => {
    const roles = getTabletopMiniatureRoles(roster);
    expect(roles).toHaveLength({ human: 6, skaven: 5, goblin: 8, orc: 6, dwarf: 5, lizardmen: 4, undead: 5, wood_elf: 5, dark_elf: 5, chaos_chosen: 5, amazon: 4, necromantic_horror: 5, halfling: 4, tomb_kings: 4, vampire: 5, nurgle: 4, black_orc: 3, high_elf: 4, ogre: 3, chaos_dwarf: 6, imperial_nobility: 5, bretonnian: 4, old_world_alliance: 11, underworld: 8, gnome: 7, khorne: 5, norse: 8, chaos_renegade: 10, slann: 4, snotling: 6, elven_union: 4, night_goblin: 6 }[roster]);
    for (const ruleset of RULESETS) {
      for (const position of getTeamPositions(roster, ruleset)) {
        const frame = resolveTabletopMiniatureFrame(roster, position.slug);
        expect(frame, `${ruleset} ${position.slug}`).toBeDefined();
        expect(resolveTabletopMiniatureFrame(roster, position.displayName)).toBe(frame);
        expect(getTeamSpriteManifest(roster)?.frames[frame!]).toBeDefined();
      }
    }
    expect(resolveTabletopMiniatureFrame(roster, "Star Player")).toBeUndefined();
    expect(resolveTabletopMiniatureFrame(roster, "unknown")).toBeUndefined();
  });

  it("appends the human Halfling without moving the original five frames", () => {
    const manifest = getTeamSpriteManifest("human")!;
    for (const name of ["human_halfling_hopeful", "human_aspirant_halfling", "Halfling Hopeful", "Aspirant Halfling"]) {
      expect(resolveTabletopMiniatureFrame("human", name)).toBe("halfling_hopeful");
    }
    expect(manifest.frames.halfling_hopeful).toEqual({ x: 800, y: 0, w: 160, h: 160 });
    expect(manifest.frames.ogre).toEqual({ x: 640, y: 0, w: 160, h: 160 });
    expect(resolveTabletopMiniatureFrame("human", "Halfling Star Player")).toBeUndefined();
  });

  it.each(TABLETOP_MINIATURE_ROSTERS)("ships a complete three-layer %s atlas", roster => {
    const manifest = getTeamSpriteManifest(roster)!;
    const roles = getTabletopMiniatureRoles(roster);
    for (const [i, role] of roles.entries()) {
      expect(manifest.frames[role.frame]).toEqual({ x: i * 160, y: 0, w: 160, h: 160 });
    }
    for (const url of [manifest.atlasUrl, manifest.primaryMaskUrl!, manifest.secondaryMaskUrl!]) {
      const file = readFileSync(new URL("../../../../apps/web/public" + url, import.meta.url));
      expect(file.toString("ascii", 0, 4)).toBe("RIFF");
      expect(file.toString("ascii", 8, 12)).toBe("WEBP");
      // The lossless WebP VP8L header encodes dimensions as 14-bit values.
      expect(file.toString("ascii", 12, 16)).toBe("VP8L");
      const bits = file.readUInt32LE(21);
      expect((bits & 0x3fff) + 1).toBe(roles.length * 160);
      expect(((bits >>> 14) & 0x3fff) + 1).toBe(160);
    }
  });
});
