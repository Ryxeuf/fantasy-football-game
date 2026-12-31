/**
 * Original NuffleArena tabletop miniature atlas registry.
 * Layered packs contain a neutral base and two independent tint masks.
 * Unregistered rosters and unknown positions keep the existing token fallback.
 */

/**
 * Rectangular slice inside a sprite atlas, expressed in the atlas's own
 * pixel coordinate system. Width and height must be strictly positive.
 */
export interface SpriteFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Canonical per-roster sprite manifest describing where to fetch the atlas
 * and how to slice it into named frames (idle, down, stunned, carrying, …).
 */
export interface TeamSpriteManifest {
  /** Public URL of the atlas image (relative to the web root). */
  atlasUrl: string;
  /**
   * Map of frame name → rectangle. At minimum, renderers expect an `idle`
   * frame; additional frames (down, stunned, carrying) are optional and
   * will be added as the renderer learns to draw new player states.
   */
  frames: Record<string, SpriteFrame>;
  /**
   * Optional explicit tint applied to the sprite. When omitted, the
   * renderer should use `getTeamColors(rosterSlug).primary` as tint.
   */
  tint?: number;
  /** Optional grayscale overlays, tinted independently of the neutral base. */
  primaryMaskUrl?: string;
  secondaryMaskUrl?: string;
}

/**
 * Roster slug → sprite manifest. Thirty-two roster packs ship layered atlases.
 *
 * Exported as a mutable record to allow the renderer (or tests) to register
 * manifests dynamically, e.g. for storybook fixtures or A/B experiments.
 */
export interface TabletopMiniatureRole {
  readonly frame: string;
  readonly label: string;
  readonly aliases: readonly string[];
}
export const TABLETOP_MINIATURE_ROSTERS = ["human", "skaven", "goblin", "orc", "dwarf", "lizardmen", "undead", "wood_elf", "dark_elf", "chaos_chosen", "amazon", "necromantic_horror", "halfling", "tomb_kings", "vampire", "nurgle", "black_orc", "high_elf", "ogre", "chaos_dwarf", "imperial_nobility", "bretonnian", "old_world_alliance", "underworld", "gnome", "khorne", "norse", "chaos_renegade", "slann", "snotling", "elven_union", "night_goblin"] as const;
type TabletopRoster = typeof TABLETOP_MINIATURE_ROSTERS[number];

/** Ordered to match the horizontal 160px sprite atlas for each roster. */
const TABLETOP_ROLES: Record<TabletopRoster, readonly TabletopMiniatureRole[]> = {
  human: [
    { frame: "lineman", label: "Trois-quart", aliases: ["human_human_lineman", "human_trois_quart", "human_lineman", "Human Linemen", "Human Lineman", "Trois-quart", "Lineman", "Line man"] },
    { frame: "thrower", label: "Lanceur", aliases: ["human_thrower", "human_lanceur", "Thrower", "Lanceur"] },
    { frame: "catcher", label: "Receveur", aliases: ["human_catcher", "human_receveur", "Catcher", "Receveur"] },
    { frame: "blitzer", label: "Blitzer", aliases: ["human_blitzer", "Blitzer"] },
    { frame: "ogre", label: "Ogre", aliases: ["human_ogre", "Ogre"] },
    { frame: "halfling_hopeful", label: "Aspirant Halfling", aliases: ["human_halfling_hopeful", "human_aspirant_halfling", "Halfling Hopeful", "Aspirant Halfling", "Human Halfling Hopeful", "Halfling"] },
  ],
  skaven: [
    { frame: "lineman", label: "Rat des clans", aliases: ["skaven_lineman", "skaven_rat_des_clans_skaven", "Lineman", "Rat des clans Skaven", "Rat des clans", "Skaven Clanrat", "Clanrat"] },
    { frame: "thrower", label: "Lanceur", aliases: ["skaven_thrower", "skaven_lanceur_skaven", "Thrower", "Skaven Thrower", "Lanceur Skaven", "Lanceur"] },
    { frame: "blitzer", label: "Blitzer", aliases: ["skaven_blitzer", "skaven_blitzer_skaven", "Blitzer", "Skaven Blitzer", "Blitzer Skaven"] },
    { frame: "gutter_runner", label: "Coureur d'égouts", aliases: ["skaven_gutter_runner", "skaven_coureur_d_egouts", "Gutter Runner", "Gutter", "Coureur d'Égouts"] },
    { frame: "rat_ogre", label: "Rat Ogre", aliases: ["skaven_rat_ogre", "Rat Ogre", "Ratogre"] },
  ],
  goblin: [
    { frame: "lineman", label: "Trois-quart Gobelin", aliases: ["goblin_lineman", "goblin_gobelin", "Goblin Linemen", "Goblin Lineman", "Goblin", "Gobelin", "Trois-quart Gobelin", "Lineman"] },
    { frame: "bomma", label: "Bomba", aliases: ["goblin_bomma", "goblin_bomba", "Bomma", "Bomba", "Bombardier"] },
    { frame: "looney", label: "Cinglé", aliases: ["goblin_looney", "goblin_cingle", "Looney", "Cinglé"] },
    { frame: "fanatic", label: "Fanatique", aliases: ["goblin_fanatic", "goblin_fanatique", "Fanatic", "Fanatique"] },
    { frame: "pogoer", label: "Échassier à ressort", aliases: ["goblin_pogoer", "goblin_echassier_a_ressort", "Pogoer", "Échassier à ressort"] },
    { frame: "ooligan", label: "Ouligan", aliases: ["goblin_ooligan", "goblin_ouligan", "Ooligan", "'Ooligan", "Ouligan'"] },
    { frame: "doom_diver", label: "Plongeur de la Mort", aliases: ["goblin_doom_diver", "goblin_plongeur_de_la_mort", "Doom Diver", "Plongeur de la Mort"] },
    { frame: "trained_troll", label: "Troll entraîné", aliases: ["goblin_trained_troll", "goblin_troll_entraine", "Trained Troll", "Troll entrainé", "Troll"] },
  ],
  orc: [
    { frame: "lineman", label: "Trois-quart Orque", aliases: ["orc_orc_lineman", "orc_trois_quart_orque", "Orc Linemen", "Orc Lineman", "Trois-quart Orque", "Lineman"] },
    { frame: "goblin", label: "Trois-quart Gobelin", aliases: ["orc_goblin", "orc_trois_quart_gobelin", "Goblin", "Gobelin", "Trois-quart Gobelin"] },
    { frame: "thrower", label: "Lanceur Orque", aliases: ["orc_thrower", "orc_lanceur_orque", "Thrower", "Orc Thrower", "Lanceur Orque", "Lanceur"] },
    { frame: "blitzer", label: "Blitzer Orque", aliases: ["orc_blitzer", "orc_blitzer_orque", "Blitzer", "Orc Blitzer", "Blitzer Orque"] },
    { frame: "big_un_blocker", label: "Bloqueur Kosto", aliases: ["orc_big_un_blocker", "orc_bloqueur_kosto", "Big Un Blocker", "Big 'Un Blocker", "Bloqueur Kosto"] },
    { frame: "troll", label: "Troll", aliases: ["orc_untrained_troll", "orc_troll", "Untrained Troll", "Troll"] },
  ],
  dwarf: [
    { frame: "lineman", label: "Trois-quart Nain", aliases: ["dwarf_blocker_lineman", "dwarf_trois_quart_nain", "Dwarf Blocker Linemen", "Dwarf Blocker Lineman", "Trois-quart Nain", "Lineman"] },
    { frame: "runner", label: "Coureur Nain", aliases: ["dwarf_runner", "dwarf_coureur_nain", "Runner", "Dwarf Runner", "Coureur Nain", "Coureur"] },
    { frame: "troll_slayer", label: "Tueur de Trolls", aliases: ["dwarf_troll_slayer", "dwarf_tueur_de_trolls", "Troll Slayer", "Tueur de Trolls"] },
    { frame: "blitzer", label: "Blitzer Nain", aliases: ["dwarf_blitzer", "dwarf_blitzer_nain", "Blitzer", "Dwarf Blitzer", "Blitzer Nain"] },
    { frame: "deathroller", label: "Roule-Mort", aliases: ["dwarf_deathroller", "dwarf_roule_mort", "Deathroller", "Death Roller", "Roule-Mort"] },
  ],
  lizardmen: [
    { frame: "skink", label: "Trois-quart Skink", aliases: ["lizardmen_skink_runner", "lizardmen_trois_quart_skink", "Skink Runner", "Trois-quart Skink", "Skink"] },
    { frame: "saurus", label: "Bloqueur Saurus", aliases: ["lizardmen_saurus", "lizardmen_bloqueur_saurus", "Saurus", "Saurus Blocker", "Bloqueur Saurus"] },
    { frame: "chameleon_skink", label: "Skink Caméléon", aliases: ["lizardmen_chameleon_skink", "lizardmen_skink_cameleon", "Chameleon Skink", "Skink Caméléon"] },
    { frame: "kroxigor", label: "Kroxigor", aliases: ["lizardmen_kroxigor", "Kroxigor"] },
  ],
  undead: [
    { frame: "skeleton", label: "Trois-quart Squelette", aliases: ["undead_skeleton_lineman", "undead_trois_quart_squelette", "Skeleton Linemen", "Skeleton Lineman", "Trois-quart Squelette", "Skeleton", "Squelette"] },
    { frame: "zombie", label: "Trois-quart Zombie", aliases: ["undead_zombie_lineman", "undead_trois_quart_zombie", "Zombie Linemen", "Zombie Lineman", "Trois-quart Zombie", "Zombie"] },
    { frame: "ghoul", label: "Coureur Goule", aliases: ["undead_ghoul_runner", "undead_coureur_goule", "Ghoul Runner", "Coureur Goule", "Ghoul", "Goule"] },
    { frame: "wight", label: "Blitzer Revenant", aliases: ["undead_wight_blitzer", "undead_blitzer_revenant", "Wight Blitzer", "Blitzer Revenant", "Wight", "Revenant"] },
    { frame: "mummy", label: "Momie", aliases: ["undead_mummy", "undead_momie", "Mummy", "Momie"] },
  ],
  wood_elf: [
    { frame: "lineman", label: "Trois-quart Elfe Sylvain", aliases: ["wood_elf_lineman", "wood_elf_trois_quart_elfe_sylvain", "Lineman", "Trois-quart Elfe Sylvain"] },
    { frame: "thrower", label: "Lanceur Elfe Sylvain", aliases: ["wood_elf_thrower", "wood_elf_lanceur_elfe_sylvain", "Thrower", "Lanceur Elfe Sylvain"] },
    { frame: "catcher", label: "Receveur Elfe Sylvain", aliases: ["wood_elf_catcher", "wood_elf_receveur_elfe_sylvain", "Catcher", "Receveur Elfe Sylvain"] },
    { frame: "wardancer", label: "Danseur de Guerre", aliases: ["wood_elf_wardancer", "wood_elf_danceur_de_guerre", "wood_elf_danseur_de_guerre", "Wardancer", "Danceur de Guerre", "Danseur de Guerre"] },
    { frame: "treeman", label: "Homme-Arbre de la Loren", aliases: ["wood_elf_treeman", "wood_elf_homme_arbre_de_la_loren", "Treeman", "Homme-Arbre de la Loren"] },
  ],
  dark_elf: [
    { frame: "lineman", label: "Trois-quart Elfe Noir", aliases: ["dark_elf_lineman", "dark_elf_trois_quart_elfe_noir", "Dark Elf Linemen", "Dark Elf Lineman", "Trois-quart Elfe Noir", "Lineman"] },
    { frame: "runner", label: "Coureur Elfe Noir", aliases: ["dark_elf_runner", "dark_elf_coureur_elfe_noir", "Runner", "Coureur Elfe Noir"] },
    { frame: "assassin", label: "Assassin Elfe Noir", aliases: ["dark_elf_assassin", "dark_elf_assassin_elfe_noir", "Assassin", "Assassin Elfe Noir"] },
    { frame: "blitzer", label: "Blitzer Elfe Noir", aliases: ["dark_elf_blitzer", "dark_elf_blitzer_elfe_noir", "Blitzer", "Blitzer Elfe Noir"] },
    { frame: "witch_elf", label: "Furie Elfe Noire", aliases: ["dark_elf_witch_elf", "dark_elf_furie_elfe_noire", "Witch Elf", "Furie Elfe Noire"] },
  ],
  chaos_chosen: [
    { frame: "beastman", label: "Trois-quart Homme-bête", aliases: ["chaos_chosen_beastman_runner_lineman", "chaos_chosen_trois_quart_homme_bete", "Beastman Runner Linemen", "Beastman Runner Lineman", "Trois-quart Homme-bête"] },
    { frame: "chosen_blocker", label: "Bloqueur Élu", aliases: ["chaos_chosen_chosen_blocker", "chaos_chosen_bloqueur_elu", "Chosen Blocker", "Bloqueur Élu"] },
    { frame: "chaos_troll", label: "Troll du Chaos", aliases: ["chaos_chosen_chaos_troll", "chaos_chosen_troll_du_chaos", "Chaos Troll", "Troll du Chaos"] },
    { frame: "chaos_ogre", label: "Ogre du Chaos", aliases: ["chaos_chosen_chaos_ogre", "chaos_chosen_ogre_du_chaos", "Chaos Ogre", "Ogre du Chaos"] },
    { frame: "minotaur", label: "Minotaure", aliases: ["chaos_chosen_minotaur", "chaos_chosen_minotaure", "Minotaur", "Minotaure"] },
  ],
  amazon: [
    { frame: "eagle", label: "Guerrière Aigle", aliases: ["amazon_lineman", "amazon_guerriere_aigle", "Trois-Quart Aigle", "Guerrière Aigle"] },
    { frame: "python", label: "Guerrière Python", aliases: ["amazon_thrower", "amazon_guerriere_python", "Lanceuse Pythée", "Guerrière Python"] },
    { frame: "piranha", label: "Guerrière Piranha", aliases: ["amazon_catcher", "amazon_guerriere_piranha", "Receveuse Nymphe", "Guerrière Piranha"] },
    { frame: "leopard", label: "Guerrière Léopard", aliases: ["amazon_blitzer", "amazon_guerriere_jaguar", "Bloqueuse Jaguar", "Guerrière Jaguar", "Guerrière Léopard"] },
  ],
  necromantic_horror: [
    { frame: "zombie", label: "Trois-quart Zombie", aliases: ["necromantic_horror_zombie_lineman", "necromantic_horror_trois_quart_zombie", "Zombie Linemen", "Zombie Lineman", "Trois-quart Zombie", "Zombie"] },
    { frame: "ghoul", label: "Coureur Goule", aliases: ["necromantic_horror_ghoul_runner", "necromantic_horror_coureur_goule", "Ghoul Runner", "Coureur Goule", "Ghoul", "Goule"] },
    { frame: "wraith", label: "Spectre", aliases: ["necromantic_horror_wraith", "necromantic_horror_spectre", "Wraith", "Spectre"] },
    { frame: "flesh_golem", label: "Golem de chair", aliases: ["necromantic_horror_flesh_golem", "necromantic_horror_golem_de_chair", "Flesh Golem", "Golem de chair"] },
    { frame: "werewolf", label: "Loup-Garou", aliases: ["necromantic_horror_werewolf", "necromantic_horror_loup_garou", "Werewolf", "Loup-Garou"] },
  ],
  halfling: [
    { frame: "hopeful", label: "Aspirant Halfling", aliases: ["halfling_hopeful_lineman", "halfling_aspirant_halfling", "Halfling Hopeful Linemen", "Halfling Hopeful Lineman", "Aspirant Halfling"] },
    { frame: "hefty", label: "Balaise Halfling", aliases: ["halfling_hefty", "halfling_balaise_halfling", "Halfling Hefty", "Balaise Halfling"] },
    { frame: "catcher", label: "Receveur Halfling", aliases: ["halfling_catcher", "halfling_receveur_halfling", "Halfling Catcher", "Receveur Halfling"] },
    { frame: "treeman", label: "Homme-Arbre de l'Altern", aliases: ["halfling_altern_forest_treeman", "halfling_homme_arbre_de_l_altern", "Altern Forest Treeman", "Homme-Arbre de l'Altern"] },
  ],
  tomb_kings: [
    { frame: "skeleton", label: "Trois-quart Squelette", aliases: ["tomb_kings_skeleton", "tomb_kings_trois_quart_squelette", "Squelette", "Skeleton", "Trois-quart Squelette"] },
    { frame: "tomb_guardian", label: "Gardien des Tombes", aliases: ["tomb_kings_tomb_guardian", "tomb_kings_gardien_des_tombes", "Tomb Guardian", "Gardien des Tombes"] },
    { frame: "thrower", label: "Lanceur des Rois des Tombes", aliases: ["tomb_kings_thrower", "tomb_kings_lanceur_des_rois_des_tombes", "Lanceur", "Thrower", "Lanceur des Rois des Tombes"] },
    { frame: "blitzer", label: "Blitzer des Rois des Tombes", aliases: ["tomb_kings_blitzer", "tomb_kings_blitzer_des_rois_des_tombes", "Blitzer", "Blitzer des Rois des Tombes"] },
  ],
  vampire: [
    { frame: "thrall", label: "Trois-quart Sbire", aliases: ["vampire_thrall", "vampire_trois_quart_sbire", "Thrall", "Trois-quart Sbire"] },
    { frame: "runner", label: "Coureur Vampire", aliases: ["vampire_coureur_vampire", "Vampire Runner", "Coureur Vampire"] },
    { frame: "blitzer", label: "Blitzer Vampire", aliases: ["vampire_vampire", "vampire_blitzer_vampire", "Vampire", "Vampire Blitzer", "Blitzer Vampire"] },
    { frame: "thrower", label: "Lanceur Vampire", aliases: ["vampire_lanceur_vampire", "Vampire Thrower", "Lanceur Vampire"] },
    { frame: "vargheist", label: "Vargheist", aliases: ["vampire_vargheist", "Vargheist"] },
  ],
  nurgle: [
    { frame: "rotter", label: "Trois-Quart Putrescent", aliases: ["nurgle_rotter_lineman", "nurgle_trois_quart_putrescent", "Rotter Linemen", "Rotter Lineman", "Trois-Quart Putrescent"] },
    { frame: "bloater", label: "Boursoufflé", aliases: ["nurgle_bloater", "nurgle_boursouffle", "Bloater", "Boursoufflé"] },
    { frame: "pestigor", label: "Pestigor", aliases: ["nurgle_pestigor", "Pestigor"] },
    { frame: "rotspawn", label: "Rejeton Putride", aliases: ["nurgle_rotspawn", "nurgle_rejeton_putride", "Rotspawn", "Rejeton Putride"] },
  ],
  black_orc: [
    { frame: "goblin_bruiser", label: "Malabar Gobelin", aliases: ["black_orc_goblin_bruiser_lineman", "black_orc_malabar_gobelin", "Goblin Bruiser Linemen", "Goblin Bruiser Lineman", "Malabar Gobelin"] },
    { frame: "black_orc", label: "Orque Noir", aliases: ["black_orc_black_orc", "black_orc_orque_noir", "Black Orc", "Orque Noir"] },
    { frame: "trained_troll", label: "Troll entraîné", aliases: ["black_orc_trained_troll", "black_orc_troll_entraine", "Trained Troll", "Troll entrainé", "Troll entraîné"] },
  ],
  high_elf: [
    { frame: "lineman", label: "Trois-quart Haut Elfe", aliases: ["high_elf_lineman", "high_elf_trois_quart_haut_elfe", "High Elf Lineman", "Trois-quart Haut Elfe"] },
    { frame: "thrower", label: "Guerrier Phoenix", aliases: ["high_elf_thrower", "high_elf_lanceur_haut_elfe", "High Elf Thrower", "Guerrier Phoenix", "Lanceur Haut Elfe"] },
    { frame: "catcher", label: "Prince Dragon", aliases: ["high_elf_catcher", "high_elf_receveur_haut_elfe", "High Elf Catcher", "Prince Dragon", "Receveur Haut Elfe"] },
    { frame: "blitzer", label: "Lion Blanc", aliases: ["high_elf_blitzer", "high_elf_blitzer_haut_elfe", "High Elf Blitzer", "Lion Blanc", "Blitzer Haut Elfe"] },
  ],
  ogre: [
    { frame: "gnoblar", label: "Trois-Quart Gnoblar", aliases: ["ogre_gnoblar_lineman", "ogre_trois_quart_gnoblar", "Gnoblar Linemen", "Gnoblar Lineman", "Trois-Quart Gnoblar"] },
    { frame: "blocker", label: "Bloqueur Ogre", aliases: ["ogre_blocker", "ogre_bloqueur_ogre", "Ogre Blocker", "Bloqueur Ogre"] },
    { frame: "runt_punter", label: "Botte-nabots Ogre", aliases: ["ogre_runt_punter", "ogre_botte_nabots_ogre", "Ogre Runt Punter", "Botte-nabots Ogre"] },
  ],
  chaos_dwarf: [
    { frame: "hobgoblin", label: "Trois-quart Hobgobelin", aliases: ["chaos_dwarf_hobgoblin_lineman", "chaos_dwarf_trois_quart_hobgobelin", "Hobgoblin Linemen", "Hobgoblin Lineman", "Trois-quart Hobgobelin"] },
    { frame: "blocker", label: "Bloqueur Nain du Chaos", aliases: ["chaos_dwarf_chaos_dwarf_blocker", "chaos_dwarf_bloqueur_nain_du_chaos", "Chaos Dwarf Blocker", "Bloqueur Nain du Chaos"] },
    { frame: "stabba", label: "Surineur sournois", aliases: ["chaos_dwarf_hobgoblin_sneaky_stabba", "chaos_dwarf_surineur_sournois", "Hobgoblin Sneaky Stabba", "Surineur sournois"] },
    { frame: "flamesmith", label: "Forgeflamme", aliases: ["chaos_dwarf_chaos_dwarf_flamesmith", "chaos_dwarf_forgeflamme", "Chaos Dwarf Flamesmith", "Forgeflamme"] },
    { frame: "bull_centaur", label: "Centaure taureau", aliases: ["chaos_dwarf_bull_centaur_blitzer", "chaos_dwarf_centaure_taureau", "Bull Centaur Blitzer", "Centaure taureau"] },
    { frame: "minotaur", label: "Minotaure", aliases: ["chaos_dwarf_renegade_minotaur", "chaos_dwarf_minotaure", "Renegade Minotaur", "Minotaure"] },
  ],
  imperial_nobility: [
    { frame: "retainer", label: "Valet impériale", aliases: ["imperial_nobility_imperial_retainer_lineman", "imperial_nobility_valet_imperiale", "Imperial Retainer Linemen", "Imperial Retainer Lineman", "Valet impériale", "Valet impérial"] },
    { frame: "bodyguard", label: "Garde du corps", aliases: ["imperial_nobility_bodyguard", "imperial_nobility_garde_du_corps", "Bodyguard", "Garde du corps"] },
    { frame: "thrower", label: "Lanceur impérial", aliases: ["imperial_nobility_imperial_thrower", "imperial_nobility_lanceur_imperial", "Imperial Thrower", "Lanceur impérial"] },
    { frame: "blitzer", label: "Blitzer Noble", aliases: ["imperial_nobility_noble_blitzer", "imperial_nobility_blitzer_noble", "Noble Blitzer", "Blitzer Noble"] },
    { frame: "ogre", label: "Ogre", aliases: ["imperial_nobility_ogre", "Ogre"] },
  ],
  bretonnian: [
    { frame: "squire", label: "Écuyer Bretonnien", aliases: ["bretonnian_ecuyer", "Écuyer Bretonnien", "Squire"] },
    { frame: "thrower", label: "Lanceur Chevalier Bretonnien", aliases: ["bretonnian_lanceur_chevalier", "Lanceur Chevalier Bretonnien", "Knight Thrower"] },
    { frame: "catcher", label: "Receveur Chevalier Bretonnien", aliases: ["bretonnian_receveur_chevalier", "Receveur Chevalier Bretonnien", "Knight Catcher"] },
    { frame: "grail_knight", label: "Chevalier du Graal", aliases: ["bretonnian_chevalier_du_graal", "Chevalier du Graal", "Grail Knight"] },
  ],
  old_world_alliance: [
    { frame: "human_lineman", label: "Trois-Quart Humain", aliases: ["old_world_alliance_trois_quart_humain", "Trois-Quart Humain", "old_world_alliance_old_world_human_lineman", "Old World Human Linemen", "Old World Human Lineman", "Human Lineman"] },
    { frame: "halfling", label: "Aspirant Halfling", aliases: ["old_world_alliance_aspirant_halfling", "Aspirant Halfling", "old_world_alliance_old_world_halfling_hopeful", "Old World Halfling Hopeful", "Halfling Hopeful"] },
    { frame: "dwarf_blocker", label: "Trois-Quart Nain", aliases: ["old_world_alliance_trois_quart_nain", "Trois-Quart Nain", "old_world_alliance_old_world_dwarf_blocker", "Old World Dwarf Blocker", "Dwarf Blocker"] },
    { frame: "human_thrower", label: "Lanceur Humain", aliases: ["old_world_alliance_lanceur_humain", "Lanceur Humain", "old_world_alliance_old_world_human_thrower", "Old World Human Thrower", "Human Thrower"] },
    { frame: "human_catcher", label: "Receveur Humain", aliases: ["old_world_alliance_receveur_humain", "Receveur Humain", "old_world_alliance_old_world_human_catcher", "Old World Human Catcher", "Human Catcher"] },
    { frame: "dwarf_runner", label: "Coureur Nain", aliases: ["old_world_alliance_coureur_nain", "Coureur Nain", "old_world_alliance_old_world_dwarf_runner", "Old World Dwarf Runner", "Dwarf Runner"] },
    { frame: "human_blitzer", label: "Blitzer Humain", aliases: ["old_world_alliance_blitzer_humain", "Blitzer Humain", "old_world_alliance_old_world_human_blitzer", "Old World Human Blitzer", "Human Blitzer"] },
    { frame: "dwarf_slayer", label: "Tueur de Trolls Nain", aliases: ["old_world_alliance_tueur_de_trolls_nain", "Tueur de Trolls Nain", "old_world_alliance_old_world_dwarf_troll_slayer", "Old World Dwarf Troll Slayer", "Troll Slayer"] },
    { frame: "dwarf_blitzer", label: "Blitzer Nain", aliases: ["old_world_alliance_blitzer_nain", "Blitzer Nain", "old_world_alliance_old_world_dwarf_blitzer", "Old World Dwarf Blitzer", "Dwarf Blitzer"] },
    { frame: "treeman", label: "Homme-arbre", aliases: ["old_world_alliance_homme_arbre", "Homme-arbre *", "old_world_alliance_altern_forest_treeman", "Altern Forest Treeman", "Treeman"] },
    { frame: "ogre", label: "Ogre", aliases: ["old_world_alliance_ogre", "Ogre *", "Ogre"] },
  ],
  underworld: [
    { frame: "goblin", label: "Trois-quart Gobelin", aliases: ["underworld_gobelin_des_bas_fond", "Trois-quart Gobelin", "underworld_underworld_goblin_lineman", "Underworld Goblin Linemen", "Underworld Goblin Lineman", "Underworld Goblin"] },
    { frame: "snotling", label: "Trois-quart Snotling", aliases: ["underworld_snotling_des_bas_fond", "Trois-quart Snotling", "underworld_underworld_snotling", "Underworld Snotling"] },
    { frame: "clanrat", label: "Skaven du Clan du Rat", aliases: ["underworld_skaven_du_clan_du_rat", "Skaven du Clan du Rat", "underworld_skaven_clanrat", "Skaven Clanrat"] },
    { frame: "thrower", label: "Lanceur Skaven", aliases: ["underworld_lanceur_skaven", "Lanceur Skaven", "underworld_skaven_thrower", "Skaven Thrower"] },
    { frame: "gutter_runner", label: "Coureur d'égout", aliases: ["underworld_coureur_d_egout", "Coureur d'égout", "underworld_gutter_runner", "Gutter Runner"] },
    { frame: "blitzer", label: "Blitzer Skaven", aliases: ["underworld_blitzer_skaven", "Blitzer Skaven", "underworld_skaven_blitzer", "Skaven Blitzer"] },
    { frame: "troll", label: "Troll", aliases: ["underworld_troll", "Troll *", "underworld_underworld_troll", "Underworld Troll", "Troll"] },
    { frame: "rat_ogre", label: "Rat-ogre", aliases: ["underworld_rat_ogre", "Rat-ogre *", "underworld_mutant_rat_ogre", "Mutant Rat Ogre", "Rat Ogre"] },
  ],
  gnome: [
    { frame: "lineman", label: "Trois-quart Gnome", aliases: ["gnome_trois_quart_gnome", "Trois-quart Gnome", "gnome_lineman", "Trois-Quart Coureur", "Gnome Lineman"] },
    { frame: "illusionist", label: "Gnome Illusioniste", aliases: ["gnome_gnome_illusioniste", "Gnome Illusioniste", "Gnome Illusionist"] },
    { frame: "fox", label: "Renard Sylvestre", aliases: ["gnome_renard_sylvestre", "Renard Sylvestre", "Woodland Fox"] },
    { frame: "beastmaster", label: "Belluaire Gnome", aliases: ["gnome_belluaire_gnome", "Belluaire Gnome", "gnome_beastmaster", "Maître des bêtes Gnomes", "Gnome Beastmaster"] },
    { frame: "treeman", label: "Homme-Arbre", aliases: ["gnome_homme_arbre", "Homme-Arbre", "gnome_treeman", "Treeman"] },
    { frame: "piston", label: "Gnome avec pilonneuse (S2)", aliases: ["gnome_gnome_with_piston", "Gnome avec pilonneuse", "Gnome avec pilonneuse (S2)"] },
    { frame: "dynamite", label: "Lanceur de Dynamite (S2)", aliases: ["gnome_dynamite_thrower", "Lanceur de Dynamite", "Lanceur de Dynamite (S2)"] },
  ],
  khorne: [
    { frame: "marauder", label: "Marauder Sanglant", aliases: ["khorne_marauder_sanglant", "Marauder Sanglant", "khorne_marauder", "Marauder", "Bloodborn Marauder"] },
    { frame: "bloodseeker", label: "Rabatteur Sanglant", aliases: ["khorne_rabatteur_sanglant", "Rabatteur Sanglant", "Bloodseeker"] },
    { frame: "khorngor", label: "Khorngor", aliases: ["khorne_khorngor", "Khorngor"] },
    { frame: "bloodspawn", label: "Rejeton Sanglant", aliases: ["khorne_rejeton_sanglant", "Rejeton Sanglant", "khorne_bloodspawn", "Bloodspawn"] },
    { frame: "bloodletter", label: "Bloodletter (S2)", aliases: ["khorne_bloodletter", "Bloodletter", "Bloodletter (S2)"] },
  ],
  norse: [
    { frame: "lineman", label: "Pillard Nordique", aliases: ["norse_trois_quart", "Pillard Nordique", "norse_lineman", "Ligne-Quart", "Norse Lineman"] },
    { frame: "boar", label: "Sanglier de Secours", aliases: ["norse_sanglier_a_biere", "Sanglier de Secours", "Beer Boar"] },
    { frame: "berserker", label: "Berzerker Nordique", aliases: ["norse_berzerker", "Berzerker Nordique", "Berserker"] },
    { frame: "valkyrie", label: "Valkyrie", aliases: ["norse_valkyrie", "Valkyrie"] },
    { frame: "ulfwerener", label: "Ulfwerener", aliases: ["norse_ulfwerener", "Ulfwerener", "norse_ulfwernar", "Ulfwernar"] },
    { frame: "yhetee", label: "Yéti", aliases: ["norse_yeti", "Yéti", "norse_yhetee", "Yhetee"] },
    { frame: "runner", label: "Coureur à bâton (S2)", aliases: ["norse_runner", "Coureur à bâton", "Coureur à bâton (S2)"] },
    { frame: "thrower", label: "Lanceur (S2)", aliases: ["norse_thrower", "Lanceur", "Lanceur (S2)"] },
  ],
  chaos_renegade: [
    { frame: "human_lineman", label: "Trois-Quart Humain Renégat", aliases: ["chaos_renegade_trois_quart_humain_renegat", "Trois-Quart Humain Renégat", "chaos_renegade_human_lineman", "Renegade Human Linemen", "Renegade Human Lineman"] },
    { frame: "goblin", label: "Gobelin Renégat", aliases: ["chaos_renegade_gobelin_renegat", "Gobelin Renégat", "chaos_renegade_goblin", "Renegade Goblin"] },
    { frame: "orc", label: "Orque Renégat", aliases: ["chaos_renegade_orque_renegat", "Orque Renégat", "chaos_renegade_orc", "Renegade Orc"] },
    { frame: "skaven", label: "Skaven Renégat", aliases: ["chaos_renegade_skaven_renegat", "Skaven Renégat", "chaos_renegade_skaven", "Renegade Skaven"] },
    { frame: "dark_elf", label: "Elf noir Renégat", aliases: ["chaos_renegade_elf_noir_renegat", "Elf noir Renégat", "chaos_renegade_dark_elf", "Renegade Dark Elf"] },
    { frame: "thrower", label: "Lanceur Humain Renégat", aliases: ["chaos_renegade_lanceur_humain_renegat", "Lanceur Humain Renégat", "chaos_renegade_human_thrower", "Renegade Human Thrower"] },
    { frame: "troll", label: "Troll Renégat", aliases: ["chaos_renegade_troll_renegat", "Troll Renégat", "chaos_renegade_troll", "Renegade Troll"] },
    { frame: "ogre", label: "Ogre Renégat", aliases: ["chaos_renegade_ogre_renegat", "Ogre Renégat", "chaos_renegade_ogre", "Renegade Ogre"] },
    { frame: "minotaur", label: "Minotaure Renégat", aliases: ["chaos_renegade_minotaure_renegat", "Minotaure Renégat", "chaos_renegade_minotaur", "Renegade Minotaur"] },
    { frame: "rat_ogre", label: "Rat Ogre Renégat", aliases: ["chaos_renegade_rat_ogre_renegat", "Rat Ogre Renégat", "chaos_renegade_rat_ogre", "Renegade Rat Ogre"] },
  ],
  slann: [
    { frame: "lineman", label: "Trois-quart Slann", aliases: ["slann_trois_quart", "Trois-quart Slann", "slann_lineman", "Lineman", "Slann Lineman"] },
    { frame: "catcher", label: "Receveur Slann", aliases: ["slann_receveur", "Receveur Slann", "slann_catcher", "Catcher", "Slann Catcher"] },
    { frame: "blitzer", label: "Blitzer Slann", aliases: ["slann_blitzer", "Blitzer Slann", "Blitzer", "Slann Blitzer"] },
    { frame: "kroxigor", label: "Kroxigor", aliases: ["slann_kroxigor", "Kroxigor"] },
  ],
  snotling: [
    { frame: "lineman", label: "Trois-quart Snotling", aliases: ["snotling_trois_quart_snotling", "Trois-quart Snotling", "snotling_snotling_lineman", "Snotling", "Snotling Lineman"] },
    { frame: "stilty_runner", label: "Échassier", aliases: ["snotling_echassier", "Échassier", "snotling_stilty_runna", "Milky Snotling", "Stilty Runna"] },
    { frame: "fun_hoppa", label: "R'bondisseur", aliases: ["snotling_r_bondisseur", "R'bondisseur", "snotling_fun_hoppa", "Fan Happa", "Fun Hoppa"] },
    { frame: "fungus_flinga", label: "Lance-champis", aliases: ["snotling_lance_champis", "Lance-champis", "snotling_fungus_flinga", "Fungus Flinga"] },
    { frame: "pump_wagon", label: "Chariot à Pompe", aliases: ["snotling_chariot_a_pompe", "Chariot à Pompe", "snotling_pump_wagon", "Pump Wagon"] },
    { frame: "troll", label: "Troll entrainé", aliases: ["snotling_troll_entraine", "Troll entrainé", "snotling_trained_troll", "Trained Troll"] },
  ],
  elven_union: [
    { frame: "lineman", label: "Trois-quart Elfe", aliases: ["elven_union_trois_quart_elfe", "Trois-quart Elfe", "elven_union_lineman", "Linemen", "Elven Union Lineman", "Elf Lineman"] },
    { frame: "thrower", label: "Lanceur Elfe", aliases: ["elven_union_lanceur_elfe", "Lanceur Elfe", "elven_union_thrower", "Thrower", "Elf Thrower"] },
    { frame: "catcher", label: "Receveur Elfe", aliases: ["elven_union_receveur_elfe", "Receveur Elfe", "elven_union_catcher", "Catcher", "Elf Catcher"] },
    { frame: "blitzer", label: "Blitzer Elfe", aliases: ["elven_union_blitzer_elfe", "Blitzer Elfe", "elven_union_blitzer", "Blitzer", "Elf Blitzer"] },
  ],
  night_goblin: [
    { frame: "lineman", label: "Trois-quart Gobelin de la Nuit", aliases: ["night_goblin_trois_quart_gobelin_de_la_nuit", "Trois-quart Gobelin de la Nuit", "Night Goblin Lineman"] },
    { frame: "herder", label: "Gardien de Squigs", aliases: ["night_goblin_gardien_de_squigs", "Gardien de Squigs", "Squig Herder"] },
    { frame: "rider", label: "Chevaucheur de Squig", aliases: ["night_goblin_chevaucheur_de_squig", "Chevaucheur de Squig", "Squig Rider", "Squig Hopper"] },
    { frame: "tamer", label: "Dompteur de Squig", aliases: ["night_goblin_dompteur_de_squig", "Dompteur de Squig", "Squig Tamer", "Squig Wrangler"] },
    { frame: "cave_squig", label: "Squig des Cavernes", aliases: ["night_goblin_squig_des_cavernes", "Squig des Cavernes", "Cave Squig"] },
    { frame: "troll", label: "Troll entrainé", aliases: ["night_goblin_troll_entraine", "Troll entrainé", "Trained Troll"] },
  ],
};

export function isTabletopMiniatureRoster(rosterSlug: string | null | undefined): rosterSlug is TabletopRoster {
  return TABLETOP_MINIATURE_ROSTERS.some(slug => slug === rosterSlug);
}

export function getTabletopMiniatureRoles(rosterSlug: string | null | undefined): readonly TabletopMiniatureRole[] {
  return isTabletopMiniatureRoster(rosterSlug) ? TABLETOP_ROLES[rosterSlug] : [];
}

function normalizePosition(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Match a known roster position only; star players and unknown positions retain the token fallback. */
export function resolveTabletopMiniatureFrame(rosterSlug: string | undefined, position: string): string | undefined {
  const name = normalizePosition(position);
  return getTabletopMiniatureRoles(rosterSlug).find(role =>
    role.aliases.some(alias => normalizePosition(alias) === name),
  )?.frame;
}

export const TEAM_SPRITE_MANIFESTS: Record<string, TeamSpriteManifest> = Object.fromEntries(
  TABLETOP_MINIATURE_ROSTERS.map(slug => {
    const roles = TABLETOP_ROLES[slug];
    const frames = Object.fromEntries(roles.map((role, i) => [role.frame, { x: i * 160, y: 0, w: 160, h: 160 }]));
    // Invalidate cached atlases and tint masks together when the artwork changes.
    const revision = slug === "human" || slug === "skaven" ? "?v=2" : "";
    return [slug, {
      atlasUrl: `/images/team-sprites/${slug}-base.webp${revision}`,
      primaryMaskUrl: `/images/team-sprites/${slug}-primary.webp${revision}`,
      secondaryMaskUrl: `/images/team-sprites/${slug}-secondary.webp${revision}`,
      frames: { ...frames, idle: frames[roles[0].frame] },
    }];
  }),
);

/**
 * Structural type guard for {@link TeamSpriteManifest}. Accepts any value
 * and returns `true` only if it has the expected `atlasUrl`, `frames` map,
 * and numeric rectangles on every declared frame.
 *
 * Use this at system boundaries (JSON imports, server responses, user
 * overrides) before trusting a manifest.
 */
export function isTeamSpriteManifest(value: unknown): value is TeamSpriteManifest {
  if (value === null || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.atlasUrl !== 'string' || candidate.atlasUrl.length === 0) {
    return false;
  }
  const frames = candidate.frames;
  if (frames === null || typeof frames !== 'object') return false;
  for (const frame of Object.values(frames as Record<string, unknown>)) {
    if (frame === null || typeof frame !== 'object') return false;
    const rect = frame as Record<string, unknown>;
    if (
      typeof rect.x !== 'number' ||
      typeof rect.y !== 'number' ||
      typeof rect.w !== 'number' ||
      typeof rect.h !== 'number'
    ) {
      return false;
    }
  }
  if (candidate.tint !== undefined && typeof candidate.tint !== 'number') {
    return false;
  }
  for (const key of ['primaryMaskUrl', 'secondaryMaskUrl']) {
    if (candidate[key] !== undefined && (typeof candidate[key] !== 'string' || !candidate[key])) return false;
  }
  return true;
}

/**
 * Resolve the sprite manifest for a given roster slug.
 *
 * Returns `null` (not `undefined`) for any unknown or missing slug so callers
 * can easily distinguish "no sprite available, fall back" from "value not
 * provided". This is important for the renderer fallback invariant: any
 * roster without a manifest MUST fall back to the circle Graphics path.
 */
export function getTeamSpriteManifest(
  rosterSlug: string | undefined,
): TeamSpriteManifest | null {
  if (!rosterSlug) return null;
  return TEAM_SPRITE_MANIFESTS[rosterSlug] ?? null;
}

/**
 * Convenience predicate — returns `true` iff a manifest is registered for
 * the given roster slug. Equivalent to `getTeamSpriteManifest(slug) !== null`
 * but clearer at call sites that only need to pick between two render paths.
 */
export function hasTeamSprite(rosterSlug: string | undefined): boolean {
  return getTeamSpriteManifest(rosterSlug) !== null;
}
