import { describe, it, expect } from 'vitest';
import {
  NAF_WORLD_CUP_2027_V3,
  NAF_WORLD_CUP_2027_V3_2 as pack,
  getTournamentRuleset,
  maxTwoSkillPlayersWithStars,
  tournamentStarPlayerSppTax,
  tournamentSkillCost,
} from './tournament-rulesets';
import { TEAM_ROSTERS_BY_RULESET } from './positions';
import { STAR_PLAYERS } from './star-players';

describe('NAF World Cup 2027 V3.2', () => {
  it('est un règlement distinct, compatible season_3 / bb11', () => {
    expect(getTournamentRuleset(pack.slug)).toBe(pack);
    expect(getTournamentRuleset(NAF_WORLD_CUP_2027_V3.slug)).toBe(NAF_WORLD_CUP_2027_V3);
    expect(pack).toMatchObject({
      version: 'V3.2',
      edition: 'season_3',
      format: 'bb11',
      resurrection: true,
      minRegularPlayersBeforeStars: 11,
    });
    expect(NAF_WORLD_CUP_2027_V3.rosterRules.night_goblin).toBeUndefined();
  });

  const tiers = [
    [1100, 44, ['amazon', 'dark_elf', 'high_elf', 'old_world_alliance', 'wood_elf']],
    [1100, 52, ['human', 'orc', 'skaven', 'undead', 'underworld']],
    [1100, 60, ['nurgle']],
    [1100, 66, ['snotling']],
    [1140, 44, ['lizardmen']],
    [1140, 52, ['elven_union']],
    [1140, 60, ['bretonnian', 'night_goblin', 'tomb_kings']],
    [1140, 66, ['chaos_chosen', 'imperial_nobility']],
    [1160, 52, ['necromantic_horror', 'slann']],
    [1160, 66, ['dwarf']],
    [1160, 72, ['chaos_renegade']],
    [1180, 60, ['norse']],
    [1180, 66, ['gnome']],
    [1180, 72, ['black_orc', 'goblin', 'halfling']],
    [1200, 52, ['vampire']],
    [1200, 66, ['chaos_dwarf', 'khorne']],
    [1200, 72, ['ogre']],
  ] as const;

  it('reproduit toutes les cases du tableau p.2, y compris les Gobelins de la Nuit', () => {
    const expected = Object.fromEntries(
      tiers.flatMap(([goldBudget, sppBudget, slugs]) =>
        slugs.map(
          slug =>
            [
              slug,
              {
                goldBudget,
                sppBudget,
                skillStacking: sppBudget >= 60 ? 'two_players' : 'one_player',
                starPlayersAllowed: sppBudget >= 60,
              },
            ] as const
        )
      )
    );
    expect(pack.rosterRules).toEqual(expected);
    expect(Object.keys(expected).sort()).toEqual(
      Object.keys(TEAM_ROSTERS_BY_RULESET.season_3).sort()
    );
  });

  it('applique la liste exacte des Stars bannies p.4, sans les trois réautorisées', () => {
    expect([...pack.bannedStarPlayers].sort()).toEqual(
      [
        'anqi_panqi',
        'boa_konssstriktr',
        'dribl',
        'drull',
        'estelle_la_veneaux',
        'glotl_stop',
        'grak',
        'crumbleberry',
        'griff_oberwald',
        'hakflem_skuttlespike',
        'hthark_the_unstoppable',
        'ivar_eriksson',
        'jordell_freshbreeze',
        'maple_highgrove',
        'skitter_stab_stab',
        'skorg_snowpelt',
      ].sort()
    );
    for (const slug of pack.bannedStarPlayers) expect(STAR_PLAYERS[slug]).toBeDefined();
    for (const slug of ['deeproot_strongbranch', 'morg_n_thorg', 'ripper_bolgrot']) {
      expect(NAF_WORLD_CUP_2027_V3.bannedStarPlayers).toContain(slug);
      expect(pack.bannedStarPlayers).not.toContain(slug);
    }
  });

  it('maintient les coûts, les taxes, les cumuls, les coups de pouce et les points', () => {
    expect(tournamentSkillCost(pack, 0, 'primary', 'block', new Set(['block']))).toBe(8);
    expect(tournamentSkillCost(pack, 1, 'secondary')).toBe(12);
    expect([0, 200, 201, 300, 301].map(cost => tournamentStarPlayerSppTax(pack, cost))).toEqual([
      0, 18, 24, 24, 32,
    ]);
    expect(
      [0, 1, 2].map(stars =>
        maxTwoSkillPlayersWithStars(pack, pack.rosterRules.night_goblin, stars)
      )
    ).toEqual([2, 1, 0]);
    expect(pack.allowedInducements).toEqual(NAF_WORLD_CUP_2027_V3.allowedInducements);
    expect(pack.scoring).toEqual({ win: 5, draw: 2, loss: 0, concession: -5 });
  });
});
