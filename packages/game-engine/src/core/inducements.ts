/**
 * Système d'inducements Blood Bowl BB3 Season 2
 * Catalogue, validation d'achat, calcul petty cash et application des effets
 */

import { ExtendedGameState } from './game-state';
import { createLogEntry } from '../utils/logging';
import { StarPlayerDefinition, getAvailableStarPlayers, getStarPlayerBySlug } from '../rosters/star-players';
import type { Ruleset } from '../rosters/positions';
import { TeamId } from './types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Slugs de Coups de Pouce dont le COMPORTEMENT est câblé dans le moteur.
 *
 * Lot 6.1 — le catalogue (prix, plafonds, remises, conditions) vit désormais
 * en base et est passé au moteur via `InducementContext.catalogue` ; ces
 * slugs-là restent un CONTRAT DE CODE. Un coup de pouce créé en admin avec un
 * slug hors de cette liste est un pur libellé : il se paie et s'affiche, mais
 * n'a aucun effet en match (cf. `isWiredInducementSlug`).
 */
export type InducementSlug =
  | 'prayers_to_nuffle'
  | 'part_time_assistant_coaches'
  | 'temp_agency_cheerleaders'
  | 'team_mascot'
  | 'weather_mage'
  | 'extra_team_training'
  | 'bloodweiser_kegs'
  | 'bribe'
  | 'mortuary_assistant'
  | 'plague_doctor'
  | 'riotous_rookies'
  | 'wandering_apothecary'
  | 'halfling_master_chef'
  | 'biased_referee'
  | 'infamous_coaching_staff'
  | 'mercenary_players'
  | 'wizard'
  /** Retiré du catalogue S3 (A53) — conservé pour les données historiques. */
  | 'igor'
  | 'star_player';

/**
 * Définition d'un Coup de Pouce — 100 % DONNÉES (lot 6.1).
 *
 * Les conditions d'achat étaient des FONCTIONS (`canPurchase`), donc
 * intransposables en base : la même règle devait être réécrite en TypeScript
 * pour chaque nouveau coup de pouce. Elles sont maintenant décrites par des
 * champs (`requiresAnyRule`, `requiresRoster`, `requiresApothecary`) évalués
 * par `canPurchaseInducement`, ce qui permet à la table `Inducement` de
 * porter le catalogue complet.
 */
export interface InducementDefinition {
  /**
   * Slug du coup de pouce. `InducementSlug` liste ceux dont le comportement
   * est câblé ; un slug hors liste reste un libellé payant sans effet.
   */
  slug: string;
  displayName: string;
  displayNameFr: string;
  baseCost: number;
  maxQuantity: number;
  /**
   * Règle (régionale OU spéciale d'équipe) qui donne un prix réduit
   * (ex: chantage_et_corruption pour Pots-de-vin).
   */
  discountRule?: string;
  /** Coût réduit si l'équipe a la règle. */
  discountCost?: number;
  /** Roster qui bénéficie du prix réduit (ex: halfling pour le Chef Cuistot). */
  discountRoster?: string;
  /** A53 — quantité max augmentée pour les équipes ayant la règle. */
  ruleMaxQuantity?: { rule: string; max: number };
  /**
   * A53 — prix variable (ex: Joueurs Mercenaires) : le coût est saisi par
   * le coach (baseCost = 0, indicatif).
   */
  variableCost?: boolean;
  /**
   * Conditions d'achat, TOUTES requises quand renseignées :
   *  - `requiresAnyRule` : au moins une de ces règles (régionale ou spéciale) ;
   *  - `requiresRoster`  : ce roster précis ;
   *  - `requiresApothecary` : l'équipe doit pouvoir recruter un apothicaire.
   */
  requiresAnyRule?: readonly string[];
  requiresRoster?: string;
  requiresApothecary?: boolean;
  description: string;
}

/**
 * Catalogue résolu passé au moteur par l'appelant (table `Inducement`).
 * Absent ⇒ `INDUCEMENT_CATALOGUE` compilé, pour que le moteur reste
 * utilisable hors base (tests purs, simulateur).
 */
export type InducementCatalogue = readonly InducementDefinition[];

/** Contexte pour valider si une équipe peut acheter un inducement */
export interface InducementContext {
  teamId: TeamId;
  regionalRules: string[];
  hasApothecary: boolean;
  rosterSlug: string;
  /**
   * A53 — règles spéciales d'équipe (slugs, cf. team-special-rules.ts).
   * Optionnel pour rétro-compat : absent = aucune.
   */
  specialRules?: string[];
  /**
   * Ruleset de l'équipe. Absent = `DEFAULT_RULESET` : le catalogue compilé
   * de Star Players ne connaît alors que la Saison 3.
   */
  ruleset?: Ruleset;
  /**
   * Star Players ENGAGEABLES par cette équipe, résolus par l'appelant
   * (table `StarPlayer`, filtrée sur les règles régionales effectives).
   *
   * C'est la seule donnée de catalogue que le runtime du moteur lisait
   * encore en dur : un `StarPlayer.cost` corrigé en admin changeait la
   * feuille de ligue mais pas le match en ligne. Absent ⇒ repli sur le
   * catalogue compilé, pour que le moteur reste utilisable hors base
   * (tests purs, simulateur).
   */
  starPlayers?: ReadonlyArray<{ readonly slug: string; readonly cost: number }>;
  /**
   * Lot 6.1 — catalogue de Coups de Pouce résolu par l'appelant (table
   * `Inducement`, filtrée sur l'édition de l'équipe). Absent ⇒ catalogue
   * compilé : un prix corrigé en admin ne changeait sinon ni le match en
   * ligne, ni le match local, ni la feuille de ligue.
   */
  catalogue?: InducementCatalogue;
}

/** Toutes les règles (régionales + spéciales) du contexte. */
function contextRules(ctx: InducementContext): string[] {
  return [...ctx.regionalRules, ...(ctx.specialRules ?? [])];
}

/** Un inducement acheté par une équipe */
export interface PurchasedInducement {
  slug: string;
  displayName: string;
  cost: number;
  quantity: number;
  /** Pour les star players : slug du joueur star */
  starPlayerSlug?: string;
}

/** Sélection d'inducements soumise par un coach */
export interface InducementSelection {
  items: Array<{
    slug: string;
    quantity: number;
    /** Pour star_player : slug du star player */
    starPlayerSlug?: string;
  }>;
}

/** Résultat de la validation d'une sélection */
export interface InducementValidationResult {
  valid: boolean;
  totalCost: number;
  errors: string[];
  purchasedItems: PurchasedInducement[];
}

/** Données nécessaires pour le calcul du petty cash */
export interface PettyCashInput {
  ctvTeamA: number;
  ctvTeamB: number;
  treasuryTeamA: number;
  treasuryTeamB: number;
  /**
   * FR14/A55 — plafond de trésorerie que l'équipe la plus faible (CTV le
   * plus bas) peut investir en coups de pouce AU-DELÀ de la différence de
   * CTV. Règle de ligue (ex: 50000) : l'extra vient de SA trésorerie,
   * selon disponibilité (20k dispo -> +20k max). `0`/absent = désactivé
   * (jeu en ligne inchangé : trésorerie libre). En mode ligue, une égalité
   * de CTV ferme la trésorerie des DEUX équipes (étape 4 BB2025).
   */
  underdogBonus?: number;
  /**
   * A55 — dépenses de coups de pouce déjà engagées par chaque équipe.
   * En mode ligue (underdogBonus défini), la dépense de l'équipe la plus
   * forte augmente d'autant la cagnotte de l'équipe la plus faible
   * (règle officielle : la CTV de la plus forte inclut ses achats).
   */
  spentTeamA?: number;
  spentTeamB?: number;
}

/** Résultat du calcul de petty cash */
export interface PettyCashResult {
  teamA: { pettyCash: number; maxBudget: number };
  teamB: { pettyCash: number; maxBudget: number };
}

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

/**
 * A53 — Catalogue officiel Saison 2025 (« Acheter des Coups de Pouce ! »,
 * livre p.142-149). Une entrée par Coup de Pouce commun ; les prix
 * « variables » du livre sont soit fixés à la variante publiée (Arbitre
 * Partial = Représentant de Ligue Louche, Staff Célèbre = Josef Bugman,
 * Sorcier = Sorcier-Sportif), soit saisis par le coach (Mercenaires).
 */
export const INDUCEMENT_CATALOGUE: readonly InducementDefinition[] = [
  {
    slug: 'prayers_to_nuffle',
    displayName: 'Prayers to Nuffle',
    displayNameFr: 'Prières à Nuffle',
    baseCost: 25_000,
    maxQuantity: 3,
    description:
      "Pour chaque prière achetée, jetez un D16 sur le Tableau des Prières à Nuffle (relancez les doublons). L'effet dure jusqu'à la fin du match.",
  },
  {
    slug: 'part_time_assistant_coaches',
    displayName: 'Part-time Assistant Coaches',
    displayNameFr: 'Coachs Assistants à Temps Partiel',
    baseCost: 20_000,
    maxQuantity: 5,
    description: '+1 coach assistant pour la durée du match, par unité achetée.',
  },
  {
    slug: 'temp_agency_cheerleaders',
    displayName: 'Temp Agency Cheerleaders',
    displayNameFr: 'Cheerleaders Intérimaires',
    baseCost: 5_000,
    maxQuantity: 5,
    description: '+1 cheerleader pour la durée du match, par unité achetée.',
  },
  {
    slug: 'team_mascot',
    displayName: 'Team Mascot',
    displayNameFr: "Mascotte d'Équipe",
    baseCost: 25_000,
    maxQuantity: 1,
    description:
      "Une relance d'équipe supplémentaire à chaque mi-temps (sur 1-3 au D6, elle s'avère inefficace) ; permet aussi de relancer un 1 naturel au D6 du résultat Fans en Folie du coup d'envoi.",
  },
  {
    slug: 'weather_mage',
    displayName: 'Weather Mage',
    displayNameFr: 'Mage Météo',
    baseCost: 25_000,
    maxQuantity: 1,
    description:
      "Une fois par match, au début d'un de vos tours : refaites immédiatement un jet sur le Tableau de Météo avec un modificateur de -2 à +2, appliqué jusqu'au prochain changement de météo.",
  },
  {
    slug: 'bloodweiser_kegs',
    displayName: 'Premium Blitz Kegs',
    displayNameFr: 'Fûts de Blitz Premium',
    baseCost: 50_000,
    maxQuantity: 2,
    description:
      '+1 aux jets de rétablissement de vos joueurs K.-O. pour chaque fût acheté.',
  },
  {
    slug: 'bribe',
    displayName: 'Bribes',
    displayNameFr: 'Pots-de-vin',
    baseCost: 100_000,
    maxQuantity: 3,
    discountRule: 'chantage_et_corruption',
    discountCost: 50_000,
    ruleMaxQuantity: { rule: 'chantage_et_corruption', max: 6 },
    description:
      "Quand un joueur est Expulsé, jetez un D6 : sur 2+ il reste en jeu (le pot-de-vin est dépensé, et perdu même sur un 1). 0-6 à 50 000 po pour les équipes avec Chantage et Corruption.",
  },
  {
    slug: 'extra_team_training',
    displayName: 'Extra Team Training',
    displayNameFr: 'Entraînement Supplémentaire',
    baseCost: 100_000,
    maxQuantity: 8,
    description:
      "+1 relance d'équipe pour la durée du match, par entraînement acheté.",
  },
  {
    slug: 'mortuary_assistant',
    displayName: 'Mortuary Assistant',
    displayNameFr: 'Assistant Funéraire',
    baseCost: 100_000,
    maxQuantity: 1,
    requiresAnyRule: ['maitres_de_la_non_vie'],
    description:
      'Une fois par match, relance un jet de Régénération raté pour un de vos joueurs. Équipes avec la règle spéciale Maîtres de la Non-vie seulement.',
  },
  {
    slug: 'plague_doctor',
    displayName: 'Plague Doctor',
    displayNameFr: 'Médecin de la Peste',
    baseCost: 100_000,
    maxQuantity: 1,
    requiresAnyRule: ['favori_de'],
    requiresRoster: 'nurgle',
    description:
      "Une fois par match, relance un jet de Régénération raté ; peut aussi être utilisé comme un apothicaire. Équipes avec la règle spéciale Favoris de Nurgle seulement.",
  },
  {
    slug: 'riotous_rookies',
    displayName: 'Riotous Rookies',
    displayNameFr: 'Débutants Déchaînés',
    baseCost: 150_000,
    maxQuantity: 1,
    requiresAnyRule: ['trois_quarts_a_vil_prix'],
    description:
      'Ajoute 2D3+1 Journaliers à votre équipe pour ce match. Équipes avec la règle spéciale Trois-quarts à Vil Prix seulement.',
  },
  {
    slug: 'wandering_apothecary',
    displayName: 'Wandering Apothecary',
    displayNameFr: 'Apothicaire Ambulant',
    baseCost: 100_000,
    maxQuantity: 2,
    requiresApothecary: true,
    description:
      "Un usage d'apothicaire supplémentaire pendant le match, utilisable une fois par partie comme un apothicaire normal. Inaccessible aux équipes qui ne peuvent pas embaucher d'apothicaire.",
  },
  {
    slug: 'halfling_master_chef',
    displayName: 'Halfling Master Chef',
    displayNameFr: 'Chef Cuistot Halfling',
    baseCost: 300_000,
    maxQuantity: 1,
    discountRoster: 'halfling',
    discountCost: 100_000,
    description:
      "Avant le coup d'envoi de chaque mi-temps, jetez 3 D6 : pour chaque 4+, votre équipe gagne une relance et l'adversaire en perd une pour la mi-temps. 100 000 po pour les équipes de Halflings.",
  },
  {
    slug: 'biased_referee',
    displayName: 'Biased Referee',
    displayNameFr: 'Arbitre Partial (Représentant de Ligue Louche)',
    baseCost: 120_000,
    maxQuantity: 1,
    discountRule: 'chantage_et_corruption',
    discountCost: 80_000,
    description:
      "Œil Attentif : après une Action d'Agression adverse sans expulsion, sur 5+ au D6 le joueur adverse est Expulsé. « Moi je n'ai rien vu ! » : +1 pour Contester la Décision. 80 000 po avec Chantage et Corruption.",
  },
  {
    slug: 'infamous_coaching_staff',
    displayName: 'Infamous Coaching Staff',
    displayNameFr: 'Staff Célèbre (Josef Bugman)',
    baseCost: 100_000,
    maxQuantity: 1,
    description:
      "Josef Bugman : +1 chaque fois que vous jetez pour le rétablissement d'un joueur K.-O. ; une fois par match, après les placements mais avant le coup d'envoi, retirez et replacez D3 de vos joueurs. Ne peut pas aussi être recruté en Star Player.",
  },
  {
    slug: 'mercenary_players',
    displayName: 'Mercenary Players',
    displayNameFr: 'Joueurs Mercenaires',
    baseCost: 0,
    maxQuantity: 3,
    variableCost: true,
    description:
      "Joueur issu de votre fiche d'équipe, embauché pour le match : coût de la fiche + 30 000 po (+ 50 000 po pour une unique Compétence Principale au choix). Gagne Solitaire (4+). Saisissez le coût calculé.",
  },
  {
    slug: 'wizard',
    displayName: 'Wizard',
    displayNameFr: 'Sorcier (Sorcier-Sportif)',
    baseCost: 150_000,
    maxQuantity: 1,
    description:
      'Sorcier-Sportif : une fois par match, lance Boule de Feu ou Zap !',
  },
  {
    slug: 'star_player',
    displayName: 'Star Player',
    displayNameFr: 'Joueur Star',
    baseCost: 0, // Variable — cost is per star player
    maxQuantity: 2,
    description: 'Hire a Star Player for the match. Cost varies per player.',
  },
] as const;

/** Slugs dont le comportement est câblé (cf. `InducementSlug`). */
const WIRED_INDUCEMENT_SLUGS: ReadonlySet<string> = new Set(
  INDUCEMENT_CATALOGUE.map((def) => def.slug),
);

/**
 * `true` si le moteur sait FAIRE quelque chose de ce slug. Un coup de pouce
 * créé en admin hors de cette liste se paie et s'affiche, mais reste sans
 * effet en match : l'admin doit le dire, pas le laisser deviner.
 */
export function isWiredInducementSlug(slug: string): boolean {
  return WIRED_INDUCEMENT_SLUGS.has(slug);
}

/** Repli historique : l'errata de décembre ne modifie que la Saison 3. */
const SEASON_2_INDUCEMENT_CATALOGUE = INDUCEMENT_CATALOGUE.map((def) =>
  def.slug === 'prayers_to_nuffle' ? { ...def, baseCost: 10_000 } : def,
);

export function getCompiledInducementCatalogue(ruleset: Ruleset = 'season_3'): InducementCatalogue {
  return ruleset === 'season_2' ? SEASON_2_INDUCEMENT_CATALOGUE : INDUCEMENT_CATALOGUE;
}

/** Lookup rapide par slug dans le catalogue compilé. */
const CATALOGUE_MAP = new Map<string, InducementDefinition>(
  INDUCEMENT_CATALOGUE.map((def) => [def.slug, def])
);

/** Catalogue effectif : celui du contexte (base) sinon le compilé. */
function catalogueMapOf(
  ctx: Pick<InducementContext, 'catalogue' | 'ruleset'>,
): ReadonlyMap<string, InducementDefinition> {
  if (!ctx.catalogue && ctx.ruleset !== 'season_2') return CATALOGUE_MAP;
  return new Map((ctx.catalogue ?? getCompiledInducementCatalogue(ctx.ruleset)).map((def) => [def.slug, def]));
}

/**
 * Définition d'un coup de pouce. Le `catalogue` (base) prime quand il est
 * fourni ; sinon on sert le catalogue compilé.
 */
export function getInducementDefinition(
  slug: string,
  catalogue?: InducementCatalogue,
): InducementDefinition | undefined {
  if (!catalogue) return CATALOGUE_MAP.get(slug);
  return catalogue.find((def) => def.slug === slug);
}

/**
 * L'équipe peut-elle acheter ce coup de pouce ? 100 % pur, évalué sur les
 * DONNÉES de la définition (lot 6.1) : toutes les conditions renseignées
 * doivent être vraies.
 */
export function canPurchaseInducement(
  def: InducementDefinition,
  ctx: InducementContext,
): boolean {
  if (def.requiresApothecary && !ctx.hasApothecary) return false;
  if (def.requiresRoster && ctx.rosterSlug !== def.requiresRoster) return false;
  if (def.requiresAnyRule && def.requiresAnyRule.length > 0) {
    const rules = contextRules(ctx);
    if (!def.requiresAnyRule.some((rule) => rules.includes(rule))) return false;
  }
  return true;
}

/**
 * A53 — quantité maximum effective pour une équipe : certains Coups de
 * Pouce ont un plafond augmenté avec une règle spéciale (ex: Pots-de-vin
 * 0-6 avec Chantage et Corruption, au lieu de 0-3).
 */
export function getInducementMaxQuantity(
  slug: string,
  ctx: InducementContext,
): number {
  const def = catalogueMapOf(ctx).get(slug);
  if (!def) return 0;
  if (
    def.ruleMaxQuantity &&
    contextRules(ctx).includes(def.ruleMaxQuantity.rule)
  ) {
    return def.ruleMaxQuantity.max;
  }
  return def.maxQuantity;
}

// ---------------------------------------------------------------------------
// Petty Cash
// ---------------------------------------------------------------------------

/**
 * Calcule le petty cash pour les deux équipes selon les règles BB3 Season 2.
 * L'équipe avec la CTV inférieure reçoit la différence en petty cash.
 * Les deux équipes peuvent dépenser de leur trésorerie en plus.
 */
export function calculatePettyCash(input: PettyCashInput): PettyCashResult {
  const diff = input.ctvTeamA - input.ctvTeamB;
  const bonus = input.underdogBonus ?? 0;
  const leagueMode = bonus > 0;
  const spentA = Math.max(0, input.spentTeamA ?? 0);
  const spentB = Math.max(0, input.spentTeamB ?? 0);

  // La cagnotte gratuite = différence de CTV (équipe au CTV strictement le
  // plus bas). A55 — en mode ligue, la dépense de l'adversaire (plus fort)
  // s'ajoute à la cagnotte de l'underdog.
  const pettyCashA =
    diff < 0 ? Math.abs(diff) + (leagueMode ? spentB : 0) : 0;
  const pettyCashB = diff > 0 ? diff + (leagueMode ? spentA : 0) : 0;

  // A55 — en mode ligue, l'underdog ne peut ajouter que min(bonus,
  // trésorerie dispo) de SA trésorerie (le bonus n'est plus une cagnotte
  // gratuite). L'équipe la plus forte dépense librement sa trésorerie.
  // Étape 4 de la séquence d'avant-match (BB2025) : à VEA ÉGALES, aucune
  // des deux équipes ne puise dans sa trésorerie pour des coups de pouce.
  const equalCtvLeague = leagueMode && diff === 0;
  const treasurySpendableA = equalCtvLeague
    ? 0
    : leagueMode && diff < 0
      ? Math.min(bonus, input.treasuryTeamA)
      : input.treasuryTeamA;
  const treasurySpendableB = equalCtvLeague
    ? 0
    : leagueMode && diff > 0
      ? Math.min(bonus, input.treasuryTeamB)
      : input.treasuryTeamB;

  return {
    teamA: {
      pettyCash: pettyCashA,
      maxBudget: pettyCashA + treasurySpendableA,
    },
    teamB: {
      pettyCash: pettyCashB,
      maxBudget: pettyCashB + treasurySpendableB,
    },
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Calcule le coût unitaire d'un inducement pour une équipe donnée.
 */
export function getInducementCost(
  slug: string,
  ctx: InducementContext,
  starPlayerSlug?: string
): number {
  if (slug === 'star_player' && starPlayerSlug) {
    // Catalogue fourni par l'appelant (base) : il porte DÉJÀ le filtrage par
    // règles régionales, donc l'absence du slug vaut « non engageable ».
    if (ctx.starPlayers) {
      return (
        ctx.starPlayers.find((s) => s.slug === starPlayerSlug)?.cost ?? 0
      );
    }
    const sp = getStarPlayerBySlug(starPlayerSlug, ctx.ruleset);
    if (!sp) return 0;
    // Verify this star player is available to this team
    const available = getAvailableStarPlayers(
      ctx.rosterSlug,
      ctx.regionalRules,
      ctx.ruleset,
    );
    return available.some((s) => s.slug === starPlayerSlug) ? sp.cost : 0;
  }

  const def = catalogueMapOf(ctx).get(slug);
  if (!def) return 0;

  if (def.discountCost && qualifiesForInducementDiscount(def, ctx)) {
    return def.discountCost;
  }
  return def.baseCost;
}

/**
 * L'équipe a-t-elle droit à la remise que le catalogue officiel attache à ce
 * coup de pouce ? Remise par règle (régionale OU spéciale d'équipe — Pots-de-
 * vin pour Chantage et Corruption) ou par roster (Chef Cuistot Halfling pour
 * les Halflings). Ne dit rien du MONTANT : un règlement de tournoi peut
 * remplacer le prix réduit du catalogue par le sien, mais il désigne les
 * mêmes équipes.
 */
export function qualifiesForInducementDiscount(
  def: Pick<InducementDefinition, 'discountRule' | 'discountRoster'>,
  ctx: InducementContext,
): boolean {
  // A53 — remise par règle (régionale OU spéciale d'équipe)…
  if (def.discountRule && contextRules(ctx).includes(def.discountRule)) {
    return true;
  }
  // …ou par roster (ex: Chef Cuistot Halfling à 100k pour les Halflings).
  return Boolean(def.discountRoster && ctx.rosterSlug === def.discountRoster);
}

/**
 * Valide une sélection d'inducements pour une équipe.
 * Vérifie les limites de quantité, les restrictions d'accès et le budget.
 */
export function validateInducementSelection(
  selection: InducementSelection,
  ctx: InducementContext,
  budget: number
): InducementValidationResult {
  const errors: string[] = [];
  const purchasedItems: PurchasedInducement[] = [];
  let totalCost = 0;

  // Track quantities per slug to enforce maxQuantity
  const quantityMap = new Map<string, number>();
  const catalogue = catalogueMapOf(ctx);
  // BB2020 : un meme Star Player ne peut pas etre embauche en double par
  // une meme equipe. Track les starPlayerSlug deja utilises.
  const usedStarPlayerSlugs = new Set<string>();

  for (const item of selection.items) {
    const def = catalogue.get(item.slug);

    if (!def) {
      errors.push(`Inducement inconnu : ${item.slug}`);
      continue;
    }

    if (item.quantity <= 0) {
      errors.push(`Quantité invalide pour ${def.displayName} : ${item.quantity}`);
      continue;
    }

    // Check purchase restriction (données, cf. lot 6.1)
    if (!canPurchaseInducement(def, ctx)) {
      errors.push(`${def.displayName} n'est pas disponible pour cette équipe.`);
      continue;
    }

    // BB2020 : dedup star players. Un meme Star Player ne peut pas etre
    // embauche en double (quantity > 1) ni via deux items separes.
    if (item.slug === 'star_player' && item.starPlayerSlug) {
      if (item.quantity > 1) {
        errors.push(
          `Un Star Player ne peut etre embauche qu'une seule fois (${item.starPlayerSlug}, demandé ${item.quantity}).`,
        );
        continue;
      }
      if (usedStarPlayerSlugs.has(item.starPlayerSlug)) {
        errors.push(
          `Star Player ${item.starPlayerSlug} deja embauche (un meme Star Player ne peut pas etre pris en double).`,
        );
        continue;
      }
      usedStarPlayerSlugs.add(item.starPlayerSlug);
    }

    // Accumulate quantities
    const currentQty = quantityMap.get(item.slug) ?? 0;
    const newQty = currentQty + item.quantity;

    // A53 — plafond effectif (peut être augmenté par une règle spéciale).
    const maxQty = getInducementMaxQuantity(item.slug, ctx);
    if (newQty > maxQty) {
      errors.push(`${def.displayName} : maximum ${maxQty}, demandé ${newQty}.`);
      continue;
    }

    quantityMap.set(item.slug, newQty);

    // Calculate cost
    const unitCost = getInducementCost(item.slug, ctx, item.starPlayerSlug);

    if (item.slug === 'star_player' && unitCost === 0 && item.starPlayerSlug) {
      errors.push(`Star Player inconnu ou non disponible : ${item.starPlayerSlug}`);
      continue;
    }

    const itemTotal = unitCost * item.quantity;
    totalCost += itemTotal;

    purchasedItems.push({
      slug: item.slug,
      displayName: def.displayName,
      cost: unitCost,
      quantity: item.quantity,
      ...(item.starPlayerSlug ? { starPlayerSlug: item.starPlayerSlug } : {}),
    });
  }

  // Check budget
  if (totalCost > budget) {
    errors.push(`Budget insuffisant : coût total ${totalCost}, budget disponible ${budget}.`);
  }

  return {
    valid: errors.length === 0,
    totalCost,
    errors,
    purchasedItems,
  };
}

// ---------------------------------------------------------------------------
// Application des effets pré-match
// ---------------------------------------------------------------------------

/**
 * Applique les effets des inducements achetés au game state.
 * Appelé pendant processInducements() pour modifier l'état de match.
 */
export function applyInducementEffects(
  state: ExtendedGameState,
  teamId: TeamId,
  items: PurchasedInducement[]
): ExtendedGameState {
  let newState = state;

  for (const item of items) {
    switch (item.slug) {
      case 'extra_team_training': {
        const rerollKey = teamId === 'A' ? 'teamA' : 'teamB';
        newState = {
          ...newState,
          teamRerolls: {
            ...newState.teamRerolls,
            [rerollKey]: newState.teamRerolls[rerollKey] + item.quantity,
          },
        };
        break;
      }

      case 'wandering_apothecary':
      case 'igor': {
        // BB2020 : Wandering Apothecary = +1 use (cumulatif avec un
        // apothecary natif). Igor = idem pour les equipes sans apothecary
        // natif. Avant le fix, `apothecaryAvailable` etait boolean :
        // l'achat sur une equipe deja apothecary etait un silent no-op.
        // Maintenant on incremente le compteur par `quantity`.
        const apoKey = teamId === 'A' ? 'teamA' : 'teamB';
        const current = newState.apothecaryAvailable[apoKey] ?? 0;
        newState = {
          ...newState,
          apothecaryAvailable: {
            ...newState.apothecaryAvailable,
            [apoKey]: current + item.quantity,
          },
        };
        break;
      }

      // The following inducements store data for use during the match
      // but don't modify pre-match state directly:
      // - bloodweiser_kegs: +1 to KO recovery (checked in kickoff KO recovery)
      // - bribe: avoid send-off (checked in foul resolution)
      // - halfling_master_chef: steal rerolls (checked at start of each drive)
      // - wizard: cast spell once (new action during match)
      // - riotous_rookies: add players (resolved at match start)
      // - star_player: add player to roster (resolved at match start)
      default:
        break;
    }
  }

  return newState;
}

// ---------------------------------------------------------------------------
// processInducements (remplacement du stub)
// ---------------------------------------------------------------------------

/**
 * Traite les inducements pour les deux équipes.
 * Remplace le stub précédent qui passait toujours items: [].
 */
export function processInducementsWithSelection(
  state: ExtendedGameState,
  pettyCashInput: PettyCashInput,
  selectionA: InducementSelection,
  selectionB: InducementSelection,
  ctxA: InducementContext,
  ctxB: InducementContext
): { state: ExtendedGameState; validationA: InducementValidationResult; validationB: InducementValidationResult } {
  if (state.preMatch.phase !== 'inducements') {
    return {
      state,
      validationA: { valid: false, totalCost: 0, errors: ['Phase incorrecte'], purchasedItems: [] },
      validationB: { valid: false, totalCost: 0, errors: ['Phase incorrecte'], purchasedItems: [] },
    };
  }

  const pettyCash = calculatePettyCash(pettyCashInput);

  const validationA = validateInducementSelection(selectionA, ctxA, pettyCash.teamA.maxBudget);
  const validationB = validateInducementSelection(selectionB, ctxB, pettyCash.teamB.maxBudget);

  if (!validationA.valid || !validationB.valid) {
    return { state, validationA, validationB };
  }

  // Calculate treasury spent (total cost minus petty cash used)
  const treasurySpentA = Math.max(0, validationA.totalCost - pettyCash.teamA.pettyCash);
  const treasurySpentB = Math.max(0, validationB.totalCost - pettyCash.teamB.pettyCash);

  // Apply pre-match effects
  let newState = applyInducementEffects(state, 'A', validationA.purchasedItems);
  newState = applyInducementEffects(newState, 'B', validationB.purchasedItems);

  // Build log entries
  const itemsLogA = validationA.purchasedItems.map((i) => `${i.displayName} x${i.quantity}`).join(', ') || 'aucun';
  const itemsLogB = validationB.purchasedItems.map((i) => `${i.displayName} x${i.quantity}`).join(', ') || 'aucun';

  const logEntry = createLogEntry(
    'action',
    `Inducements — ${newState.teamNames.teamA}: ${itemsLogA} (Petty Cash: ${pettyCash.teamA.pettyCash}, Treasury: ${treasurySpentA}) | ${newState.teamNames.teamB}: ${itemsLogB} (Petty Cash: ${pettyCash.teamB.pettyCash}, Treasury: ${treasurySpentB})`
  );

  newState = {
    ...newState,
    preMatch: {
      ...newState.preMatch,
      phase: 'prayers',
      inducements: {
        teamA: {
          pettyCash: pettyCash.teamA.pettyCash,
          treasurySpent: treasurySpentA,
          items: validationA.purchasedItems,
        },
        teamB: {
          pettyCash: pettyCash.teamB.pettyCash,
          treasurySpent: treasurySpentB,
          items: validationB.purchasedItems,
        },
      },
    },
    gameLog: [...newState.gameLog, logEntry],
  };

  return { state: newState, validationA, validationB };
}
