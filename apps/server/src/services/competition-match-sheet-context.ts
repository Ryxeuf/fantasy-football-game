/**
 * Contexte de feuille de match, INDÉPENDANT de la compétition.
 *
 * La feuille de match (`LeagueMatchSheet`) était structurellement liée à une
 * `LeaguePairing` : ligue, saison, journée, commissaire. Les coupes, elles,
 * n'avaient aucune feuille — leurs rencontres se jouaient dans un
 * `LocalMatch` avec une saisie d'actions sans rapport avec celle des ligues.
 * Deux saisies pour la même chose, donc deux règles qui dérivent.
 *
 * Ce module est le SEUL point qui sait de quelle compétition vient une
 * rencontre. Il rend un contexte normalisé (équipes, commissaire, clé de
 * lecture de la feuille) plus le JEU DE RÈGLES de la compétition — c'est
 * ce jeu de règles, et lui seul, qui distingue une coupe d'une ligue :
 *
 * | Effet d'après-match      | Ligue | Coupe |
 * |--------------------------|-------|-------|
 * | PSP gagnés               | oui   | NON   |
 * | Blessures / morts        | oui   | NON   |
 * | Or, gains, fans dévoués  | oui   | NON   |
 * | Évolutions, achats, renvois | oui | NON  |
 * | Roster figé              | live à l'ouverture | inscription (résurrection) |
 *
 * La résolution est POLYMORPHE sur l'id de rencontre : `LeaguePairing`
 * d'abord, `CupPairing` ensuite. Les identifiants sont des `cuid()`, donc
 * uniques d'une table à l'autre — c'est ce qui permet de garder la signature
 * `{ pairingId }` de toutes les fonctions de la feuille, et donc de ne PAS
 * dupliquer les 4 000 lignes du service.
 */

import { FRIENDLY_FLAG, isEnabled } from "./featureFlags";
import { prisma } from "../prisma";
import { parseSheetEntryMode, type SheetEntryMode } from "./sheet-entry-mode";
import {
  resolveCupInducementMode,
  type CupInducementMode,
} from "./cup-inducement-mode";

export type CompetitionKind = "league" | "cup" | "friendly";

/**
 * Ce que la compétition autorise à écrire quand la feuille est validée.
 * Tout est `true` en ligue (comportement historique inchangé) ; une coupe
 * n'écrit RIEN sur les équipes — seul le score et le classement bougent.
 */
export interface CompetitionSheetRules {
  /** Les PSP du match sont crédités aux joueurs. */
  readonly sppEnabled: boolean;
  /** Blessures, morts et « manque le prochain match » sont persistés. */
  readonly injuriesPersisted: boolean;
  /** Gains, trésorerie, fans dévoués et erreurs coûteuses sont appliqués. */
  readonly economyEnabled: boolean;
  /** Les évolutions saisies sur la feuille sont appliquées au roster. */
  readonly advancementsEnabled: boolean;
  /** Les achats d'après-match (joueurs, staff, relances) sont appliqués. */
  readonly purchasesEnabled: boolean;
  /** Les licenciements d'après-match sont appliqués. */
  readonly firingsEnabled: boolean;
  /**
   * Mode résurrection : chaque rencontre repart du roster D'INSCRIPTION,
   * jamais du roster live. La « version du match » est alors le snapshot
   * pris à l'inscription (`CupParticipant.rosterSnapshot`).
   */
  readonly resurrection: boolean;
  /**
   * Profil du FORMULAIRE de la feuille : `full` (feuille complète) ou
   * `simplified` (coupe réglée en saisie simplifiée). N'influe sur aucune
   * écriture — servi à l'UI, qui retire des champs. Toujours `full` en ligue.
   */
  readonly entryMode: SheetEntryMode;
  /**
   * Régime des coups de pouce de la feuille : `match` (achat d'avant-match —
   * toujours en ligue), `build` (coupe : achetés à la création, rappelés en
   * lecture seule, aucun achat d'avant-match) ou `none`.
   */
  readonly inducementMode: CupInducementMode;
  /**
   * Double validation : le commissaire ne valide qu'une feuille SOUMISE par
   * les deux coachs (hors coach forfaitaire, cf. `sheet-double-validation`).
   * Réglage de coupe (`Cup.sheetDoubleValidation`) ; toujours `false` en
   * ligue. Servi à l'UI, qui désactive le bouton du commissaire.
   */
  readonly doubleValidation: boolean;
}

/** Ligue : la feuille écrit tout, c'est la séquence d'après-match du livre. */
export const LEAGUE_SHEET_RULES: CompetitionSheetRules = {
  sppEnabled: true,
  injuriesPersisted: true,
  economyEnabled: true,
  advancementsEnabled: true,
  purchasesEnabled: true,
  firingsEnabled: true,
  resurrection: false,
  entryMode: "full",
  inducementMode: "match",
  doubleValidation: false,
};

/**
 * Coupe : aucune écriture sur les équipes. Une coupe se joue en
 * résurrection — le roster inscrit rejoue à l'identique à chaque ronde.
 */
export const CUP_SHEET_RULES: CompetitionSheetRules = {
  sppEnabled: false,
  injuriesPersisted: false,
  economyEnabled: false,
  advancementsEnabled: false,
  purchasesEnabled: false,
  firingsEnabled: false,
  resurrection: true,
  entryMode: "full",
  inducementMode: "match",
  doubleValidation: false,
};

/**
 * Jeu de règles d'une coupe selon ses réglages (mode de saisie, régime des
 * coups de pouce, double validation). Les effets d'après-match restent ceux
 * de `CUP_SHEET_RULES`.
 */
export function cupSheetRules(
  mode: SheetEntryMode,
  inducementMode: CupInducementMode = CUP_SHEET_RULES.inducementMode,
  doubleValidation: boolean = CUP_SHEET_RULES.doubleValidation,
): CompetitionSheetRules {
  return mode === CUP_SHEET_RULES.entryMode &&
    inducementMode === CUP_SHEET_RULES.inducementMode &&
    doubleValidation === CUP_SHEET_RULES.doubleValidation
    ? CUP_SHEET_RULES
    : { ...CUP_SHEET_RULES, entryMode: mode, inducementMode, doubleValidation };
}

export function sheetRulesFor(kind: CompetitionKind): CompetitionSheetRules {
  if (kind === "friendly") return { ...CUP_SHEET_RULES, doubleValidation: true };
  return kind === "cup" ? CUP_SHEET_RULES : LEAGUE_SHEET_RULES;
}

/**
 * Où se place la rencontre dans sa compétition : journée / ronde, stade de
 * bracket, saison, date prévue. Sert l'en-tête de la feuille (écran et PDF
 * imprimé). Tous les champs sont nullables : une ligne partielle (round
 * supprimé, mock de test) ne doit jamais empêcher de servir la feuille.
 */
export interface MatchSheetFixtureInfo {
  readonly roundNumber: number | null;
  readonly roundName: string | null;
  /** `qf1`, `sf2`, `final` pour un tour de bracket, sinon `null`. */
  readonly bracketSlot: string | null;
  /** Saison de ligue (`null` pour une coupe). */
  readonly seasonName: string | null;
  /** Date prévue (ISO) : celle de la rencontre, sinon celle de la ronde. */
  readonly scheduledAt: string | null;
}

type FixtureRowFields = {
  scheduledAt?: Date | string | null;
  round?: {
    roundNumber?: number | null;
    name?: string | null;
    bracketSlot?: string | null;
    scheduledAt?: Date | string | null;
    season?: { name?: string | null } | null;
  } | null;
};

function isoOrNull(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Extraction PURE et tolérante du placement de la rencontre. */
export function fixtureInfoFromRow(row: FixtureRowFields): MatchSheetFixtureInfo {
  const round = row.round ?? null;
  return {
    roundNumber: typeof round?.roundNumber === "number" ? round.roundNumber : null,
    roundName: round?.name ?? null,
    bracketSlot: round?.bracketSlot ?? null,
    seasonName: round?.season?.name ?? null,
    scheduledAt: isoOrNull(row.scheduledAt) ?? isoOrNull(round?.scheduledAt),
  };
}

/** Contexte d'autorisation et de rattachement d'une rencontre. */
export interface CompetitionPairingContext {
  readonly kind: CompetitionKind;
  readonly pairingId: string;
  /** Id de la compétition (ligue ou coupe). */
  readonly competitionId: string;
  readonly competitionName: string;
  /** Créateur de la compétition = commissaire. */
  readonly creatorId: string;
  readonly homeTeamId: string;
  readonly awayTeamId: string;
  readonly homeOwnerId: string;
  readonly awayOwnerId: string;
  readonly rules: CompetitionSheetRules;
  /** Placement de la rencontre (en-tête de feuille). */
  readonly fixture: MatchSheetFixtureInfo;
}

/**
 * Clé de lecture/écriture de la feuille pour ce contexte. La feuille porte
 * DEUX FK nullables : lire par la mauvaise renverrait la feuille d'une autre
 * rencontre (ou rien). Passer par ce helper est le seul moyen de ne pas se
 * tromper.
 */
export function sheetWhere(
  ctx: Pick<CompetitionPairingContext, "kind" | "pairingId">,
): { pairingId: string } | { cupPairingId: string } | { friendlyId: string } {
  if (ctx.kind === "friendly") return { friendlyId: ctx.pairingId };
  return ctx.kind === "cup"
    ? { cupPairingId: ctx.pairingId }
    : { pairingId: ctx.pairingId };
}

/** Données de création de la feuille (la bonne FK, et elle seule). */
export function sheetCreateData(
  ctx: Pick<CompetitionPairingContext, "kind" | "pairingId">,
): { pairingId: string } | { cupPairingId: string } | { friendlyId: string } {
  return sheetWhere(ctx);
}

type LeaguePairingRow = FixtureRowFields & {
  id: string;
  homeParticipant: { teamId: string; team: { ownerId: string } } | null;
  awayParticipant: { teamId: string; team: { ownerId: string } } | null;
  round: {
    season: {
      name?: string | null;
      league: { id: string; name: string; creatorId: string };
    };
  };
};

type CupPairingRow = FixtureRowFields & {
  id: string;
  homeTeamId: string;
  awayTeamId: string | null;
  homeTeam: { ownerId: string } | null;
  awayTeam: { ownerId: string } | null;
  round: {
    cup: {
      id: string;
      name: string;
      creatorId: string;
      sheetEntryMode?: string | null;
      inducementMode?: string | null;
      sheetDoubleValidation?: boolean | null;
      format?: string | null;
      tournamentRuleset?: string | null;
    };
  };
};

/**
 * Résout une rencontre de ligue OU de coupe. Retourne `null` si l'id
 * n'appartient à aucune des deux — l'appelant décide de l'erreur métier
 * (la feuille lève `pairing_not_found`).
 *
 * Une rencontre de coupe SANS adversaire (exempt) n'a pas de feuille : elle
 * est traitée comme introuvable, il n'y a pas de match à saisir.
 */
export async function resolveCompetitionPairing(
  pairingId: string,
): Promise<CompetitionPairingContext | null> {
  if (pairingId.startsWith("fr_")) {
    const row = await prisma.friendlyFixture.findUnique({
      where: { id: pairingId },
      include: { homeTeam: { select: { ownerId: true } }, awayTeam: { select: { ownerId: true } } },
    });
    if (!row?.awayTeam || !row.awayTeamId ||
        row.homeTeam.ownerId === row.awayTeam.ownerId ||
        !await isEnabled(FRIENDLY_FLAG, row.homeTeam.ownerId) ||
        !await isEnabled(FRIENDLY_FLAG, row.awayTeam.ownerId)) return null;
    return {
      kind: "friendly", pairingId, competitionId: pairingId, competitionName: "Match amical",
      creatorId: "", homeTeamId: row.homeTeamId, awayTeamId: row.awayTeamId,
      homeOwnerId: row.homeTeam.ownerId, awayOwnerId: row.awayTeam.ownerId,
      rules: sheetRulesFor("friendly"), fixture: fixtureInfoFromRow({}),
    };
  }
  const leaguePairing = (await prisma.leaguePairing.findUnique({
    where: { id: pairingId },
    select: {
      id: true,
      scheduledAt: true,
      round: {
        select: {
          roundNumber: true,
          name: true,
          bracketSlot: true,
          season: {
            select: {
              name: true,
              league: { select: { id: true, name: true, creatorId: true } },
            },
          },
        },
      },
      homeParticipant: {
        select: { teamId: true, team: { select: { ownerId: true } } },
      },
      awayParticipant: {
        select: { teamId: true, team: { select: { ownerId: true } } },
      },
    },
  })) as LeaguePairingRow | null;

  if (leaguePairing) {
    const league = leaguePairing.round.season.league;
    return {
      kind: "league",
      pairingId: leaguePairing.id,
      competitionId: league.id,
      competitionName: league.name ?? "",
      creatorId: league.creatorId,
      homeTeamId: leaguePairing.homeParticipant?.teamId ?? "",
      awayTeamId: leaguePairing.awayParticipant?.teamId ?? "",
      homeOwnerId: leaguePairing.homeParticipant?.team.ownerId ?? "",
      awayOwnerId: leaguePairing.awayParticipant?.team.ownerId ?? "",
      rules: LEAGUE_SHEET_RULES,
      fixture: fixtureInfoFromRow(leaguePairing),
    };
  }

  const cupPairing = (await prisma.cupPairing.findUnique({
    where: { id: pairingId },
    select: {
      id: true,
      homeTeamId: true,
      awayTeamId: true,
      scheduledAt: true,
      homeTeam: { select: { ownerId: true } },
      awayTeam: { select: { ownerId: true } },
      round: {
        select: {
          roundNumber: true,
          name: true,
          bracketSlot: true,
          scheduledAt: true,
          cup: {
            select: {
              id: true,
              name: true,
              creatorId: true,
              sheetEntryMode: true,
              inducementMode: true,
              sheetDoubleValidation: true,
              format: true,
              tournamentRuleset: true,
            },
          },
        },
      },
    },
  })) as CupPairingRow | null;

  if (!cupPairing) return null;
  // Exempt (bye) : aucune rencontre à saisir.
  if (!cupPairing.awayTeamId) return null;

  const cup = cupPairing.round.cup;
  return {
    kind: "cup",
    pairingId: cupPairing.id,
    competitionId: cup.id,
    competitionName: cup.name ?? "",
    creatorId: cup.creatorId,
    homeTeamId: cupPairing.homeTeamId,
    awayTeamId: cupPairing.awayTeamId,
    homeOwnerId: cupPairing.homeTeam?.ownerId ?? "",
    awayOwnerId: cupPairing.awayTeam?.ownerId ?? "",
    rules: cupSheetRules(
      parseSheetEntryMode(cup.sheetEntryMode),
      resolveCupInducementMode(cup.inducementMode, {
        hasTournamentRuleset: Boolean(cup.tournamentRuleset),
        format: cup.format ?? "bb11",
      }),
      cup.sheetDoubleValidation === true,
    ),
    fixture: fixtureInfoFromRow(cupPairing),
  };
}
