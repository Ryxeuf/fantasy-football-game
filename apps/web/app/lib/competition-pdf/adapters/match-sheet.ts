/**
 * Adaptateur de la FEUILLE DE MATCH (ligue ou coupe) : réponse de
 * `GET /leagues/pairings/:id/sheet` → feuille de rencontre imprimable.
 *
 * Tout ce qui est déjà saisi sur le site est reporté (avant-match,
 * évènements, compteurs par joueur, JDM) ; une feuille vierge donne une
 * feuille vierge. PUR : la page passe sa réponse telle quelle.
 */

import { getSkillDisplayNames } from "../../../me/teams/skills-data";
import type {
  MatchSheetDocument,
  PdfSheetEntry,
  PdfSheetEvent,
  PdfSheetInducement,
  PdfSheetPlayer,
  PdfSheetPlayerTally,
  PdfSheetTeam,
} from "../types";
import { compressWeatherResults, kickoffTableRows, prayersTableRows } from "../reference";
import {
  bracketStageLabel,
  defaultRosterName,
  formatPdfDate,
  stageOfSlot,
  type RosterNameResolver,
} from "./common";
import { KICKOFF_EVENTS, LEGACY_KICKOFF_EVENT_IDS } from "@bb/game-engine";
import { parseRosterSnapshot, positionNameResolver } from "../../match-roster-snapshot";
import {
  sheetEntryProfile,
  type SheetEntryProfile,
} from "../../sheet-entry-profile";

// ─── Formes d'entrée (sous-ensemble de la réponse API) ──────────────────────

interface SheetStats {
  ma: number;
  st: number;
  ag: number;
  pa: number | null;
  av: number;
}

export interface SheetPdfPlayer {
  id: string;
  number: number;
  name: string;
  position: string;
  positionName?: string;
  dead?: boolean;
  missNextMatch?: boolean;
  spp?: number;
  skills?: string | null;
  stats?: SheetStats;
}

export interface SheetPdfTeam {
  name: string;
  roster: string;
  raceName?: string;
  coachName: string;
  teamValue: number;
  currentValue: number;
  treasury: number;
  dedicatedFans?: number;
  staff?: { rerolls: number; cheerleaders: number; assistants: number; apothecary: boolean };
  players: SheetPdfPlayer[];
  journeymen?: SheetPdfPlayer[];
  starPlayersHired?: SheetPdfPlayer[];
  raisedDead?: SheetPdfPlayer | null;
  /** Coupe en `build` : coups de pouce achetés à la création (cf. API). */
  registeredInducements?: Array<{ name: string; quantity: number; unitCost: number }>;
}

export interface SheetPdfEvent {
  kind: string;
  team: "home" | "away" | null;
  actorPlayerId: string | null;
  targetPlayerId: string | null;
  causeDetail: string | null;
  injurySeverity: string | null;
  meta?: { half?: number; turn?: number; stat?: string; kickoffEvent?: string } | null;
}

export interface SheetPdfInput {
  sheet: {
    status: string;
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
    events?: SheetPdfEvent[];
    weatherTable?: string | null;
    weather?: string | null;
    tossWinner?: "home" | "away" | null;
    tossChoice?: "kick" | "receive" | null;
    popularityHome?: number | null;
    popularityAway?: number | null;
    motmPlayerIds?: string[] | string | null;
    inducementsHome?: unknown;
    inducementsAway?: unknown;
    prayersHome?: unknown;
    prayersAway?: unknown;
    forfeitSide?: "home" | "away" | null;
  };
  summary?: {
    scoreHome: number;
    scoreAway: number;
    injuries: Array<{ playerId: string; severity: string }>;
    playerStats: Array<{
      playerId: string;
      touchdowns: number;
      casualtiesInflicted: number;
      completions: number;
      interceptions: number;
    }>;
  } | null;
  competitionKind?: "league" | "cup" | "friendly";
  competitionRules?: {
    sppEnabled?: boolean;
    economyEnabled?: boolean;
    advancementsEnabled?: boolean;
    purchasesEnabled?: boolean;
    firingsEnabled?: boolean;
    /** Une coupe peut être en saisie simplifiée (absent = complète). */
    entryMode?: "full" | "simplified";
    /** Régime des coups de pouce (absent = avant-match, historique). */
    inducementMode?: "build" | "match" | "none";
  };
  leagueName?: string;
  /** Placement de la rencontre. Optionnel : rétro-compat serveur antérieur. */
  fixture?: SheetPdfFixture | null;
  teams: { home: SheetPdfTeam | null; away: SheetPdfTeam | null };
  reference?: {
    weatherTables?: Array<{ id: string; name: string; results: Array<{ roll: number; condition: string }> }>;
  } | null;
  computedSpp?: Record<string, number>;
}

export interface SheetPdfFixture {
  roundNumber: number | null;
  roundName: string | null;
  bracketSlot: string | null;
  seasonName: string | null;
  scheduledAt: string | null;
}

/**
 * « Journée 5 - Les Jardins de Morr », « Ronde 3 », « Play-offs - Finale ».
 * `null` quand le serveur ne sert pas le placement (l'en-tête retombe sur
 * « Rencontre »).
 */
export function sheetRoundLabel(
  fixture: SheetPdfFixture | null | undefined,
  isCup: boolean,
): string | null {
  if (!fixture) return null;
  const stage = stageOfSlot(fixture.bracketSlot);
  const base = stage
    ? `Play-offs - ${bracketStageLabel(stage)}`
    : fixture.roundNumber !== null
      ? `${isCup ? "Ronde" : "Journée"} ${fixture.roundNumber}`
      : null;
  if (!base) return fixture.roundName ?? null;
  return fixture.roundName ? `${base} - ${fixture.roundName}` : base;
}

export interface SheetPdfContext {
  now?: Date;
  /** « Journée 5 », « Ronde 3 » — quand l'écran le connaît. */
  roundLabel?: string | null;
  scheduledLabel?: string | null;
  rosterName?: RosterNameResolver;
}

// ─── Libellés ────────────────────────────────────────────────────────────────

export const EVENT_KIND_CODES: Record<string, string> = {
  kickoff: "CE",
  touchdown: "TD",
  casualty: "SOR",
  pass_complete: "PAS",
  interception: "INT",
  aggression: "AGR",
  expulsion: "EXP",
  ko: "KO",
  ko_return: "Retour KO",
  crowd_surge: "SP",
  stalling: "TEM",
  team_throw: "LAN",
  ttm_landing: "ATT",
  special_elim: "ASP",
  other_elim: "AEL",
};

export const INJURY_CODES: Record<string, string> = {
  badly_hurt: "C",
  mng: "A",
  niggling: "BP",
  stat_loss: "S",
  dead: "M",
  // Élimination annulée par l'Apothicaire ou la Régénération : elle compte
  // (sortie, PSP), sans blessure.
  healed: "AS",
};

const STAT_CODES: Record<string, string> = { ma: "M", st: "F", ag: "AG", pa: "CP", av: "AR" };

function kickoffName(id: string | undefined): string | null {
  if (!id) return null;
  const resolved = LEGACY_KICKOFF_EVENT_IDS[id] ?? id;
  const found = Object.entries(KICKOFF_EVENTS).find(([, ev]) => ev.id === resolved);
  return found ? `${found[0]} - ${found[1].nameFr}` : id;
}

function parseArray(raw: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(raw)) return raw as Array<Record<string, unknown>>;
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseInducements(raw: unknown): PdfSheetInducement[] {
  return parseArray(raw).map((i) => ({
    name: typeof i.name === "string" && i.name ? i.name : String(i.slug ?? "Coup de pouce"),
    qty: typeof i.qty === "number" && i.qty > 0 ? i.qty : 1,
    cost: typeof i.cost === "number" ? i.cost : 0,
  }));
}

function parsePrayerRolls(raw: unknown): string[] {
  return parseArray(raw)
    .map((e) => e.roll)
    .filter((r): r is number => typeof r === "number" && r >= 1 && r <= 16)
    .map(String);
}

function parseIds(raw: string[] | string | null | undefined): string[] {
  if (Array.isArray(raw)) return raw.filter((s) => typeof s === "string");
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.filter((s): s is string => typeof s === "string") : [];
    } catch {
      return [];
    }
  }
  return [];
}

// ─── Profil de saisie ────────────────────────────────────────────────────────

/** Colonne de comptage des pages d'équipe qui recueille chaque type. */
const TALLY_KEY_BY_KIND: Readonly<
  Record<string, keyof PdfSheetPlayerTally>
> = {
  touchdown: "td",
  pass_complete: "pass",
  interception: "int",
  casualty: "cas",
  aggression: "agg",
  team_throw: "ttm",
  ttm_landing: "land",
  expulsion: "exp",
};

/**
 * Ce que la feuille papier fait saisir, dérivé du MÊME profil que la page du
 * site : ce qu'on note à table est exactement ce qu'on saisit ensuite. La
 * feuille complète garde ses légendes et colonnes par défaut (`null`).
 */
function sheetEntry(profile: SheetEntryProfile): PdfSheetEntry {
  const full = profile.mode === "full";
  return {
    preMatch: profile.preMatch,
    halfAndTurn: profile.halfAndTurn,
    injuryDetails: profile.injuryDetails,
    kickoffDetails: profile.kickoffDetails,
    passReceiver: profile.passReceiver,
    eventLegend: full
      ? null
      : profile.eventKinds.map((k) => ({
          code: EVENT_KIND_CODES[k.value] ?? k.value,
          label: k.label,
        })),
    tally: full
      ? null
      : profile.eventKinds.flatMap((k) => {
          const key = TALLY_KEY_BY_KIND[k.value];
          return key ? [{ key, legend: k.label }] : [];
        }),
  };
}

// ─── Joueurs ─────────────────────────────────────────────────────────────────

function skillsLabel(csv: string | null | undefined): string {
  if (!csv) return "";
  return getSkillDisplayNames(csv).join(", ");
}

/** Compteurs d'un joueur relus dans le résumé ET les évènements. */
function buildTallies(input: SheetPdfInput): Map<string, PdfSheetPlayerTally> {
  const tallies = new Map<string, PdfSheetPlayerTally>();
  const get = (id: string) => {
    const t = tallies.get(id) ?? {};
    tallies.set(id, t);
    return t;
  };
  const inc = (id: string | null, key: keyof PdfSheetPlayerTally) => {
    if (!id) return;
    const t = get(id);
    (t as Record<string, number>)[key] = ((t[key] as number | undefined) ?? 0) + 1;
  };
  for (const s of input.summary?.playerStats ?? []) {
    const t = get(s.playerId);
    if (s.touchdowns) t.td = s.touchdowns;
    if (s.completions) t.pass = s.completions;
    if (s.interceptions) t.int = s.interceptions;
    if (s.casualtiesInflicted) t.cas = s.casualtiesInflicted;
  }
  for (const e of input.sheet.events ?? []) {
    if (e.kind === "pass_complete") inc(e.targetPlayerId, "rec");
    if (e.kind === "aggression") inc(e.actorPlayerId, "agg");
    if (e.kind === "team_throw") inc(e.actorPlayerId, "ttm");
    if (e.kind === "ttm_landing") inc(e.actorPlayerId, "land");
    if (e.kind === "expulsion") inc(e.actorPlayerId, "exp");
  }
  for (const inj of input.summary?.injuries ?? []) {
    get(inj.playerId).injury = INJURY_CODES[inj.severity] ?? inj.severity;
  }
  for (const id of parseIds(input.sheet.motmPlayerIds)) get(id).motm = true;
  // PSP du match : seulement une fois la saisie entamée (sinon tout est 0).
  if ((input.sheet.events ?? []).length > 0) {
    for (const [id, spp] of Object.entries(input.computedSpp ?? {})) {
      if (spp > 0) get(id).spp = spp;
    }
  }
  return tallies;
}

function toPdfPlayer(
  p: SheetPdfPlayer,
  tallies: Map<string, PdfSheetPlayerTally>,
  note: string | null,
  withSpp: boolean,
): PdfSheetPlayer {
  const absent = p.missNextMatch === true;
  return {
    number: p.number,
    name: p.name,
    position: p.positionName ?? p.position,
    stats: p.stats ?? null,
    skills: skillsLabel(p.skills),
    spp: withSpp && typeof p.spp === "number" ? p.spp : null,
    note: absent ? "Absent : blessé" : note,
    unavailable: absent,
    tally: tallies.get(p.id) ?? null,
  };
}

function sheetTeam(
  team: SheetPdfTeam,
  tallies: Map<string, PdfSheetPlayerTally>,
  withSpp: boolean,
  rosterName: RosterNameResolver,
  /** Coupe en `build` : rappeler les coups de pouce achetés à la création. */
  registeredInducements = false,
): PdfSheetTeam {
  const roster = [...team.players]
    .filter((p) => !p.dead)
    .sort((a, b) => a.number - b.number)
    .map((p) => toPdfPlayer(p, tallies, null, withSpp));
  const extras = [
    ...(team.journeymen ?? []).map((p) => toPdfPlayer(p, tallies, "Journalier", false)),
    ...(team.starPlayersHired ?? []).map((p) => toPdfPlayer(p, tallies, "Star Player", false)),
    ...(team.raisedDead ? [toPdfPlayer(team.raisedDead, tallies, "Relevé", false)] : []),
  ];
  return {
    team: {
      name: team.name,
      coach: team.coachName || null,
      rosterName: team.raceName || rosterName(team.roster),
    },
    teamValue: team.teamValue,
    currentValue: team.currentValue,
    treasury: team.treasury,
    dedicatedFans: team.dedicatedFans ?? null,
    staff: team.staff ?? null,
    players: [...roster, ...extras],
    ...(registeredInducements
      ? {
          registeredInducements: (team.registeredInducements ?? []).map((i) => ({
            name: i.name,
            qty: i.quantity,
            cost: i.unitCost,
          })),
        }
      : {}),
  };
}

// ─── Journal ─────────────────────────────────────────────────────────────────

function playerLabels(input: SheetPdfInput): Map<string, string> {
  const labels = new Map<string, string>();
  for (const team of [input.teams.home, input.teams.away]) {
    if (!team) continue;
    const all = [
      ...team.players,
      ...(team.journeymen ?? []),
      ...(team.starPlayersHired ?? []),
      ...(team.raisedDead ? [team.raisedDead] : []),
    ];
    for (const p of all) labels.set(p.id, `n°${p.number}`);
  }
  return labels;
}

function toPdfEvents(input: SheetPdfInput): PdfSheetEvent[] {
  const labels = playerLabels(input);
  const who = (id: string | null) => (id ? labels.get(id) ?? "?" : null);
  return (input.sheet.events ?? []).map((e) => {
    const injury = e.injurySeverity ? INJURY_CODES[e.injurySeverity] ?? e.injurySeverity : null;
    const stat = e.meta?.stat ? STAT_CODES[e.meta.stat] ?? e.meta.stat : null;
    const detail =
      e.kind === "kickoff"
        ? kickoffName(e.meta?.kickoffEvent)
        : [stat ? `Séquelle ${stat}` : null, e.causeDetail].filter(Boolean).join(" - ") || null;
    return {
      half: e.meta?.half ?? null,
      turn: e.meta?.turn ?? null,
      side: e.team,
      kind: EVENT_KIND_CODES[e.kind] ?? e.kind,
      actor: who(e.actorPlayerId),
      target: who(e.targetPlayerId),
      injury: injury && stat ? `${injury} (${stat})` : injury,
      detail,
    };
  });
}

// ─── Assemblage ──────────────────────────────────────────────────────────────

const EMPTY_TEAM: SheetPdfTeam = {
  name: "Équipe inconnue",
  roster: "",
  coachName: "",
  teamValue: 0,
  currentValue: 0,
  treasury: 0,
  players: [],
};

/**
 * Le PDF général doit imprimer la même version du match que le PDF du
 * roster, pas des TeamPlayer qui ont pu évoluer depuis l'inscription.
 * Les journaliers dérivés portent leurs ids synthétiques : ne pas doubler
 * les entrées déjà bakées dans le gel.
 */
function teamAtKickoff(team: SheetPdfTeam | null, raw: unknown, side: "home" | "away"): SheetPdfTeam | null {
  const snapshot = parseRosterSnapshot(raw);
  if (!team || !snapshot) return team;
  const resolvePosition = positionNameResolver(snapshot.roster ?? team.roster, snapshot.ruleset);
  const positionNames = new Map(team.players.map((p) => [p.position, p.positionName]));
  const players: SheetPdfPlayer[] = [];
  const journeymen: SheetPdfPlayer[] = [];
  for (const p of snapshot.players) {
    const bakedJourneyman = p.position.startsWith("Journalier");
    const live = bakedJourneyman
      ? team.journeymen?.find((j) => j.number === p.number)
      : team.players.find((j) => p.id ? j.id === p.id : j.number === p.number && j.name === p.name);
    const row: SheetPdfPlayer = {
      id: p.id ?? live?.id ?? `snapshot-${side}-${p.number}`,
      number: p.number,
      name: p.name,
      position: p.position,
      positionName: bakedJourneyman ? p.position : positionNames.get(p.position) ?? resolvePosition(p.position),
      skills: p.skills,
      spp: p.spp,
      stats: { ma: p.ma, st: p.st, ag: p.ag, pa: p.pa, av: p.av },
    };
    (bakedJourneyman ? journeymen : players).push(row);
  }
  return {
    ...team,
    players,
    journeymen: journeymen.length ? journeymen : team.journeymen,
  };
}

export function matchSheetToPdf(input: SheetPdfInput, ctx: SheetPdfContext = {}): MatchSheetDocument {
  if (input.competitionKind === "cup" || input.competitionKind === "friendly") {
    input = {
      ...input,
      teams: {
        home: teamAtKickoff(input.teams.home, input.sheet.rosterSnapshotHome, "home"),
        away: teamAtKickoff(input.teams.away, input.sheet.rosterSnapshotAway, "away"),
      },
    };
  }
  const rosterName = ctx.rosterName ?? defaultRosterName;
  const isCup = input.competitionKind === "cup" || input.competitionKind === "friendly";
  const r = input.competitionRules ?? {};
  // Sans règles servies (serveur antérieur) : une ligue applique tout.
  const rules = {
    spp: r.sppEnabled ?? !isCup,
    economy: r.economyEnabled ?? !isCup,
    advancements: r.advancementsEnabled ?? !isCup,
    purchases: r.purchasesEnabled ?? !isCup,
    firings: r.firingsEnabled ?? !isCup,
  };
  const entry = sheetEntry(
    sheetEntryProfile({
      competitionKind: input.competitionKind === "friendly" ? "cup" : input.competitionKind,
      competitionRules: input.competitionRules,
    }),
  );
  const tallies = buildTallies(input);
  // Coupe en `build` : les coups de pouce sont ceux de l'inscription, rappelés
  // sur la feuille à la place de la grille d'achat d'avant-match.
  const registered = isCup && r.inducementMode === "build";
  const home = sheetTeam(input.teams.home ?? EMPTY_TEAM, tallies, rules.spp, rosterName, registered);
  const away = sheetTeam(input.teams.away ?? EMPTY_TEAM, tallies, rules.spp, rosterName, registered);

  const tables = input.reference?.weatherTables ?? [];
  const table = tables.find((t) => t.id === input.sheet.weatherTable) ?? tables[0] ?? null;
  const events = toPdfEvents(input);
  const started = events.length > 0 || input.sheet.status === "validated";

  const motmIds = new Set(parseIds(input.sheet.motmPlayerIds));
  const motmFor = (team: SheetPdfTeam | null) =>
    (team?.players ?? [])
      .concat(team?.journeymen ?? [], team?.starPlayersHired ?? [])
      .filter((p) => motmIds.has(p.id))
      .map((p) => String(p.number));

  return {
    meta: {
      competitionName: input.leagueName ?? (input.competitionKind === "friendly" ? "Match amical" : isCup ? "Coupe" : "Ligue"),
      competitionKind: input.competitionKind ?? "league",
      seasonName: input.fixture?.seasonName ?? null,
      generatedAt: ctx.now ?? new Date(),
    },
    roundLabel: ctx.roundLabel ?? sheetRoundLabel(input.fixture, isCup) ?? "Rencontre",
    scheduledLabel: ctx.scheduledLabel ?? formatPdfDate(input.fixture?.scheduledAt),
    home,
    away,
    rules,
    entry,
    kickoffTable: kickoffTableRows(),
    weatherTable: table ? { name: table.name, results: compressWeatherResults(table.results) } : null,
    prayersTable: prayersTableRows(),
    prefill: {
      weatherTable: table?.name ?? null,
      weather: input.sheet.weather ?? null,
      tossWinner: input.sheet.tossWinner ?? null,
      tossChoice: input.sheet.tossChoice ?? null,
      popularityHome: input.sheet.popularityHome ?? null,
      popularityAway: input.sheet.popularityAway ?? null,
      inducementsHome: parseInducements(input.sheet.inducementsHome),
      inducementsAway: parseInducements(input.sheet.inducementsAway),
      prayersHome: parsePrayerRolls(input.sheet.prayersHome),
      prayersAway: parsePrayerRolls(input.sheet.prayersAway),
      score: started && input.summary ? { home: input.summary.scoreHome, away: input.summary.scoreAway } : null,
      forfeitSide: input.sheet.forfeitSide ?? null,
      events,
      motm: { home: motmFor(input.teams.home), away: motmFor(input.teams.away) },
    },
  };
}
