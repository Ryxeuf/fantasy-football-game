"use client";

import { useOfflineSheet } from "../../../../components/useOfflineSheet";
import LiveClock from "./LiveClock";
import LiveLineup from "./LiveLineup";
import { useFeatureFlagOrOff } from "../../../../hooks/useFeatureFlag";
import { MATCH_SHEET_LIVE_FLAG, ONLINE_PLAY_FLAG } from "../../../../lib/featureFlagKeys";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiRequest, ApiClientError } from "../../../../lib/api-client";
import { AdvancementEditor } from "../../../../components/AdvancementEditor";
import {
  SheetAdvancementsEditor,
  StagedAdvancementsRecap,
  type StagedAdvancementEntry,
} from "./_components/SheetAdvancementsEditor";
import {
  HateRollsRecap,
  type HateRollView,
} from "./_components/HateRollsRecap";
import {
  HateKeywordChoices,
  type HateCandidateView,
} from "./_components/HateKeywordChoices";
import {
  KICKOFF_EVENTS,
  LEGACY_KICKOFF_EVENT_IDS,
  surchargeForAdvancement,
} from "@bb/game-engine";
import {
  PreMatchPanel,
  PostMatchPanel,
  JourneymenPanel,
  RaiseDeadPanel,
  raisedDeadWording,
  PlayerSelect,
  InvalidateControl,
  TeamIdentityBadges,
  RegisteredInducementsStrip,
  TeamValueStrip,
  type SheetTeam,
  type SheetJourneyman,
  type Inducement,
  type PrayerEntry,
  type CostlyError,
  type SppBonusEntry,
  type MatchSheetReference,
  type InducementOrderView,
} from "./_components/MatchSheetPanels";
import { chronologicalTimeline } from "./timeline";
import {
  changingWeatherKickoffs,
  readWeatherEffectsPreference,
  resolveSheetWeather,
  weatherHintForEventKind,
  weatherVisual,
  writeWeatherEffectsPreference,
} from "./weather";
import { WeatherReminder } from "./_components/WeatherReminder";
import { WeatherScene } from "./_components/WeatherScene";
import { parsePurchases } from "./purchases";
import { sheetOpenBlockFromError, type SheetOpenBlock } from "./open-guard";
import { freshnessBanner, type SnapshotFreshnessView } from "./freshness";
import { SnapshotFreshnessNotice } from "./_components/SnapshotFreshnessNotice";
import {
  EVENT_KIND_OPTIONS,
  eventKindHint,
  hasTargetField,
  INJURY_BEARING_KINDS,
  INJURY_SEVERITY_OPTIONS,
  injurySeverityLabel,
  isMarkedEliminated,
  RECEIVER_BEARING_KINDS,
  TARGET_BEARING_KINDS,
  type EventKind,
} from "./event-fields";
import {
  isAdvancementConsumedError,
  REMOVE_CONSUMED_CONFIRM_MESSAGE,
} from "./invalidate-consumed";
import {
  pendingSubmissionSides,
  pendingSubmissionsLabel,
} from "./double-validation";
import { RosterSection } from "./_components/RosterSection";
import { useSheetAutoRefresh } from "./use-sheet-auto-refresh";
import type { SheetDraftPatch } from "./use-sheet-draft";
import {
  ownsBothSides,
  parseSideParam,
  pickMySide,
  searchWithSide,
  type SheetSide,
} from "./side-selection";
import { MatchSheetPdfButton } from "./_components/MatchSheetPdfButton";
import TeamLogo from "../../../../components/TeamLogo";
import TeamRosterLink from "../../../[id]/TeamRosterLink";
import {
  competitionBackLabel,
  competitionHref,
  isCupCompetition,
} from "../../../../lib/competition-links";
import { dynamicRoute } from "../../../../lib/typed-route";
import { sheetEntryProfile } from "../../../../lib/sheet-entry-profile";

// Feuille de match v2 (ligue physique) — saisie mobile-first.
// Sections RÉSUMÉ / AVANT-MATCH / AU COURS DU MATCH / FIN DU MATCH.
// Le score et les blessés sont dérivés des events côté serveur. Le flux :
// les 2 coachs valident leur saisie -> notif commissaire -> validation
// (applique classement + trésorerie + SPP + progression).

const recovery = [{value:"ko",label:"KO"},{value:"ko_return",label:"Retour KO"}] as const;
const EVENT_KINDS = [...EVENT_KIND_OPTIONS,...recovery];

// A68 — caractéristique affectée par une Séquelle (stat_loss). Codes
// internes ma/st/ag/pa/av, abréviations FR affichées.
const INJURY_STAT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "ma", label: "M (Mouvement)" },
  { value: "st", label: "F (Force)" },
  { value: "ag", label: "AG (Agilité)" },
  { value: "pa", label: "CP (Capacité de Passe)" },
  { value: "av", label: "AR (Armure)" },
];

// A56 — résultats de la table de coup d'envoi (2D6), source game-engine
// (table de la saison 2025).
const KICKOFF_EVENT_OPTIONS: ReadonlyArray<{ value: string; label: string }> =
  Object.entries(KICKOFF_EVENTS).map(([roll, ev]) => ({
    value: ev.id,
    label: `${roll} — ${ev.nameFr}`,
  }));

function kickoffEventLabel(id: string): string {
  // Les feuilles saisies avant la correction de la table portent les
  // anciens identifiants : on les remappe pour éviter d'afficher un
  // slug brut dans la timeline.
  const resolvedId = LEGACY_KICKOFF_EVENT_IDS[id] ?? id;
  const found = Object.values(KICKOFF_EVENTS).find(
    (ev) => ev.id === resolvedId,
  );
  return found?.nameFr ?? id;
}

function injuryStatLabel(value: string): string {
  return (
    INJURY_STAT_OPTIONS.find((s) => s.value === value)?.label.split(" ")[0] ??
    value
  );
}

function eventCauseLabel(value: string): string {
  return EVENT_KINDS.find((k) => k.value === value)?.label ?? value;
}

interface MatchEvent {
  id: string;
  kind: EventKind;
  team: "home" | "away" | null;
  actorPlayerId: string | null;
  targetPlayerId: string | null;
  causeDetail: string | null;
  injurySeverity: string | null;
  meta?: {
    half?: number;
    turn?: number;
    stat?: string;
    kickoffEvent?: string;
    /** Agression saisie en mode simplifié : la cible est sortie. */
    eliminated?: boolean;
  } | null;
}

interface InjuredPlayer {
  playerId: string;
  severity: string;
  side: "home" | "away";
  cause: string | null;
}

interface PlayerStatLine {
  playerId: string;
  side: "home" | "away";
  touchdowns: number;
  casualtiesInflicted: number;
  completions: number;
  interceptions: number;
}

interface Summary {
  scoreHome: number;
  scoreAway: number;
  casualtiesHome: number;
  casualtiesAway: number;
  injuries: InjuredPlayer[];
  playerStats: PlayerStatLine[];
}

interface SheetResponse {
  sheet: {
    id: string;
    status: string;
    /** Soumissions des coachs (ISO). Lues par la double validation. */
    contentRevision?: number;
    engineMatchId?: string | null;
    engineImportedAt?: string | null;
    submittedByHomeAt?: string | null;
    submittedByAwayAt?: string | null;
    events?: MatchEvent[];
    weatherTable?: string | null;
    weather?: string | null;
    forfeitSide?: "home" | "away" | null;
    tossWinner?: "home" | "away" | null;
    tossChoice?: "kick" | "receive" | null;
    popularityHome?: number | null;
    popularityAway?: number | null;
    winningsHome?: number | null;
    winningsAway?: number | null;
    winningsHomeManual?: number | null;
    winningsAwayManual?: number | null;
    dedicatedFansDeltaHome?: number | null;
    dedicatedFansDeltaAway?: number | null;
    rankingBonusHome?: number | null;
    rankingBonusAway?: number | null;
    sppBonus?: unknown;
    motmPlayerIds?: string[] | string | null;
    inducementsHome?: unknown;
    inducementsAway?: unknown;
    prayersHome?: unknown;
    prayersAway?: unknown;
    costlyErrorsHome?: unknown;
    costlyErrorsAway?: unknown;
    purchasesHome?: unknown;
    purchasesAway?: unknown;
    firedPlayerIds?: unknown;
    /** Évolutions stagées par coach (appliquées à la validation). */
    advancementsHome?: unknown;
    advancementsAway?: unknown;
    /** E11 — snapshots roster figés à la 1re soumission (JSON string). */
    rosterSnapshotHome?: unknown;
    rosterSnapshotAway?: unknown;
  };
  summary: Summary;
  viewerRole: "home" | "away" | "commissioner" | "none";
  /**
   * Équipe du viewer parmi les deux du match, indépendante de `viewerRole`.
   * Renseignée même pour un commissaire qui participe avec sa propre équipe.
   * Optionnel : rétro-compat avec un serveur pré-fix (repli sur `viewerRole`).
   */
  viewerTeamId?: string | null;
  /**
   * Côtés dont le viewer possède l'équipe — deux pour un coach qui oppose
   * ses deux équipes. Optionnel : rétro-compat avec un serveur antérieur.
   */
  viewerSides?: ReadonlyArray<"home" | "away">;
  /**
   * Les deux équipes appartiennent au même coach : autorisé, mais signalé à
   * tous. Optionnel : rétro-compat avec un serveur antérieur.
   */
  sameOwner?: boolean;
  /**
   * Compétition d'origine. Absent = serveur antérieur au support des
   * coupes : on retombe sur « ligue », comportement historique.
   */
  competitionKind?: "league" | "cup" | "friendly";
  /** Ce que la validation écrira. En coupe, tout est `false`. */
  competitionRules?: {
    sppEnabled?: boolean;
    injuriesPersisted?: boolean;
    economyEnabled?: boolean;
    advancementsEnabled?: boolean;
    purchasesEnabled?: boolean;
    firingsEnabled?: boolean;
    resurrection?: boolean;
    /**
     * Profil du formulaire : une coupe peut être en saisie simplifiée.
     * Optionnel : un serveur antérieur ne le sert pas (saisie complète).
     */
    entryMode?: "full" | "simplified";
    /**
     * Régime des coups de pouce : `build` (achetés à la création, rappelés en
     * lecture seule), `match` (avant-match) ou `none`. Optionnel : un serveur
     * antérieur ne le sert pas (avant-match, comportement historique).
     */
    inducementMode?: "build" | "match" | "none";
    /**
     * Double validation (réglage de coupe) : le commissaire ne valide
     * qu'une feuille soumise par les deux coachs (hors forfaitaire).
     * Optionnel : un serveur antérieur ne le sert pas (pas d'attente).
     */
    doubleValidation?: boolean;
  };
  /** Compétition du pairing (lien retour). Optionnel : rétro-compat pré-fix. */
  leagueId?: string;
  leagueName?: string;
  /**
   * Journée / ronde, saison et date prévue de la rencontre (en-tête de la
   * feuille imprimée). Optionnel : rétro-compat avec un serveur antérieur.
   */
  fixture?: {
    roundNumber: number | null;
    roundName: string | null;
    bracketSlot: string | null;
    seasonName: string | null;
    scheduledAt: string | null;
  } | null;
  teams: { home: SheetTeam | null; away: SheetTeam | null };
  reference: MatchSheetReference;
  computedSpp: Record<string, number>;
  /**
   * Haine (X) — jets d'après-match joués par le SERVEUR à la validation.
   * Optionnel : rétro-compat avec un serveur antérieur au récapitulatif.
   */
  hateRolls?: readonly HateRollView[];
  /**
   * Haine (X) — joueurs candidats au jet et mots-clés de celui qui les a
   * blessés. Dérivés des évènements, vides sur une feuille validée.
   * Optionnel : rétro-compat avec un serveur antérieur au choix.
   */
  hateCandidates?: readonly HateCandidateView[];
  /**
   * Fraîcheur de la « version du match » (ligue, feuille non validée).
   * Optionnel : rétro-compat avec un serveur antérieur.
   */
  snapshotFreshness?: SnapshotFreshnessView | null;
  /**
   * Ordre d'achat des coups de pouce (favori d'abord). Optionnel :
   * rétro-compat avec un serveur antérieur.
   */
  inducementOrder?: InducementOrderView | null;
}

function parseArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? (p as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseInducements(raw: unknown): Inducement[] {
  return parseArray<Record<string, unknown>>(raw).map((i) => ({
    slug: typeof i.slug === "string" ? i.slug : "other",
    name: typeof i.name === "string" ? i.name : "",
    cost: typeof i.cost === "number" ? i.cost : 0,
    qty: typeof i.qty === "number" && i.qty > 0 ? i.qty : 1,
    ...(typeof i.starPlayerSlug === "string"
      ? { starPlayerSlug: i.starPlayerSlug }
      : {}),
  }));
}

/** Prières à Nuffle (jets de D16) — tolérant array natif / JSON string. */
function parsePrayers(raw: unknown): PrayerEntry[] {
  return parseArray<Record<string, unknown>>(raw)
    .filter((e) => typeof e.roll === "number" && e.roll >= 1 && e.roll <= 16)
    .map((e) => ({
      roll: e.roll as number,
      ...(typeof e.prayerId === "string" ? { prayerId: e.prayerId } : {}),
    }));
}

/** Évolutions stagées — tolérant array natif / JSON string. */
function parseStagedAdvancements(raw: unknown): StagedAdvancementEntry[] {
  return parseArray<Record<string, unknown>>(raw)
    .filter(
      (e) =>
        typeof e.playerId === "string" &&
        e.playerId.length > 0 &&
        typeof e.type === "string",
    )
    .map((e) => e as unknown as StagedAdvancementEntry);
}

function parseCostlyErrors(raw: unknown): CostlyError[] {
  return parseArray<Record<string, unknown>>(raw).map((i) => ({
    cost: typeof i.cost === "number" ? i.cost : 0,
    reason: typeof i.reason === "string" ? i.reason : "",
  }));
}

function parseSppBonus(raw: unknown): SppBonusEntry[] {
  return parseArray<Record<string, unknown>>(raw)
    .map((i) => ({
      playerId: typeof i.playerId === "string" ? i.playerId : "",
      spp: typeof i.spp === "number" ? i.spp : 0,
    }))
    .filter((b) => b.playerId);
}

function parseMotm(raw: string[] | string | null | undefined): string[] {
  if (Array.isArray(raw)) return raw;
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

const STATUS_LABELS: Record<string, string> = {
  draft: "Brouillon",
  submitted_home: "Validé par le domicile",
  submitted_away: "Validé par l'extérieur",
  both_submitted: "Validé par les 2 joueurs — en attente du commissaire",
  validated: "Validé par le commissaire ✓",
  invalidated: "Invalidé",
};

function playerName(team: SheetTeam | null, id: string | null): string {
  if (!id) return "";
  const p = team?.players.find((pl) => pl.id === id);
  if (p) return `N°${p.number} ${p.name}`;
  // Joueurs synthétiques de la feuille : journaliers et Star Players
  // engagés en coup de pouce jouent le match sans exister au roster.
  const j = team?.journeymen?.find((jm) => jm.id === id);
  if (j) return `N°${j.number} ${j.name}`;
  const sp = team?.starPlayersHired?.find((st) => st.id === id);
  if (sp) return `⭐ ${sp.name}`;
  // Joueur relevé (mort relevé ou Contaminé) : en réserve, il joue le match.
  if (team?.raisedDead && team.raisedDead.id === id) {
    const { emoji } = raisedDeadWording(team.raisedDead.source);
    return `${emoji} N°${team.raisedDead.number} ${team.raisedDead.name}`;
  }
  return id;
}

/**
 * Joueurs qui n'existent QUE sur la feuille et peuvent pourtant évoluer et
 * être recrutés en fin de match : journaliers + mort relevé. L'éditeur
 * d'évolutions les traite à l'identique (PSP du match, tirage servi par la
 * feuille).
 */
function sheetHirables(team: SheetTeam | null): SheetJourneyman[] {
  return [
    ...(team?.journeymen ?? []),
    ...(team?.raisedDead ? [team.raisedDead] : []),
  ];
}

/**
 * Coupe en `build` (coups de pouce achetés à la création) ou `none` : rien à
 * acheter en avant-match — ni éditeur, ni sélection envoyée.
 */
function preMatchInducementsLocked(
  d: Pick<SheetResponse, "competitionKind" | "competitionRules"> | null,
): boolean {
  if (!d || !isCupCompetition(d.competitionKind)) return false;
  const mode = d.competitionRules?.inducementMode;
  return mode === "build" || mode === "none";
}

export default function MatchSheetPage() {
  const params = useParams<{ id: string }>();
  const pairingId = params?.id ?? "";

  const [data, setData] = useState<SheetResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preDirty, setPreDirty] = useState(false);
  const [postDirty, setPostDirty] = useState(false);
  const requestSequence = useRef(0);
  const writing = useRef(false);

  // Formulaire d'ajout d'event.
  const [kind, setKind] = useState<EventKind>("touchdown");
  const [team, setTeam] = useState<"home" | "away">("home");
  const [actorPlayerId, setActorPlayerId] = useState("");
  const [targetPlayerId, setTargetPlayerId] = useState("");
  const [injurySeverity, setInjurySeverity] = useState("");
  // A68 — caractéristique affectée quand la gravité est « Séquelle ».
  const [injuryStat, setInjuryStat] = useState("");
  // A56 — résultat de la table de coup d'envoi (événement kickoff).
  const [kickoffEvent, setKickoffEvent] = useState("");
  const [eventHalf, setEventHalf] = useState<1 | 2>(1);
  const [eventTurn, setEventTurn] = useState<string>("");
  const [liveLimit,setLiveLimit] = useState(8);
  const syncTurn = useCallback((half:1|2,turn:number,limit:number)=>{
    setEventHalf(half); setEventTurn(String(turn)); setLiveLimit(limit);
  },[]);
  const eventAttempt = useRef<{ payload: string; id: string } | null>(null);
  const [possibleDuplicate, setPossibleDuplicate] = useState<{ id: string; payload: string } | null>(null);

  // Double propriétaire : côté pour lequel il saisit, persistant dans l'URL
  // (`?side=`). Lu à l'initialisation (pas de `useSearchParams` : la page
  // n'a pas besoin de re-rendu sur navigation).
  const [selectedSide, setSelectedSide] = useState<SheetSide | null>(() =>
    typeof window === "undefined" ? null : parseSideParam(window.location.search),
  );
  const chooseSide = useCallback((side: SheetSide) => {
    setSelectedSide(side);
    if (typeof window !== "undefined") {
      const url = `${window.location.pathname}${searchWithSide(window.location.search, side)}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);

  // Onglet actif : Avant-match / En cours / Fin de match / Évolutions.
  const [tab, setTab] = useState<
    "before" | "during" | "after" | "advancements"
  >("before");

  const allowEngine = useFeatureFlagOrOff(ONLINE_PLAY_FLAG);
  const [engineId, setEngineId] = useState("");
  const enginePending = !!data?.sheet.engineMatchId && !data.sheet.engineImportedAt;
  const available = useFeatureFlagOrOff(MATCH_SHEET_LIVE_FLAG);
  const [liveMode,setLiveMode] = useState(false);
  const live = available && liveMode && tab === "during";
  const load = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const sequence = ++requestSequence.current;
      const path = `/leagues/pairings/${pairingId}/sheet${selectedSide ? `?side=${selectedSide}` : ""}`;
      if (!silent) setError(null);
      try {
        const res = await apiRequest<SheetResponse>(path);
        if (sequence === requestSequence.current) setData(res);
      } catch (e: unknown) {
        if (sequence !== requestSequence.current || silent) return;
        if (e instanceof ApiClientError && e.status === 404) setData(null);
        else setError(e instanceof Error ? e.message : "Erreur");
      } finally {
        if (sequence === requestSequence.current) setLoading(false);
      }
    },
    [pairingId, selectedSide],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const performWrite = useCallback(
    async (fn: () => Promise<unknown>) => {
      if (writing.current) return new Error("Un enregistrement est déjà en cours.");
      writing.current = true;
      requestSequence.current += 1;
      setBusy(true);
      setError(null);
      try {
        await fn();
        await load({ silent: true });
        return undefined;
      } catch (cause: unknown) {
        const error = cause instanceof Error ? cause : new Error("Erreur");
        if (error instanceof ApiClientError && error.status === 409) {
          await load({ silent: true });
        }
        setError(error.message);
        return error;
      } finally {
        writing.current = false;
        setBusy(false);
      }
    },
    [load],
  );

  const run = useCallback(async (fn: () => Promise<unknown>) => {
    await performWrite(fn);
  }, [performWrite]);

  // Refus d'ouverture (rencontre antérieure non close) : montré à part, avec
  // les rencontres à valider d'abord et, pour le commissaire, « forcer ».
  const [openBlock, setOpenBlock] = useState<SheetOpenBlock | null>(null);
  const createSheet = async (force = false) => {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/leagues/pairings/${pairingId}/sheet`, {
        method: "POST",
        body: JSON.stringify(force ? { force: true } : {}),
      });
      setOpenBlock(null);
      await load();
    } catch (e: unknown) {
      const block = sheetOpenBlockFromError(e);
      if (block) setOpenBlock(block);
      else setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(false);
    }
  };

  // Nouveau gel des deux équipes (feuille ouverte avant la validation, ou
  // après l'invalidation, d'une rencontre précédente).
  const refreshSheet = () =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/refresh`, {
        method: "POST",
      }),
    );

  const removeEvent = (eventId: string) =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/events/${eventId}`, {
        method: "DELETE",
      }),
    );

  // Soumission PAR CÔTÉ : un double propriétaire soumet chaque équipe à son
  // tour (le serveur exige alors le côté) ; un coach simple envoie le sien.
  const submit = () =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/submit`, {
        method: "POST",
        body: JSON.stringify({
          ...(mySide && { side: mySide }),
          contentRevision: data?.sheet.contentRevision,
        }),
      }),
    );
  const unsubmit = () =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/unsubmit`, {
        method: "POST",
        body: JSON.stringify(mySide ? { side: mySide } : {}),
      }),
    );
  const validate = () =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/validate`, {
        method: "POST",
        body: JSON.stringify({ contentRevision: data?.sheet.contentRevision }),
      }),
    );

  // Journaliers : poste de CHAQUE journalier (PATCH pre-match dedie).
  // On envoie la liste complete des rangs — le serveur fusionne avec ce qui
  // est deja stocke, mais partir de l'etat affiche evite qu'un rang non
  // encore choisi bascule si le contingent change entre-temps.
  const saveJourneymanPosition = (
    side: "home" | "away",
    index: number,
    slug: string,
  ) =>
    run(() => {
      const team = side === "home" ? home : away;
      const current = (team?.journeymen ?? []).map(
        (j, i) => team?.journeymenChoices?.[i] ?? j.position ?? null,
      );
      const next = current.map((v, i) => (i === index ? slug : v));
      return apiRequest(`/leagues/pairings/${pairingId}/sheet/pre-match`, {
        method: "PATCH",
        body: JSON.stringify(
          {
          contentRevision: data?.sheet.contentRevision,
          ...(side === "home" ? { journeymenChoicesHome: next } : { journeymenChoicesAway: next }),
        },
        ),
      });
    });

  // Relever le Mort / Contagieux : relever un adversaire tué (ou y renoncer).
  // Le serveur vérifie la règle de l'équipe, l'éligibilité du mort et le
  // poste ; le Trois-quart relevé est dérivé à la relecture.
  const saveRaiseDead = (
    side: "home" | "away",
    victimId: string | null,
    position: string | null,
  ) =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/raise-dead`, {
        method: "PATCH",
        body: JSON.stringify({ side, victimId, position }),
      }),
    );

  // Haine (X) : mot-clé haï retenu pour un joueur blessé. Le serveur revalide
  // le candidat ET le mot-clé contre les évènements de la feuille — l'UI ne
  // fait que proposer ce qu'il a servi.
  const saveHateChoice = (victimPlayerId: string, keyword: string) =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/hate-choices`, {
        method: "PATCH",
        body: JSON.stringify({ choices: [{ victimPlayerId, keyword }] }),
      }),
    );

  const savePreMatch = (patch: SheetDraftPatch) =>
    performWrite(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/pre-match`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    );

  // Ordre d'achat : « J'ai fini mes achats » du favori (ou son retrait).
  // Relecture SILENCIEUSE : une saisie d'avant-match en cours reste à l'écran.
  const saveInducementsDone = (side: "home" | "away", done: boolean) =>
    run(() => apiRequest(`/leagues/pairings/${pairingId}/sheet/inducements-done`, {
      method: "POST",
      body: JSON.stringify({ side, done }),
    }));

  const savePostMatch = (patch: SheetDraftPatch) =>
    performWrite(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/post-match`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      }),
    );

  // Évolutions stagées : sauvegarde du côté du viewer uniquement (le
  // serveur vérifie le côté + l'appartenance des joueurs).
  const saveAdvancements = (
    side: "home" | "away",
    entries: StagedAdvancementEntry[],
  ) =>
    run(() =>
      apiRequest(`/leagues/pairings/${pairingId}/sheet/post-match`, {
        method: "PATCH",
        body: JSON.stringify(
          {
          contentRevision: data?.sheet.contentRevision,
          ...(side === "home" ? { advancementsHome: entries } : { advancementsAway: entries }),
        },
        ),
      }),
    );

  const invalidate = (reason: string) =>
    run(async () => {
      try {
        await apiRequest(`/leagues/pairings/${pairingId}/sheet/invalidate`, {
          method: "POST",
          body: JSON.stringify({ reason: reason || undefined }),
        });
      } catch (e: unknown) {
        // Refus « advancement-consumed » : un joueur a dépensé ses PSP
        // après la validation. Le commissaire peut débloquer en retirant
        // ces évolutions post-match (confirmation explicite).
        if (!isAdvancementConsumedError(e)) throw e;
        if (!window.confirm(REMOVE_CONSUMED_CONFIRM_MESSAGE)) throw e;
        await apiRequest(`/leagues/pairings/${pairingId}/sheet/invalidate`, {
          method: "POST",
          body: JSON.stringify({
            reason: reason || undefined,
            removeConsumedAdvancements: true,
          }),
        });
      }
    });

  const [canInval, setCanInval] = useState<{ ok: boolean; reason?: string }>({
    ok: false,
  });
  useEffect(() => {
    if (
      data?.sheet.status !== "validated" ||
      data?.viewerRole !== "commissioner"
    ) {
      return;
    }
    let cancelled = false;
    void apiRequest<{ ok: boolean; reason?: string }>(
      `/leagues/pairings/${pairingId}/sheet/can-invalidate`,
    )
      .then((r) => {
        if (!cancelled) setCanInval(r);
      })
      .catch(() => {
        if (!cancelled) setCanInval({ ok: false });
      });
    return () => {
      cancelled = true;
    };
  }, [data?.sheet.status, data?.viewerRole, pairingId]);

  const events = useMemo(() => data?.sheet.events ?? [], [data]);
  // Météo d'avant-match, rappelée pendant la saisie (ses effets jouent
  // tout le match).
  const sheetWeather = useMemo(
    () =>
      data
        ? resolveSheetWeather(
            data.reference?.weatherTables ?? [],
            data.sheet.weatherTable,
            data.sheet.weather,
          )
        : null,
    [data],
  );
  const changingWeather = useMemo(
    () => changingWeatherKickoffs(events),
    [events],
  );
  // Préférence locale (confort de lecture) : relue après montage pour ne
  // pas diverger du rendu serveur.
  const [weatherEffects, setWeatherEffects] = useState(true);
  useEffect(() => {
    setWeatherEffects(readWeatherEffectsPreference());
  }, []);
  const toggleWeatherEffects = useCallback(() => {
    setWeatherEffects((on) => {
      writeWeatherEffectsPreference(!on);
      return !on;
    });
  }, []);
  // Timeline chronologique : tri par mi-temps puis tour, en conservant
  // l'ordre de saisie (occurredAt) comme départage stable. Le meta est
  // résolu une seule fois ici.
  const timeline = useMemo(() => chronologicalTimeline(events), [events]);
  // Au moins un évènement porte-t-il une mi-temps saisie ?
  const hasHalves = useMemo(
    () => timeline.some(({ m }) => m.half != null),
    [timeline],
  );
  // FR — nb de joueurs tués dans ce match : invalider la feuille les
  // ressuscite (dead:false). On en avertit le commissaire avant de confirmer.
  const deadCount = useMemo(
    () => events.filter((e) => e.injurySeverity === "dead").length,
    [events],
  );
  // Idem pour les licenciements de fin de match : l'invalidation réintègre
  // les joueurs licenciés par cette feuille.
  const firedCount = useMemo(
    () =>
      parseArray<unknown>(data?.sheet.firedPlayerIds).filter(
        (s): s is string => typeof s === "string",
      ).length,
    [data],
  );
  // SPP autoritaire par joueur, calculé côté serveur (calcul officiel +
  // modificateur d'équipe). Informatif : appliqué au roster à la validation.
  const computedSpp = data?.computedSpp ?? {};
  const home = data?.teams.home ?? null;
  const away = data?.teams.away ?? null;
  const eventTeam = team === "home" ? home : away;
  // Profil du formulaire : une coupe en saisie simplifiée RETIRE des champs
  // de la feuille de ligue (même page, mêmes onglets, mêmes libellés).
  const profile = sheetEntryProfile({
    competitionKind: data?.competitionKind === "friendly" ? "cup" : data?.competitionKind,
    competitionRules: data?.competitionRules,
  });
  // Le mode peut changer feuille ouverte (le commissaire bascule la coupe, la
  // feuille se recharge) : le formulaire ne doit garder ni un type que le
  // profil ne propose plus, ni une gravité / un coup d'envoi qu'il ne
  // demande plus — sinon on enverrait ce que l'écran n'affiche pas.
  useEffect(() => {
    if (live && (kind === "ko" || kind === "ko_return")) return;
    if (!profile.eventKinds.some((k) => k.value === kind)) {
      setKind(profile.eventKinds[0].value);
    }
  }, [profile, kind, live]);
  useEffect(() => {
    if (!profile.injuryDetails) {
      setInjurySeverity("");
      setInjuryStat("");
    }
    if (!profile.kickoffDetails) setKickoffEvent("");
  }, [profile]);
  // Haine (X) : situe le joueur blessé dans son équipe (les 2 côtés jettent).
  const hateTeamNames: Record<string, string> = {};
  if (home?.teamId) hateTeamNames[home.teamId] = home.name ?? "Domicile";
  if (away?.teamId) hateTeamNames[away.teamId] = away.name ?? "Extérieur";
  const eventPayload = {
    kind,
    team,
    actorPlayerId: actorPlayerId || undefined,
    // A62 — pas de cible pour les évènements qui n'en portent pas.
    // FDM — sur une passe réussie, ce champ porte le réceptionneur
    // (coéquipier) au lieu d'une cible adverse — sauf en saisie
    // simplifiée, qui ne le demande pas.
    targetPlayerId:
      hasTargetField(kind) &&
      (profile.passReceiver || !RECEIVER_BEARING_KINDS.has(kind))
        ? targetPlayerId || undefined
        : undefined,
    injurySeverity:
      profile.injuryDetails && INJURY_BEARING_KINDS.has(kind)
        ? injurySeverity || undefined
        : undefined,
    half: profile.halfAndTurn ? eventHalf : undefined,
    turn:
      profile.halfAndTurn && eventTurn ? Number(eventTurn) : undefined,
    // A68 — la Séquelle porte la caractéristique affectée.
    // A56 — le coup d'envoi porte le résultat de la table 2D6.
    // Saisie simplifiée : une agression n'est retenue que si elle SORT
    // sa cible, marquée faute de gravité à saisir.
    meta:
      profile.markAggressionEliminated && kind === "aggression"
        ? { eliminated: true }
        : profile.injuryDetails &&
            injurySeverity === "stat_loss" &&
            injuryStat
          ? { stat: injuryStat }
          : kind === "kickoff" && kickoffEvent
            ? { kickoffEvent }
            : undefined,
  };
  const formattedEventPayload = JSON.stringify(eventPayload);
  const duplicateInJournal = events.find((event) => event.id === possibleDuplicate?.id);

  const offline = useOfflineSheet(pairingId, data?.sheet, home, away,
    !!data && data.sheet.status !== "validated" && ["home", "away", "commissioner"].includes(data.viewerRole), load, {
      kinds: profile.eventKinds.map(({value,label}) => ({
        value,label,receiver: RECEIVER_BEARING_KINDS.has(value),
        target: hasTargetField(value) && (profile.passReceiver || !RECEIVER_BEARING_KINDS.has(value)),
        injury: profile.injuryDetails && INJURY_BEARING_KINDS.has(value)
      })),
      halfAndTurn: profile.halfAndTurn,
      injuries: INJURY_SEVERITY_OPTIONS,
      kicks: profile.kickoffDetails ? KICKOFF_EVENT_OPTIONS : [],
      eliminated: profile.markAggressionEliminated,
    });

  const addEvent = async (confirmDuplicateOf?: string) => {
    if (writing.current) return;
    if (eventAttempt.current?.payload !== formattedEventPayload) {
      eventAttempt.current = { payload: formattedEventPayload, id: crypto.randomUUID() };
    }
    const mutationId = eventAttempt.current.id;
    setPossibleDuplicate(null);
    const error = await performWrite(() =>
      offline.send({ ...eventPayload, mutationId, confirmDuplicateOf },
        [eventCauseLabel(kind), eventTeam?.name, eventTeam?.players.find(p => p.id === actorPlayerId)?.name,
          eventPayload.turn && "T" + eventPayload.turn].filter(Boolean).join(" · ")),
    );
    if (error instanceof ApiClientError && error.code === "sheet_event_duplicate") {
      const details = error.details as { event?: { id?: string } } | undefined;
      if (details?.event?.id) {
        setPossibleDuplicate({ id: details.event.id, payload: formattedEventPayload });
      }
    }
    if (!error) {
      eventAttempt.current = null;
      setActorPlayerId("");
      setTargetPlayerId("");
      setInjurySeverity("");
      setInjuryStat("");
      setKickoffEvent("");
    }
  };

  const connectGame = (matchId: string | null) => run(() =>
    apiRequest(`/leagues/pairings/${pairingId}/sheet/engine`, {
      method: "POST",
      body: JSON.stringify({ matchId, contentRevision: data?.sheet.contentRevision }),
    }),
  );
  const role = data?.viewerRole ?? "none";
  // `myTeamId` doit refléter l'équipe possédée par le viewer, y compris quand
  // il est commissaire ET participant (viewerRole="commissioner"). On lit
  // `viewerTeamId` (dérivé de l'ownerId côté serveur) ; repli role-based pour
  // rétro-compat avec un serveur pré-fix.
  const myTeamId =
    data?.viewerTeamId ??
    (role === "home" ? home?.teamId : role === "away" ? away?.teamId : null);
  const status = data?.sheet.status ?? "";
  const isCoach = role === "home" || role === "away";
  const isCommissioner = role === "commissioner";
  const editable = status !== "validated";
  const canEdit = editable && (isCoach || isCommissioner);
  // Staging des évolutions : côté du viewer + entrées stagées par côté.
  // Un double propriétaire saisit pour le côté CHOISI (sélecteur, `?side=`).
  const viewerSides = data?.viewerSides;
  const bothSidesOwned = ownsBothSides(viewerSides);
  const mySide: "home" | "away" | null = pickMySide(
    viewerSides,
    selectedSide,
    myTeamId && myTeamId === home?.teamId
      ? "home"
      : myTeamId && myTeamId === away?.teamId
        ? "away"
        : null,
  );
  const stagedHome = parseStagedAdvancements(data?.sheet.advancementsHome);
  const stagedAway = parseStagedAdvancements(data?.sheet.advancementsAway);
  const myStaged = mySide === "home" ? stagedHome : stagedAway;
  const sppBonusEntries = parseSppBonus(data?.sheet.sppBonus);
  /**
   * Prix de recrutement d'un journalier ayant joué le match (séquence BB,
   * étape EMBAUCHES) : coût de son poste + surcoût de VALEUR de l'évolution
   * qu'il a prise à l'étape 3 (AMÉLIORATION DE JOUEURS). Le serveur
   * recalcule tout à la validation — ceci n'est qu'un pré-remplissage.
   */
  const journeymanHireCost = (journeymanId: string): number | null => {
    const side = journeymanId.includes("-home-") ? "home" : "away";
    const team = side === "home" ? home : away;
    const j = team?.journeymen?.find((jm) => jm.id === journeymanId);
    if (!j) return null;
    const staged = (side === "home" ? stagedHome : stagedAway).find(
      (e) => e.playerId === journeymanId,
    );
    if (!staged) return j.cost ?? 0;
    return (
      (j.cost ?? 0) +
      surchargeForAdvancement({
        type: staged.type,
        stat: staged.stat ?? undefined,
      })
    );
  };
  // Ma saisie est verrouillée dès que MON côté a validé (l'ensemble du
  // match — fin de match ET évolutions — est alors figé jusqu'à reprise).
  const mySideSubmitted =
    status === "both_submitted" ||
    (mySide === "home" && status === "submitted_home") ||
    (mySide === "away" && status === "submitted_away");
  // Soumission : suit le CÔTÉ du viewer, pas son rôle — un commissaire qui
  // joue la rencontre (viewerRole = commissioner) soumet aussi SON côté,
  // sans quoi la double validation ne pourrait jamais aboutir.
  const canSubmitMySide = isCoach || mySide !== null;
  const doubleValidation = data?.competitionRules?.doubleValidation === true;
  const pendingSides =
    doubleValidation && data
      ? pendingSubmissionSides({
          status,
          submittedByHomeAt: data.sheet.submittedByHomeAt ?? null,
          submittedByAwayAt: data.sheet.submittedByAwayAt ?? null,
          forfeitSide: data.sheet.forfeitSide ?? null,
        })
      : [];
  const pendingLabel = pendingSubmissionsLabel(pendingSides, {
    home: home?.name,
    away: away?.name,
  });
  useSheetAutoRefresh(
    data !== null && editable && (isCoach || isCommissioner),
    () => {
      if (!writing.current) void load({ silent: true });
    },
    live ? 5000 : undefined,
  );

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl p-4">
        <p>Chargement de la feuille…</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-3xl p-4">
        <h1 className="mb-3 text-2xl font-bold">Feuille de match</h1>
        <p className="mb-4 text-slate-600">
          Aucune feuille ouverte pour ce match.
        </p>
        {error && (
          <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {openBlock && (
          <div
            className="mb-4 space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
            data-testid="sheet-open-blocked"
          >
            <p className="font-semibold">
              Une rencontre précédente n&apos;est pas encore close
            </p>
            <p>{openBlock.message}</p>
            {openBlock.blocking.length > 0 && (
              <ul className="list-disc pl-5">
                {openBlock.blocking.map((b) => (
                  <li key={b.pairingId}>
                    <Link
                      href={dynamicRoute(`/leagues/pairings/${b.pairingId}/sheet`)}
                      className="underline"
                      data-testid={`sheet-open-blocking-${b.pairingId}`}
                    >
                      {b.label}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {openBlock.canForce && (
              <button
                type="button"
                className="rounded border border-amber-500 bg-white px-3 py-1.5 font-semibold text-amber-900 disabled:opacity-50"
                onClick={() => void createSheet(true)}
                disabled={busy}
                data-testid="open-sheet-force"
              >
                Ouvrir quand même (rencontre reportée)
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
          onClick={() => void createSheet()}
          disabled={busy}
          data-testid="open-sheet"
        >
          Ouvrir la feuille
        </button>
      </main>
    );
  }

  // Une coupe se joue en résurrection : ni fin de match, ni évolutions.
  const friendly = data.competitionKind === "friendly";
  const isCup = isCupCompetition(data.competitionKind);
  const options = live ? [...profile.eventKinds,...recovery] : profile.eventKinds;
  const exhibition = friendly || isCup;
  const inducementsLocked = preMatchInducementsLocked(data);
  // Fiche de roster depuis les noms : en coupe, tout visiteur de la coupe ;
  // en ligue, la porte de la fiche (commissaire ou coach du match).
  const canViewRosters = !friendly && (isCup || data.viewerRole !== "none");

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4" data-testid="match-sheet">
      {available && <div className="sticky top-0 z-30 rounded-xl bg-slate-950 p-2 text-white shadow-lg">
        <div className="flex gap-2">
          {["Classique","Live"].map((label,i)=><button type="button" key={label} aria-pressed={live===Boolean(i)} className="min-h-11 flex-1 rounded-lg font-bold aria-pressed:bg-amber-300 aria-pressed:text-slate-950" onClick={()=>{setLiveMode(i===1);if(i===1)setTab("during")}}>{label}</button>)}
        </div>
        {live && <div className="mt-2 flex items-center justify-between gap-2">
          {([home,away] as const).map((side,i)=><button key={i} type="button" disabled={!canEdit||busy} aria-pressed={team===(i?"away":"home")} onClick={()=>{setTeam(i?"away":"home");setActorPlayerId("");setTargetPlayerId("")}} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-600 px-2 aria-pressed:border-amber-300">
          <TeamLogo slug={side?.roster} logoUrl={side?.logoUrl??null} size={24} title={side?.name}/>
          <span className="flex-1 truncate text-sm">{side?.name}</span><strong className="text-2xl">{i?data.summary.scoreAway:data.summary.scoreHome}</strong>
          </button>)}
        </div>}
      </div>}
      {allowEngine && (isCoach || isCommissioner) && (
        data.sheet.engineImportedAt ? (
          <p className="rounded border bg-emerald-50 p-3 text-sm text-emerald-950">
            Journal issu de la partie en ligne. Vérifiez les joueurs, les blessures et les JDM avant validation.
          </p>
        ) : status === "draft" && !events.length && !data.sheet.forfeitSide ? (
          <details open={enginePending} className="rounded border bg-white p-3 text-sm text-slate-900">
            <summary className="cursor-pointer font-semibold">{enginePending ? "Partie liée · en attente du résultat" : "Remplir depuis une partie en ligne"}</summary>
            <p className="my-2">Les deux équipes et leurs coachs doivent correspondre. La fin de partie remplit le journal sans valider la feuille.</p>
            <div className="flex flex-wrap gap-2">
              {enginePending ? <span>{data.sheet.engineMatchId}</span> :
                <input aria-label="Identifiant de partie" placeholder="Identifiant ou lien /play/…" className="rounded border p-2"
                  value={engineId} onChange={e => setEngineId(e.target.value)} />}
              <button type="button" className="rounded bg-emerald-800 px-3 py-2 text-white disabled:opacity-50"
                disabled={offline.blocked || busy || preDirty || postDirty || (!enginePending && !engineId.trim())}
                onClick={() => connectGame(data.sheet.engineMatchId || engineId.trim().split(/[?#]/)[0].split("/").filter(Boolean).pop() || "")}>
                {enginePending ? "Actualiser le résultat" : "Lier et importer"}
              </button>
              {enginePending && <button type="button" className="underline" disabled={busy || offline.blocked}
                onClick={() => connectGame(null)}>Détacher la partie</button>}
            </div>
          </details>
        ) : null
      )}
      {offline.panel}
      {live && canEdit && <LiveClock key={pairingId} pairingId={pairingId} names={{home:home?.name??"Domicile",away:away?.name??"Extérieur"}} onTurn={syncTurn}/>}
      <div className="flex flex-wrap items-start justify-between gap-2">
        {/* Retour vers la page de la ligue */}
        {data.leagueId ? (
          <Link
            href={dynamicRoute(
              competitionHref(data.competitionKind, data.leagueId),
            )}
            className="inline-block text-sm text-nuffle-bronze hover:underline"
            data-testid="back-to-league"
          >
            {competitionBackLabel(data.competitionKind, data.leagueName)}
          </Link>
        ) : (
          <span />
        )}
        <MatchSheetPdfButton data={data} />
      </div>
      {friendly && (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950">
          <strong>Match amical.</strong> <a className="underline" onClick={() => setLiveMode(false)} href="#effectifs">Voir les deux effectifs</a> · Chaque coach clique sur « Valider ma saisie ». La seconde signature valide le score. Les équipes et les classements restent inchangés.
        </p>
      )}
      {isCup && (
        <p
          data-testid="cup-sheet-notice"
          className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"
        >
          <strong>Coupe — mode résurrection.</strong> La saisie est celle
          d&apos;une ligue, mais la validation n&apos;écrit rien sur les équipes
          : aucun PSP, aucune blessure ni mort conservée, aucun gain d&apos;or,
          de fans, d&apos;évolution ou d&apos;achat. Chaque rencontre se joue
          avec le roster d&apos;inscription, tel quel.
        </p>
      )}
      {isCup && (
        <p
          data-testid="cup-sheet-entry-mode"
          data-mode={profile.mode}
          className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"
        >
          {profile.mode === "simplified" ? (
            <>
              <strong>Saisie simplifiée.</strong> Seuls le forfait, les
              touchdowns, les éliminations sur blocage et sur agression, les
              passes réussies et les interceptions sont demandés : c&apos;est
              tout ce que comptent le classement et les tops de la coupe.
            </>
          ) : (
            <>
              <strong>Saisie complète.</strong> La feuille demande tout le
              détail du match ; seuls le forfait, les touchdowns, les
              éliminations, les passes et les interceptions comptent pour le
              classement et les tops de la coupe.
            </>
          )}{" "}
          <Link
            href={dynamicRoute("/aide#saisie-de-coupe")}
            data-testid="cup-sheet-entry-mode-help"
            className="font-medium text-nuffle-bronze hover:underline"
          >
            Comprendre les deux modes
          </Link>
        </p>
      )}
      {(() => {
        const banner = freshnessBanner({
          freshness: data.snapshotFreshness,
          homeTeamName: home?.name ?? "Domicile",
          awayTeamName: away?.name ?? "Extérieur",
          canEdit,
        });
        return banner ? (
          <SnapshotFreshnessNotice
            banner={banner}
            busy={busy}
            onRefresh={() => void refreshSheet()}
          />
        ) : null;
      })()}
      {data.sameOwner && (
        <p
          data-testid="sheet-same-owner-notice"
          role="note"
          className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs text-slate-700"
        >
          <strong>Les deux équipes appartiennent au même coach.</strong> La
          rencontre peut se jouer et se saisir normalement ; le commissaire en
          est simplement averti.
        </p>
      )}
      {bothSidesOwned && (
        <div
          data-testid="sheet-side-selector"
          role="radiogroup"
          aria-label="Équipe saisie"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-900"
        >
          <span className="font-semibold">Je saisis pour :</span>
          {(["home", "away"] as const).map((side) => {
            const active = mySide === side;
            const submitted =
              status === "both_submitted" ||
              status === `submitted_${side}`;
            return (
              <button
                key={side}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => chooseSide(side)}
                data-testid={`sheet-side-${side}`}
                className={`rounded-md border px-3 py-1.5 font-semibold ${
                  active
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-indigo-300 bg-white text-indigo-900"
                }`}
              >
                {(side === "home" ? home?.name : away?.name) ??
                  (side === "home" ? "Domicile" : "Extérieur")}
                {submitted ? " ✓" : ""}
              </button>
            );
          })}
          <span className="text-indigo-800">
            Chaque équipe se soumet à son tour (« Valider ma saisie »).
          </span>
        </div>
      )}
      {!friendly && doubleValidation && status !== "validated" && (
        <p
          data-testid="sheet-double-validation-notice"
          className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900"
        >
          <strong>Double validation.</strong> Chaque coach soumet la feuille
          (« Valider ma saisie ») avant que le commissaire puisse la valider ;
          sur un forfait, seul le coach non forfaitaire est attendu.
          {pendingLabel && <> {pendingLabel}.</>}
        </p>
      )}
      {/* RÉSUMÉ */}
      <section hidden={live} className="rounded-lg border bg-white p-4">
        <h1 className="mb-2 text-sm font-bold uppercase tracking-wide text-nuffle-bronze">
          Résumé du match
        </h1>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1 text-right">
            <div className="flex items-center justify-end gap-1.5 truncate font-semibold text-nuffle-anthracite">
              <TeamLogo
                slug={home?.roster}
                logoUrl={home?.logoUrl ?? null}
                size={20}
                title={home?.name}
              />
              <span className="truncate">
                <TeamRosterLink
                  competition={isCup ? "cup" : "league"}
                  leagueId={data.leagueId}
                  teamId={home?.teamId ?? ""}
                  canViewRoster={canViewRosters}
                  testIdSuffix="sheet-home"
                >
                  {home?.name ?? "Domicile"}
                </TeamRosterLink>
              </span>
            </div>
            <span
              className="ml-auto mt-1 block h-1 w-12 rounded-full"
              style={{ backgroundColor: data.reference.colors.home.primary }}
            />
            <TeamIdentityBadges team={home} align="right" />
            <TeamValueStrip team={home} align="right" />
            <RegisteredInducementsStrip team={home} side="home" align="right" />
          </div>
          <div
            className="mt-1 shrink-0 rounded border-y-2 bg-nuffle-anthracite px-3 py-1.5 text-lg font-bold text-white"
            data-testid="derived-score"
            style={{
              borderTopColor: data.reference.colors.home.primary,
              borderBottomColor: data.reference.colors.away.primary,
            }}
          >
            {data.summary.scoreHome} – {data.summary.scoreAway}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 truncate font-semibold text-nuffle-anthracite">
              <TeamLogo
                slug={away?.roster}
                logoUrl={away?.logoUrl ?? null}
                size={20}
                title={away?.name}
              />
              <span className="truncate">
                <TeamRosterLink
                  competition={isCup ? "cup" : "league"}
                  leagueId={data.leagueId}
                  teamId={away?.teamId ?? ""}
                  canViewRoster={canViewRosters}
                  testIdSuffix="sheet-away"
                >
                  {away?.name ?? "Extérieur"}
                </TeamRosterLink>
              </span>
            </div>
            <span
              className="mt-1 block h-1 w-12 rounded-full"
              style={{ backgroundColor: data.reference.colors.away.primary }}
            />
            <TeamIdentityBadges team={away} align="left" />
            <TeamValueStrip team={away} align="left" />
            <RegisteredInducementsStrip team={away} side="away" align="left" />
          </div>
        </div>
        <p className="mt-2 text-center text-xs text-slate-500">
          Sorties : {data.summary.casualtiesHome} /{" "}
          {data.summary.casualtiesAway} · Statut :{" "}
          <strong data-testid="sheet-status">
            {STATUS_LABELS[status] ?? status}
          </strong>
        </p>

        {/* Journaliers : equipes a moins de 11 joueurs disponibles. Le
            choix du poste reste editable tant que la feuille n'est pas
            validee (il fige avec le roster a la 1re soumission). */}
        <div className="mt-3 space-y-1.5">
          {profile.journeymanPosition && (
            <>
              <JourneymenPanel
                team={home}
                side="home"
                editable={canEdit}
                onChoose={(index, slug) =>
                  saveJourneymanPosition("home", index, slug)
                }
              />
              <JourneymenPanel
                team={away}
                side="away"
                editable={canEdit}
                onChoose={(index, slug) =>
                  saveJourneymanPosition("away", index, slug)
                }
              />
            </>
          )}
          {/* « Relever le Mort » (Maîtres de la Non-vie) et Contagieux.
              Visible dès qu'un adversaire tué est relevable ; le relevé
              rejoint les pickers d'évènements et s'embauche à l'étape 4
              (gratuitement, ou au prix du poste pour un Contaminé). */}
          {profile.raiseDead && (
            <>
              <RaiseDeadPanel
                team={home}
                side="home"
                editable={canEdit}
                onChoose={(victimId, position) =>
                  saveRaiseDead("home", victimId, position)
                }
              />
              <RaiseDeadPanel
                team={away}
                side="away"
                editable={canEdit}
                onChoose={(victimId, position) =>
                  saveRaiseDead("away", victimId, position)
                }
              />
            </>
          )}
        </div>

        {/* E11 — rosters consultables par chaque coach, y compris celui de
            l'adversaire : « version du match » une fois figée à la 1re
            soumission, état courant avant. */}
        <div id="effectifs" className="mt-3 scroll-mt-24 space-y-1.5">
          <RosterSection
            label={home?.name ?? "Domicile"}
            coachName={home?.coachName}
            rosterName={home?.raceName}
            raw={data.sheet.rosterSnapshotHome}
            livePlayers={home?.players}
            journeymen={home?.journeymen}
            raisedDead={home?.raisedDead}
            roster={home?.roster}
            ruleset={home?.ruleset}
          />
          <RosterSection
            label={away?.name ?? "Extérieur"}
            coachName={away?.coachName}
            rosterName={away?.raceName}
            raw={data.sheet.rosterSnapshotAway}
            livePlayers={away?.players}
            journeymen={away?.journeymen}
            raisedDead={away?.raisedDead}
            roster={away?.roster}
            ruleset={away?.ruleset}
          />
        </div>
      </section>

      {error && (
        <p className="rounded bg-red-50 p-2 text-sm text-red-700">{error}</p>
      )}

      {/* Navigation par phase (onglets). */}
      <nav
        role="tablist"
        aria-label="Phases du match"
        className="flex gap-1 rounded-lg border bg-white p-1"
      >
        {(
          [
            { id: "before", label: "Avant-match" },
            { id: "during", label: "En cours" },
            // Ces deux phases n'existent pas en coupe : rien n'y est
            // persisté, les afficher inviterait à une saisie sans effet.
            ...(exhibition
              ? []
              : ([
                  { id: "after", label: "Fin du match" },
                  { id: "advancements", label: "Évolutions" },
                ] as const)),
          ] as ReadonlyArray<{
            id: "before" | "during" | "after" | "advancements";
            label: string;
          }>
        ).map((t) => {
          const activeTab = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab}
              onClick={() => {setTab(t.id);setLiveMode(false)}}
              data-testid={`tab-${t.id}`}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-2 text-sm font-semibold transition ${
                activeTab
                  ? "bg-nuffle-anthracite text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {t.label}
              {t.id === "during" && events.length > 0 && (
                <span
                  className={`rounded-full px-1.5 text-[10px] font-bold tabular-nums ${
                    activeTab
                      ? "bg-white/20 text-white"
                      : "bg-nuffle-anthracite/10 text-nuffle-anthracite"
                  }`}
                >
                  {events.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* AVANT-MATCH */}
      {(tab === "before" || preDirty) &&
        (isCoach || isCommissioner ? (
          <div hidden={tab !== "before"}>
          <PreMatchPanel
            initial={{
              weatherTable: data.sheet.weatherTable ?? "",
              weather: data.sheet.weather ?? "",
              forfeitSide: data.sheet.forfeitSide ?? null,
              tossWinner: data.sheet.tossWinner ?? null,
              tossChoice: data.sheet.tossChoice ?? null,
              popularityHome: data.sheet.popularityHome ?? null,
              popularityAway: data.sheet.popularityAway ?? null,
              inducementsHome: parseInducements(data.sheet.inducementsHome),
              inducementsAway: parseInducements(data.sheet.inducementsAway),
              prayersHome: parsePrayers(data.sheet.prayersHome),
              prayersAway: parsePrayers(data.sheet.prayersAway),
            }}
            homeName={home?.name ?? "Domicile"}
            awayName={away?.name ?? "Extérieur"}
            homeFans={home?.dedicatedFans ?? null}
            awayFans={away?.dedicatedFans ?? null}
            disabled={!editable}
            onSave={savePreMatch}
            onDirtyChange={setPreDirty}
            reference={data.reference}
            forfeitOnly={profile.preMatch === "forfeit-only"}
            cupBudget={exhibition}
            inducementsLocked={inducementsLocked}
            inducementOrder={data.inducementOrder ?? null}
            onInducementsDone={saveInducementsDone}
          />
          </div>
        ) : (
          <p className="rounded-lg border bg-white p-4 text-sm text-slate-500">
            L&apos;avant-match est réservé aux coachs et au commissaire.
          </p>
        ))}

      {/* AU COURS DU MATCH */}
      {tab === "during" && (
        <section className="relative isolate overflow-hidden rounded-lg border bg-white p-4">
          {/* Voile d'ambiance DERRIÈRE la saisie (z négatif dans un
              contexte isolé) : il colore les marges sans couvrir le texte. */}
          {sheetWeather && weatherEffects && (
            <div className="absolute inset-0 -z-10">
              <WeatherScene
                visual={weatherVisual(sheetWeather.condition)}
                variant="ambient"
              />
            </div>
          )}
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-nuffle-bronze">
            Au cours du match
          </h2>

          {/* Saisie simplifiée : la météo n'est pas demandée — on ne la
              réclame pas, et on ne renvoie pas vers un avant-match qui ne
              la propose plus. Une météo déjà saisie reste rappelée. */}
          {(profile.preMatch === "full" || sheetWeather) && (
            <WeatherReminder
              weather={sheetWeather}
              changingWeather={changingWeather}
              onEditPreMatch={
                canEdit && profile.preMatch === "full"
                  ? () => setTab("before")
                  : undefined
              }
              effectsEnabled={weatherEffects}
              onToggleEffects={toggleWeatherEffects}
            />
          )}

          {/* Bloc de saisie EN PREMIER : éviter de scroller toute la timeline. */}
          {canEdit && (
            <fieldset disabled={busy} className="min-w-0 space-y-2 rounded border bg-slate-50/60 p-3">
              <h3 className="text-xs font-semibold text-slate-600">
                Ajouter un évènement
              </h3>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-2">
                {live && <div className="col-span-2 space-y-3">
                  <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
                    {options.map(o=><button type="button" key={o.value} aria-pressed={kind===o.value}
                      className="min-h-11 rounded-lg border bg-white px-1 text-sm font-semibold aria-pressed:bg-emerald-800 aria-pressed:text-white"
                      onClick={()=>{setKind(o.value);setTargetPlayerId("");setInjurySeverity("");setInjuryStat("")}}>{o.label}</button>)}
                  </div>
                  {eventTeam && <LiveLineup side={eventTeam} selected={actorPlayerId} choose={setActorPlayerId} events={events}/>}
                </div>}
                {profile.halfAndTurn && (
                  <>
                    <label className="text-xs">
                      Mi-temps
                      <select
                        value={eventHalf}
                        onChange={(e) =>
                          setEventHalf(Number(e.target.value) === 2 ? 2 : 1)
                        }
                        data-testid="event-half"
                        className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                      >
                        <option value={1}>1re mi-temps</option>
                        <option value={2}>2e mi-temps</option>
                      </select>
                    </label>
                    <label className="text-xs">
                      Tour
                      <select
                        value={eventTurn}
                        onChange={(e) => setEventTurn(e.target.value)}
                        data-testid="event-turn"
                        className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                      >
                        <option value="">—</option>
                        {Array.from({ length: live ? liveLimit : 8 }, (_, i) => i + 1).map((t) => (
                          <option key={t} value={t}>
                            Tour {t}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                <label hidden={live} className="text-xs">
                  Type
                  <select
                    value={kind}
                    onChange={(e) => {
                      const next = e.target.value as EventKind;
                      setKind(next);
                      // A62 — purge les champs qui ne s'appliquent plus.
                      if (!hasTargetField(next)) setTargetPlayerId("");
                      if (!INJURY_BEARING_KINDS.has(next)) {
                        setInjurySeverity("");
                        setInjuryStat("");
                      }
                    }}
                    data-testid="event-kind"
                    className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                  >
                    {options.map((k) => (
                      <option key={k.value} value={k.value}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  {/* Toutes les éliminations ne rapportent pas de PSP : sans
                      ce rappel, une saisie correcte passe pour une perte de
                      données. */}
                  {profile.kindHints && eventKindHint(kind) && (
                    <span
                      data-testid="event-kind-hint"
                      className="mt-1 block text-[11px] font-normal text-slate-500"
                    >
                      {eventKindHint(kind)}
                    </span>
                  )}
                  {weatherHintForEventKind(sheetWeather, kind) && (
                    <span
                      data-testid="event-weather-hint"
                      className="mt-1 block text-[11px] font-normal text-sky-700"
                    >
                      🌦️ {weatherHintForEventKind(sheetWeather, kind)}
                    </span>
                  )}
                </label>
                <label hidden={live} className="text-xs">
                  Équipe
                  <select
                    value={team}
                    onChange={(e) => {
                      setTeam(e.target.value as "home" | "away");
                      setActorPlayerId("");
                      setTargetPlayerId("");
                    }}
                    className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                  >
                    <option value="home">{home?.name ?? "Domicile"}</option>
                    <option value="away">{away?.name ?? "Extérieur"}</option>
                  </select>
                </label>
                <label className="text-xs">
                  {kind === "other_elim" ? "Joueur éliminé" : "Acteur"}
                  <PlayerSelect
                    team={eventTeam}
                    value={actorPlayerId}
                    onChange={setActorPlayerId}
                    testId="event-actor"
                  />
                </label>
                {/* A62 — cible uniquement pour les évènements qui en portent une. */}
                {TARGET_BEARING_KINDS.has(kind) && (
                  <label className="text-xs">
                    {kind === "crowd_surge"
                      ? "Joueur sorti (équipe adverse)"
                      : "Cible (équipe adverse)"}
                    <PlayerSelect
                      team={team === "home" ? away : home}
                      value={targetPlayerId}
                      onChange={setTargetPlayerId}
                      testId="event-target"
                    />
                  </label>
                )}
                {/* FDM — passe réussie : le réceptionneur est un COÉQUIPIER.
                  Il ne marque pas la Réussite (elle revient au lanceur) mais
                  c'est lui que récompense la Prière à Nuffle « Réception
                  Étourdissante » (1 PSP par réception). */}
                {profile.passReceiver && RECEIVER_BEARING_KINDS.has(kind) && (
                  <label className="text-xs">
                    Réceptionneur (même équipe)
                    <PlayerSelect
                      team={eventTeam}
                      value={targetPlayerId}
                      onChange={setTargetPlayerId}
                      testId="event-receiver"
                    />
                  </label>
                )}
                {/* A56 — résultat de la table de coup d'envoi (2D6). */}
                {kind === "kickoff" && (
                  <label className="text-xs">
                    Évènement de coup d'envoi
                    <select
                      value={kickoffEvent}
                      onChange={(e) => setKickoffEvent(e.target.value)}
                      data-testid="event-kickoff-event"
                      className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                    >
                      <option value="">—</option>
                      {KICKOFF_EVENT_OPTIONS.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {/* A59/A61 — blessure saisissable aussi sur Sortie Public et Agression. */}
                {profile.injuryDetails && INJURY_BEARING_KINDS.has(kind) && (
                  <label className="text-xs">
                    Gravité de la blessure
                    <select
                      value={injurySeverity}
                      onChange={(e) => {
                        setInjurySeverity(e.target.value);
                        if (e.target.value !== "stat_loss") setInjuryStat("");
                      }}
                      data-testid="event-injury-severity"
                      className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                    >
                      {INJURY_SEVERITY_OPTIONS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {/* A68 — Séquelle : choisir la caractéristique affectée. */}
                {profile.injuryDetails &&
                  INJURY_BEARING_KINDS.has(kind) &&
                  injurySeverity === "stat_loss" && (
                    <label className="text-xs">
                      Caractéristique affectée
                      <select
                        value={injuryStat}
                        onChange={(e) => setInjuryStat(e.target.value)}
                        data-testid="event-injury-stat"
                        className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                      >
                        <option value="">—</option>
                        {INJURY_STAT_OPTIONS.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
              </div>
              <button
                type="button"
                className="min-h-12 w-full rounded bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-50"
                onClick={() => void addEvent()}
                disabled={
                  enginePending || busy || ((kind==="ko"||kind==="ko_return")&&!actorPlayerId) ||
                  (profile.injuryDetails &&
                    injurySeverity === "stat_loss" &&
                    !injuryStat)
                }
                data-testid="add-event"
              >
                Ajouter l&apos;évènement
              </button>
              {possibleDuplicate?.payload === formattedEventPayload && (
                <div role="alert" className="space-y-2 rounded border border-amber-400 bg-amber-50 p-2 text-sm">
                  <p>Un évènement similaire figure déjà dans le journal. Gardez les deux entrées si elles correspondent à deux actions distinctes.</p>
                  {duplicateInJournal && (
                    <p className="font-medium">
                      {[
                        profile.eventKinds.find(({ value }) => value === duplicateInJournal.kind)?.label,
                        duplicateInJournal.team === "home" ? home?.name : away?.name,
                        duplicateInJournal.actorPlayerId && playerName(
                          duplicateInJournal.team === "home" ? home : away,
                          duplicateInJournal.actorPlayerId,
                        ),
                        duplicateInJournal.meta?.turn && `tour ${duplicateInJournal.meta.turn}`,
                      ].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="rounded border px-2 py-1" onClick={() => setPossibleDuplicate(null)}>
                      Annuler l’ajout
                    </button>
                    <button type="button" className="rounded border px-2 py-1" disabled={busy} onClick={() => void addEvent(possibleDuplicate.id)}>
                      Ajouter une action distincte
                    </button>
                  </div>
                </div>
              )}
            </fieldset>
          )}

          {/* Timeline chronologique (colorée par équipe). */}
          <div className={canEdit ? "mt-4" : ""}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Timeline
            </h3>
            {timeline.length === 0 ? (
              <p className="text-sm text-slate-500">Aucun évènement saisi.</p>
            ) : (
              <ol
                className="relative space-y-1 border-l-2 border-slate-200 pl-3"
                data-testid="events-list"
              >
                {timeline.map(({ ev, m }, idx) => {
                  const evTeam = ev.team === "home" ? home : away;
                  // Libellé du profil d'abord (« Élimination sur Agression » en
                  // saisie simplifiée), sinon celui de la ligue : un évènement
                  // saisi dans l'autre mode reste lisible.
                  // « Élimination sur Agression » ne qualifie qu'une agression
                  // qui SORT sa cible : une agression saisie en complet sans
                  // blessure garde son libellé de ligue.
                  const leagueLabel = EVENT_KINDS.find(
                    (k) => k.value === ev.kind,
                  )?.label;
                  const aggressionWithoutElimination =
                    ev.kind === "aggression" &&
                    !ev.injurySeverity &&
                    !isMarkedEliminated(ev.meta);
                  const kindLabel =
                    (aggressionWithoutElimination
                      ? leagueLabel
                      : (profile.eventKinds.find((k) => k.value === ev.kind)
                          ?.label ?? leagueLabel)) ?? ev.kind;
                  const accent =
                    ev.team === "home"
                      ? data.reference.colors.home.primary
                      : ev.team === "away"
                        ? data.reference.colors.away.primary
                        : "#94a3b8";
                  const prevHalf =
                    idx > 0 ? (timeline[idx - 1].m.half ?? 1) : null;
                  const curHalf = m.half ?? 1;
                  // Pas de séparateur qu'aucune saisie n'a renseigné : en
                  // saisie simplifiée, les mi-temps ne sont pas demandées.
                  const showHalfDivider =
                    curHalf !== prevHalf && (profile.halfAndTurn || hasHalves);
                  return (
                    <li key={ev.id} className="space-y-1">
                      {showHalfDivider && (
                        <div className="-ml-3 flex items-center gap-2 pt-1 text-[11px] font-bold uppercase tracking-wide text-nuffle-bronze">
                          <span className="h-2 w-2 rounded-full bg-nuffle-bronze" />
                          {curHalf === 2 ? "2e mi-temps" : "1re mi-temps"}
                        </div>
                      )}
                      <div
                        className="flex items-center justify-between gap-2 rounded border border-l-4 bg-white px-2 py-1.5 text-sm"
                        style={{ borderLeftColor: accent }}
                      >
                        <span className="min-w-0">
                          {m.turn ? (
                            <span
                              className="mr-1.5 inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white"
                              style={{ backgroundColor: accent }}
                            >
                              T{m.turn}
                            </span>
                          ) : null}
                          <strong>{kindLabel}</strong>
                          {/* A56 — affiche le résultat du coup d'envoi. */}
                          {ev.kind === "kickoff" && ev.meta?.kickoffEvent
                            ? ` : ${kickoffEventLabel(ev.meta.kickoffEvent)}`
                            : ""}
                          {ev.team ? ` · ${evTeam?.name ?? ev.team}` : ""}
                          {ev.actorPlayerId
                            ? ` — ${playerName(evTeam, ev.actorPlayerId)}`
                            : ""}
                          {ev.targetPlayerId
                            ? ` → ${playerName(
                                // FDM — le réceptionneur d'une passe est dans
                                // l'équipe de l'acteur, pas dans l'équipe
                                // adverse comme une cible ordinaire.
                                RECEIVER_BEARING_KINDS.has(ev.kind)
                                  ? evTeam
                                  : ev.team === "home"
                                    ? away
                                    : home,
                                ev.targetPlayerId,
                              )}`
                            : ""}
                          {/* Agression saisie en simplifié : sortie marquée,
                              sans gravité — jamais une gravité inventée. */}
                          {!ev.injurySeverity &&
                          ev.kind === "aggression" &&
                          isMarkedEliminated(ev.meta)
                            ? " [Sortie]"
                            : ""}
                          {ev.injurySeverity
                            ? ` [${injurySeverityLabel(ev.injurySeverity)}${
                                ev.injurySeverity === "stat_loss" &&
                                ev.meta?.stat
                                  ? ` ${injuryStatLabel(ev.meta.stat)}`
                                  : ""
                              }]`
                            : ""}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            className="min-h-11 shrink-0 px-2 text-sm text-red-700"
                            onClick={() => removeEvent(ev.id)}
                            disabled={busy}
                          >
                            retirer
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          {data.summary.injuries.length > 0 && (
            <div className="mt-3 text-xs text-slate-600">
              <div className="mb-1 font-semibold">Blessures</div>
              <ul className="space-y-0.5">
                {data.summary.injuries.map((inj, i) => (
                  <li key={i}>
                    {playerName(
                      inj.side === "home" ? home : away,
                      inj.playerId,
                    )}{" "}
                    — {injurySeverityLabel(inj.severity)}
                    {inj.cause ? ` (${eventCauseLabel(inj.cause)})` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* FIN DU MATCH — hors coupe (aucun effet d'après-match). */}
      {!exhibition &&
        (tab === "after" || postDirty) &&
        (isCoach || isCommissioner ? (
          <div hidden={tab !== "after"} className="space-y-3">
            {/* Haine (X) : le D6 est lancé SERVEUR à la validation. Sans ce
            panneau, le trait apparaîtrait sur la fiche du joueur sans
            explication — et un jet raté ne laisserait aucune trace. Il vit
            ici (conséquences d'après-match) et non sous « Évolutions » : le
            trait ne coûte pas de PSP et ne se choisit pas. */}
            {/* Avant le jet : quel mot-clé sera haï. Un adversaire en porte
            souvent plusieurs (un Zombie est Humain, Mort-Vivant ET Zombie) et
            le défaut — le premier — n'est pas forcément celui que le coach
            veut. Disparaît une fois la feuille validée : le jet a tranché. */}
            <HateKeywordChoices
              candidates={data.hateCandidates ?? []}
              playerLabel={(id) =>
                playerName(home, id) !== id
                  ? playerName(home, id)
                  : playerName(away, id)
              }
              teamLabel={(side) =>
                side === "home"
                  ? (home?.name ?? "Domicile")
                  : (away?.name ?? "Extérieur")
              }
              canEdit={() => canEdit}
              onChoose={saveHateChoice}
            />
            <HateRollsRecap
              rolls={data.hateRolls ?? []}
              teamNames={hateTeamNames}
              ruleset={home?.ruleset ?? away?.ruleset}
            />
            <PostMatchPanel
              isCommissioner={isCommissioner}
              initial={{
                winningsHomeManual: data.sheet.winningsHomeManual ?? null,
                winningsAwayManual: data.sheet.winningsAwayManual ?? null,
                dedicatedFansDeltaHome: data.sheet.dedicatedFansDeltaHome ?? 0,
                dedicatedFansDeltaAway: data.sheet.dedicatedFansDeltaAway ?? 0,
                rankingBonusHome: data.sheet.rankingBonusHome ?? null,
                rankingBonusAway: data.sheet.rankingBonusAway ?? null,
                sppBonus: parseSppBonus(data.sheet.sppBonus),
                motmPlayerIds: parseMotm(data.sheet.motmPlayerIds),
                costlyErrorsHome: parseCostlyErrors(
                  data.sheet.costlyErrorsHome,
                ),
                costlyErrorsAway: parseCostlyErrors(
                  data.sheet.costlyErrorsAway,
                ),
                purchasesHome: parsePurchases(data.sheet.purchasesHome),
                purchasesAway: parsePurchases(data.sheet.purchasesAway),
                firedPlayerIds: parseArray<unknown>(
                  data.sheet.firedPlayerIds,
                ).filter((s): s is string => typeof s === "string"),
              }}
              home={home}
              away={away}
              disabled={!editable}
              onSave={savePostMatch}
              onDirtyChange={setPostDirty}
              computedSpp={computedSpp}
              autoWinnings={{
                home: data.sheet.winningsHome ?? 0,
                away: data.sheet.winningsAway ?? 0,
              }}
              journeymanHireCost={journeymanHireCost}
              purchaseOptions={data.reference.purchases}
              onGoToAdvancements={() => setTab("advancements")}
            />
          </div>
        ) : (
          <p className="rounded-lg border bg-white p-4 text-sm text-slate-500">
            La fin de match est réservée aux coachs et au commissaire.
          </p>
        ))}

      {/* ÉVOLUTIONS DES JOUEURS — hors coupe (aucun PSP gagné). */}
      {!exhibition && tab === "advancements" && (
        <section
          className="space-y-3 rounded-lg border bg-white p-4"
          data-testid="advancements-panel"
        >
          <h2 className="text-sm font-bold uppercase tracking-wide text-nuffle-bronze">
            Évolutions des joueurs
          </h2>

          {/* Règle : la saisie fait partie de la feuille, l'application
              au roster n'a lieu qu'à la validation commissaire. */}
          <div className="flex gap-2 rounded border-l-4 border-nuffle-gold bg-nuffle-gold/5 px-3 py-2 text-xs text-slate-700">
            <span aria-hidden>🛡️</span>
            <p>
              La saisie des évolutions{" "}
              <strong>fait partie de la feuille de match</strong> : choisis-les
              ici avec tes PSP projetés, puis « Valider ma saisie » couvre le
              match dans son ensemble (fin de match et évolutions comprises).
              Rien n&apos;est appliqué aux rosters avant la{" "}
              <strong>validation du commissaire</strong>.
            </p>
          </div>

          {status === "validated" ? (
            <div className="space-y-3">
              {/* Récap de ce qui a été appliqué à la validation. */}
              <StagedAdvancementsRecap
                entries={stagedHome}
                players={home?.players ?? []}
                title={`Évolutions saisies — ${home?.name ?? "Domicile"}`}
                ruleset={home?.ruleset}
              />
              <StagedAdvancementsRecap
                entries={stagedAway}
                players={away?.players ?? []}
                title={`Évolutions saisies — ${away?.name ?? "Extérieur"}`}
                ruleset={away?.ruleset}
              />
              {isCommissioner ? (
                <div
                  className="space-y-3"
                  data-testid="commissioner-post-advancements"
                >
                  <p className="text-sm text-slate-600">
                    Le match est validé. En tant que commissaire, tu peux encore
                    appliquer les évolutions en attente des deux équipes.
                  </p>
                  {home?.teamId ? (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {home?.name ?? "Domicile"}
                      </h3>
                      <AdvancementEditor
                        teamId={home.teamId}
                        emptyLabel="Aucun joueur de cette équipe n'a d'évolution en attente."
                      />
                    </div>
                  ) : null}
                  {away?.teamId ? (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {away?.name ?? "Extérieur"}
                      </h3>
                      <AdvancementEditor
                        teamId={away.teamId}
                        emptyLabel="Aucun joueur de cette équipe n'a d'évolution en attente."
                      />
                    </div>
                  ) : null}
                </div>
              ) : myTeamId ? (
                <div className="space-y-3">
                  <p className="text-sm text-slate-600">
                    Le match est validé. S&apos;il reste des PSP à dépenser, tu
                    peux encore faire évoluer tes joueurs ici.
                  </p>
                  {/* Édition inline (composant partagé avec la page level-up). */}
                  <AdvancementEditor
                    teamId={myTeamId}
                    emptyLabel="Aucun joueur de ton équipe n'a d'évolution en attente."
                  />
                  <a
                    href={`/me/teams/${myTeamId}/level-up`}
                    data-testid="goto-advancements"
                    className="inline-flex items-center gap-1 text-xs font-medium text-nuffle-bronze hover:text-nuffle-gold"
                  >
                    Voir toutes les évolutions de mon équipe →
                  </a>
                </div>
              ) : null}
            </div>
          ) : isCommissioner ? (
            <div className="space-y-3" data-testid="commissioner-advancements">
              <p className="text-sm text-slate-600">
                En tant que commissaire, tu peux saisir et corriger les
                évolutions des <strong>deux équipes</strong> (appliquées aux
                rosters à ta validation).
              </p>
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {home?.name ?? "Domicile"}
                </h3>
                <SheetAdvancementsEditor
                  pairingId={pairingId}
                  teamId={home?.teamId ?? ""}
                  ruleset={home?.ruleset ?? "season_3"}
                  roster={home?.roster}
                  players={home?.players ?? []}
                  journeymen={sheetHirables(home)}
                  computedSpp={computedSpp}
                  sppBonus={sppBonusEntries}
                  staged={stagedHome}
                  disabled={busy}
                  onChange={(next) => void saveAdvancements("home", next)}
                />
              </div>
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {away?.name ?? "Extérieur"}
                </h3>
                <SheetAdvancementsEditor
                  pairingId={pairingId}
                  teamId={away?.teamId ?? ""}
                  ruleset={away?.ruleset ?? "season_3"}
                  roster={away?.roster}
                  players={away?.players ?? []}
                  journeymen={sheetHirables(away)}
                  computedSpp={computedSpp}
                  sppBonus={sppBonusEntries}
                  staged={stagedAway}
                  disabled={busy}
                  onChange={(next) => void saveAdvancements("away", next)}
                />
              </div>
            </div>
          ) : myTeamId && mySide ? (
            <div className="space-y-3">
              {mySideSubmitted ? (
                <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Ta saisie est validée : les évolutions sont figées avec le
                  reste de la feuille. Utilise « Reprendre la saisie » pour les
                  modifier.
                </p>
              ) : null}
              <SheetAdvancementsEditor
                key={mySide}
                pairingId={pairingId}
                teamId={
                  (mySide === "home" ? home?.teamId : away?.teamId) ?? myTeamId
                }
                ruleset={
                  (mySide === "home" ? home?.ruleset : away?.ruleset) ??
                  "season_3"
                }
                roster={mySide === "home" ? home?.roster : away?.roster}
                players={
                  (mySide === "home" ? home?.players : away?.players) ?? []
                }
                journeymen={sheetHirables(mySide === "home" ? home : away)}
                computedSpp={computedSpp}
                sppBonus={sppBonusEntries}
                staged={myStaged}
                disabled={mySideSubmitted || busy}
                onChange={(next) => void saveAdvancements(mySide, next)}
              />
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              Les évolutions sont saisies par chaque coach sur sa propre équipe,
              pendant la saisie de la feuille.
            </p>
          )}
        </section>
      )}

      {/* Actions de workflow */}
      <section className="flex flex-wrap gap-2">
        {canSubmitMySide && status !== "validated" && (
          <>
            <button
              type="button"
              className="rounded bg-green-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              onClick={submit}
              disabled={enginePending || offline.blocked || busy || preDirty || postDirty}
              data-testid="submit-sheet"
            >
              {bothSidesOwned && mySide
                ? `Valider la saisie de ${
                    (mySide === "home" ? home?.name : away?.name) ??
                    (mySide === "home" ? "Domicile" : "Extérieur")
                  }`
                : "Valider ma saisie"}
            </button>
            <button
              type="button"
              className="rounded bg-slate-300 px-4 py-2 text-sm disabled:opacity-50"
              onClick={unsubmit}
              disabled={busy}
              data-testid="unsubmit-sheet"
            >
              Reprendre la saisie
            </button>
          </>
        )}
        {isCommissioner && status !== "validated" && (
          <>
            <button
              type="button"
              className="rounded bg-amber-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              onClick={validate}
              disabled={enginePending || offline.blocked || busy || preDirty || postDirty || pendingSides.length > 0}
              title={pendingLabel || undefined}
              data-testid="validate-sheet"
            >
              Valider le match (commissaire)
            </button>
            {pendingSides.length > 0 && (
              <p
                data-testid="validate-sheet-pending"
                className="self-center text-xs text-slate-600"
              >
                Double validation — {pendingLabel}.
              </p>
            )}
          </>
        )}
        {status === "validated" && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="rounded bg-green-50 px-3 py-2 text-sm text-green-700">
              Match validé ✓ — classement et équipes mis à jour.
            </p>
            {myTeamId && (
              <a
                href={`/me/teams/${myTeamId}/level-up`}
                data-testid="goto-progressions"
                className="rounded border border-nuffle-gold px-3 py-2 text-sm font-medium text-nuffle-anthracite hover:bg-nuffle-gold/10"
              >
                Progressions de mon équipe →
              </a>
            )}
          </div>
        )}
      </section>

      {/* Invalidation post-validation (commissaire). */}
      {isCommissioner && status === "validated" && (
        <section className="rounded-lg border border-red-200 bg-red-50 p-3">
          <h2 className="mb-2 text-sm font-semibold">Corriger ce match</h2>
          <InvalidateControl
            canInvalidate={canInval.ok}
            reasonClosed={canInval.reason}
            deadCount={deadCount}
            firedCount={firedCount}
            onInvalidate={invalidate}
          />
        </section>
      )}
    </main>
  );
}
