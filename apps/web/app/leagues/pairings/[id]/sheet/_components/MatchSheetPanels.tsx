"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  EXPENSIVE_MISTAKE_LABELS_FR,
  EXPENSIVE_MISTAKES_THRESHOLD,
  expensiveMistakeLoss,
  expensiveMistakeOutcome,
  type ExpensiveMistakeOutcome,
  PRAYERS_TABLE,
} from "@bb/game-engine";
import {
  budgetDetailLabel,
  effectiveSideBudget,
} from "../inducement-budget";
import { useSheetDraft, type SheetSave } from "../use-sheet-draft";

function DraftConflict({ draft }: {
  draft: {
    conflict: Record<string, unknown> | null;
    values: Record<string, unknown>;
    resolve: (fields: Record<string, unknown>, keepLocal: boolean) => void;
  };
}) {
  const { conflict, values, resolve } = draft;
  if (!conflict) return null;
  const display = (value: unknown) => value == null ? "Vide" : (typeof value === "object" ? JSON.stringify(value) : String(value));
  return (
    <div role="alert" className="mt-3 space-y-2 rounded border border-amber-400 bg-amber-50 p-3 text-sm">
      <p>La feuille a changé pendant votre saisie.</p>
      <ul>
        {Object.entries(conflict).map(([field, saved]) => (
          <li key={field}>{field} · votre saisie {display(values[field])} · enregistré {display(saved)}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded border px-2 py-1" onClick={() => resolve(conflict, true)}>Garder ma saisie</button>
        <button type="button" className="rounded border px-2 py-1" onClick={() => resolve(conflict, false)}>Utiliser la version enregistrée</button>
      </div>
    </div>
  );
}

// Refonte mobile-first — panneaux de saisie d'une feuille de match de
// ligue physique. Sections AVANT-MATCH / FIN DU MATCH calquees sur la
// feuille de match officielle Blood Bowl. Composants presentational :
// ils gerent un etat local seede par `initial` et appellent `onSave`
// (la page parent fait l'appel API). Responsive : 1 colonne mobile ->
// 2 colonnes home/away des `sm`.

const WINNINGS_PER_POPULARITY = 10_000;

/** Formate un montant en po (1 200 000 -> "1 200 k"). */
export function formatGold(po: number): string {
  if (Math.abs(po) >= 1_000) {
    return `${Math.round(po / 1_000).toLocaleString("fr-FR")} k`;
  }
  return `${po.toLocaleString("fr-FR")} po`;
}

export interface SheetPlayer {
  id: string;
  number: number;
  name: string;
  /** Slug technique de la position (ex: "gnome_belluaire_gnome"). */
  position: string;
  /** Nom d'affichage lisible (ex: "Belluaire Gnome"). Fallback : slug. */
  positionName?: string;
  dead: boolean;
  missNextMatch: boolean;
  spp: number;
  /** Compétences actuelles (CSV de slugs) — staging des évolutions. */
  skills?: string | null;
  /** Nombre d'avancements déjà pris (coût du prochain palier). */
  advancementsTaken?: number;
  /** Caractéristiques courantes (fiche joueur du staging). */
  stats?: {
    ma: number;
    st: number;
    ag: number;
    pa: number | null;
    av: number;
  };
}

/** Nom de position lisible d'un joueur (fallback : slug technique). */
function playerPositionName(p: SheetPlayer): string {
  return p.positionName ?? p.position;
}

/**
 * Journalier dérivé côté serveur (équipe à moins de 11 joueurs
 * disponibles). Joueur synthétique : id `journeyman-<side>-<n>`,
 * sélectionnable dans les évènements mais jamais persisté au roster.
 */
export interface SheetJourneyman {
  id: string;
  number: number;
  name: string;
  position: string;
  positionName: string;
  stats?: {
    ma: number;
    st: number;
    ag: number;
    pa: number | null;
    av: number;
  };
  skills?: string;
  /**
   * Valeur du journalier en po (coût de son poste) : compte dans la VEA du
   * match, et sert de base au prix de recrutement en fin de match.
   */
  cost?: number;
}

/**
 * Star Player ENGAGÉ en coup de pouce sur cette feuille. Joueur synthétique
 * comme le journalier (id `star-<side>-<slug>`) : il joue le match — donc
 * sélectionnable comme acteur ou cible d'évènement — mais n'est jamais
 * persisté au roster.
 */
export interface SheetStarPlayer {
  id: string;
  number: number;
  name: string;
  position: string;
  positionName: string;
  stats?: {
    ma: number;
    st: number;
    ag: number;
    pa: number | null;
    av: number;
  };
  skills?: string;
  slug?: string;
  cost?: number;
  /**
   * Coupe — Star Player du roster D'INSCRIPTION (acheté à la création de
   * l'équipe). Optionnel : absent des réponses antérieures.
   */
  registered?: boolean;
}

/** Règle qui fait naître un joueur relevé pendant le match. */
export type RaiseSource = "masters_of_undeath" | "plague_ridden";

/**
 * Trois-quart RELEVÉ pendant le match — mort relevé (règle spéciale Maîtres
 * de la Non-vie) ou Contaminé (Trait Contagieux). Joueur synthétique comme le
 * journalier (id `raised-<side>-1`) : il joue le match en réserve —
 * sélectionnable comme acteur ou cible d'évènement, Joueur du Match,
 * évolution à l'étape 3 — et rejoint le roster s'il est recruté à l'étape 4
 * (achat `raised_dead`) : gratuitement pour un mort relevé, au prix du poste
 * pour un Contaminé.
 */
export interface SheetRaisedDead {
  id: string;
  number: number;
  /** Le mort garde son nom : il a juste changé de maillot. */
  name: string;
  position: string;
  positionName: string;
  stats?: {
    ma: number;
    st: number;
    ag: number;
    pa: number | null;
    av: number;
  };
  skills?: string;
  /** Valeur du poste (po) — recrutement gratuit, valeur pleine en VE. */
  cost?: number;
  /** Adversaire relevé (id de feuille). */
  victimId: string;
  /** Règle qui l'a fait naître (optionnel : rétro-compat API = mort relevé). */
  source?: RaiseSource;
  /** Prix de l'embauche d'après-match, hors évolution (0 = gratuit). */
  hireCost?: number;
}

/**
 * Ce que la feuille sait du relevé pour une équipe qui dispose d'une règle
 * (Maîtres de la Non-vie et/ou Contagieux) : ses règles, les adversaires tués
 * relevables (chacun avec la règle qui l'y autorise), les postes de
 * Trois-quart au choix, le choix stocké, et si l'embauche est encore possible
 * (liste d'équipe < 16 une fois les morts de ce match retirés).
 */
export interface RaiseDeadInfo {
  /** Optionnel : rétro-compat avec un serveur antérieur (= Maîtres). */
  sources?: RaiseSource[];
  victims: {
    id: string;
    number: number;
    name: string;
    positionName: string;
    source?: RaiseSource;
  }[];
  positions: { slug: string; name: string }[];
  choice: { victimId: string; position: string | null } | null;
  canHire: boolean;
}

/** Vocabulaire d'un relevé selon la règle qui l'a fait naître. */
export interface RaisedDeadWording {
  /** Emoji du relevé dans les pickers, la timeline et les rappels. */
  emoji: string;
  /** Nom de la règle. */
  rule: string;
  /** Le relevé lui-même (« Mort relevé », « Contaminé »). */
  noun: string;
  /** Libellé du type d'achat d'après-match. */
  purchaseLabel: string;
  /** Embauche gratuite (Maîtres) ou au prix du poste (Contagieux). */
  free: boolean;
}

/**
 * Sans source (serveur antérieur), le relevé est un mort relevé par Maîtres
 * de la Non-vie : c'est la seule règle que ce serveur connaissait.
 */
export function raisedDeadWording(
  source: RaiseSource | null | undefined,
): RaisedDeadWording {
  if (source === "plague_ridden") {
    return {
      emoji: "☣️",
      rule: "Contagieux",
      noun: "Contaminé",
      purchaseLabel: "Contaminé (prix du poste)",
      free: false,
    };
  }
  return {
    emoji: "🧟",
    rule: "Maîtres de la Non-vie",
    noun: "Mort relevé",
    purchaseLabel: "Mort relevé (gratuit)",
    free: true,
  };
}

export interface SheetTeam {
  teamId: string;
  name: string;
  roster: string;
  /** Logo uploadé par le coach (null => logo dérivé du roster). */
  logoUrl?: string | null;
  /** Ruleset de l'équipe (catalogue de compétences du staging). */
  ruleset?: string;
  raceName: string;
  coachName: string;
  teamValue: number;
  currentValue: number;
  treasury: number;
  /** Fans dévoués de l'équipe (1-6). Optionnel : rétro-compat API. */
  dedicatedFans?: number;
  /**
   * Staff FIGÉ au début du match (relances, pom-pom girls, assistants,
   * apothicaire). Optionnel : rétro-compat API pré-gel complet.
   */
  staff?: {
    rerolls: number;
    cheerleaders: number;
    assistants: number;
    apothecary: boolean;
  };
  players: SheetPlayer[];
  /** Journaliers dérivés (optionnel : rétro-compat API). */
  journeymen?: SheetJourneyman[];
  /** Postes de lineman offerts au choix du coach. */
  journeymenOptions?: { slug: string; name: string }[];
  /** Poste choisi sur la feuille pour tous les journaliers (null = défaut). */
  journeymenChoice?: string | null;
  /**
   * Poste EFFECTIF de chaque journalier, dans l'ordre de `journeymen`.
   * Optionnel : rétro-compat avec un serveur antérieur au choix par rang.
   */
  journeymenChoices?: string[];
  /** Star Players engagés en coup de pouce (optionnel : rétro-compat API). */
  starPlayersHired?: SheetStarPlayer[];
  /**
   * « Relever le Mort » / Contagieux — présent seulement pour une équipe qui
   * dispose d'une règle de relevé (optionnel : rétro-compat API).
   */
  raiseDead?: RaiseDeadInfo;
  /** Trois-quart relevé pendant ce match, s'il y en a un. */
  raisedDead?: SheetRaisedDead | null;
  /**
   * Coupe en mode `build` : coups de pouce achetés à la création, figés au
   * roster d'inscription (rappel, pas de saisie). Optionnel : rétro-compat.
   */
  registeredInducements?: RegisteredInducement[];
}

/** Coup de pouce acheté à la création d'une équipe de coupe. */
export interface RegisteredInducement {
  slug: string;
  name: string;
  quantity: number;
  unitCost: number;
}

/**
 * Rappel en LECTURE SEULE des coups de pouce achetés à la création (coupe en
 * mode `build`) : ils valent pour la rencontre, sans rien à saisir. Rendu
 * dans l'en-tête de l'équipe, donc visible dans les deux modes de saisie.
 */
export function RegisteredInducementsStrip({
  team,
  side,
  align = "left",
}: {
  team: SheetTeam | null;
  side: "home" | "away";
  align?: "left" | "right";
}) {
  const list = team?.registeredInducements;
  if (!list) return null;
  return (
    <p
      data-testid={`registered-inducements-${side}`}
      className={`mt-1 text-[11px] text-slate-500 ${align === "right" ? "text-right" : ""}`}
      title="Coups de pouce achetés à la création de l'équipe : ils valent pour chaque rencontre de la coupe."
    >
      🎁{" "}
      {list.length === 0
        ? "Aucun coup de pouce"
        : list.map((i) => `${i.name} ×${i.quantity}`).join(" · ")}
    </p>
  );
}

// ───────────────────────────── DONNÉES DE RÉFÉRENCE ──────────────────────────
// Catalogues fournis par le serveur (cf. getMatchSheet) : tables météo,
// coups de pouce officiels, star players par équipe, budgets par équipe.

export interface WeatherResult {
  roll: number;
  condition: string;
  description: string;
}
export interface WeatherTable {
  id: string;
  name: string;
  results: WeatherResult[];
}
export interface InducementOption {
  slug: string;
  name: string;
  cost: number;
  maxQuantity: number;
  description: string;
  /** A53 — prix variable (ex: Mercenaires) : coût saisi par le coach. */
  variableCost?: boolean;
}
export interface StarPlayerOption {
  slug: string;
  name: string;
  cost: number;
  specialRule?: string;
}
export interface TeamBudget {
  ctv: number;
  treasury: number;
  pettyCash: number;
  maxBudget: number;
  /**
   * Composition du budget (serveur récent) : écart de VEA, dépense adverse
   * STOCKÉE, trésorerie mobilisable. Optionnels pour rétro-compat.
   */
  ctvGap?: number;
  opponentSpent?: number;
  treasuryAllowance?: number;
}
export interface TeamColors {
  primary: string;
  secondary: string;
}
/** Un poste du roster proposé à l'embauche, avec son prix catalogue. */
export interface PurchasePositionOption {
  slug: string;
  name: string;
  /** Prix de recrutement en po (déjà converti depuis les kpo du catalogue). */
  cost: number;
  currentCount: number;
  maxCount: number;
  /** Faux si le quota du poste OU l'effectif du format est atteint. */
  canAdd: boolean;
}

/** Un élément de staff proposé, avec son prix d'APRÈS-MATCH. */
export interface PurchaseStaffOption {
  kind: StaffKind | "reroll";
  name: string;
  /** Relance : prix de construction × 2 (règle BB de l'achat post-création). */
  cost: number;
  currentCount: number;
  maxCount: number;
  canAdd: boolean;
}

export interface PurchaseOptions {
  positions: PurchasePositionOption[];
  staff: PurchaseStaffOption[];
}

export interface MatchSheetReference {
  weatherTables: WeatherTable[];
  inducements: { home: InducementOption[]; away: InducementOption[] };
  starPlayers: { home: StarPlayerOption[]; away: StarPlayerOption[] };
  budget: {
    home: TeamBudget;
    away: TeamBudget;
    /** Côté à la VEA la plus haute (achète en premier), `null` à égalité. */
    favorite?: "home" | "away" | null;
  };
  /**
   * Postes et staff achetables à l'étape 4 (EMBAUCHES), avec leur prix et
   * leur quota. Optionnel : une feuille servie par un serveur antérieur à ce
   * catalogue retombe sur la saisie libre.
   */
  purchases?: { home: PurchaseOptions; away: PurchaseOptions };
  colors: { home: TeamColors; away: TeamColors };
}

/**
 * Ordre d'achat des coups de pouce (servi par la feuille) : le favori achète
 * d'abord et confirme ; tant qu'il ne l'a pas fait, le budget de l'outsider
 * est provisoire. Indicatif, jamais bloquant.
 */
export interface InducementOrderView {
  favorite: "home" | "away" | null;
  favoriteDone: boolean;
  waitingFor: "home" | "away" | null;
  provisionalSide: "home" | "away" | null;
}

/** Badge race + coach affiché sous le nom d'équipe (RÉSUMÉ). */
export function TeamIdentityBadges({
  team,
  align = "left",
}: {
  team: SheetTeam | null;
  align?: "left" | "right";
}) {
  if (!team) return null;
  return (
    <div
      className={`mt-1 flex flex-wrap items-center gap-1 ${
        align === "right" ? "justify-end" : ""
      }`}
    >
      {team.raceName && (
        <span className="inline-flex items-center rounded-full bg-nuffle-gold/15 px-2 py-0.5 text-[11px] font-semibold text-nuffle-anthracite ring-1 ring-inset ring-nuffle-gold/40">
          {team.raceName}
        </span>
      )}
      {team.coachName && (
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          <span aria-hidden>🎲</span>
          {team.coachName}
        </span>
      )}
    </div>
  );
}

/** Bandeau TV (VE/VEA) + trésorerie d'une équipe. */
export function TeamValueStrip({
  team,
  align = "left",
}: {
  team: SheetTeam | null;
  align?: "left" | "right";
}) {
  if (!team) return null;
  return (
    <div
      className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 ${
        align === "right" ? "justify-end" : ""
      }`}
    >
      <span title="Valeur d'Équipe Actuelle">
        TV{" "}
        <strong className="text-slate-700">
          {formatGold(team.currentValue)}
        </strong>
      </span>
      <span title="Trésorerie (cagnotte)">
        Cagnotte{" "}
        <strong className="text-slate-700">{formatGold(team.treasury)}</strong>
      </span>
      {team.staff ? (
        <span
          title="Staff figé au début du match (relances · pom-pom girls · assistants · apothicaire)"
          data-testid="team-staff-strip"
        >
          Staff{" "}
          <strong className="text-slate-700">
            {team.staff.rerolls} RR · {team.staff.cheerleaders} 📣 ·{" "}
            {team.staff.assistants} 🧑‍🏫{team.staff.apothecary ? " · ⚕️" : ""}
          </strong>
        </span>
      ) : null}
    </div>
  );
}

function playerLabel(p: SheetPlayer): string {
  const flags = p.dead ? " ☠" : p.missNextMatch ? " (absent)" : "";
  return `N°${p.number} ${p.name} — ${playerPositionName(p)}${flags}`;
}

/**
 * Picker de joueur d'une equipe (dropdown). Valeur = teamPlayerId.
 *
 * Par defaut, les joueurs qui ne participent PAS au match — morts (matchs
 * precedents) et absents (missNextMatch) — sont exclus des options : ils ne
 * peuvent ni marquer, ni blesser, ni etre MVP. La valeur deja selectionnee
 * reste toujours visible (relecture d'une feuille validee dont un joueur
 * est mort depuis). `includeUnavailable` reactive la liste complete
 * (ex: licenciements de fin de match).
 */
export function PlayerSelect({
  team,
  value,
  onChange,
  disabled,
  allowEmpty = true,
  includeUnavailable = false,
  includeJourneymen = true,
  testId,
}: {
  team: SheetTeam | null;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  allowEmpty?: boolean;
  includeUnavailable?: boolean;
  /**
   * Les journaliers participent au match (TD, blessures, MVP…) : ils sont
   * proposés par défaut. À désactiver pour les usages « roster réel »
   * (licenciements, SPP bonus persistés).
   */
  includeJourneymen?: boolean;
  testId?: string;
}) {
  const options = (team?.players ?? []).filter(
    (p) =>
      includeUnavailable || (!p.dead && !p.missNextMatch) || p.id === value,
  );
  const journeymen = includeJourneymen ? (team?.journeymen ?? []) : [];
  // Un Star Player engagé joue le match : il peut marquer, blesser, être
  // blessé ou être JDM. Même traitement que les journaliers (synthétiques).
  const starPlayers = includeJourneymen ? (team?.starPlayersHired ?? []) : [];
  // Le joueur RELEVÉ (mort relevé ou Contaminé) joue lui aussi le match, en
  // réserve : sans lui dans le picker, impossible de lui attribuer un TD.
  const raisedDead =
    includeJourneymen && team?.raisedDead ? [team.raisedDead] : [];
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled || !team}
      data-testid={testId}
      className="block w-full rounded border px-2 py-2 text-sm"
    >
      {allowEmpty && <option value="">— joueur —</option>}
      {options.map((p) => (
        <option key={p.id} value={p.id}>
          {playerLabel(p)}
        </option>
      ))}
      {journeymen.map((j) => (
        <option key={j.id} value={j.id}>
          {`N°${j.number} ${j.name} — ${j.positionName}`}
        </option>
      ))}
      {starPlayers.map((sp) => (
        <option key={sp.id} value={sp.id}>
          {`⭐ ${sp.name} — ${sp.positionName}${sp.registered ? " (inscrit)" : ""}`}
        </option>
      ))}
      {raisedDead.map((r) => (
        <option key={r.id} value={r.id}>
          {`${raisedDeadWording(r.source).emoji} N°${r.number} ${r.name} — ${r.positionName}`}
        </option>
      ))}
    </select>
  );
}

/**
 * Bandeau « Journaliers » d'une équipe : visible quand l'équipe aligne
 * moins de 11 joueurs disponibles.
 *
 * Quand le roster offre PLUSIEURS Trois-quarts 0-16 (Morts-Vivants :
 * Squelette ou Zombie), chaque journalier a SON picker : le
 * contingent se panache. Le choix était auparavant unique et noyé sur la
 * même ligne que le texte du bandeau — d'où le « je n'ai pas vu où pouvait
 * être fait le choix ». Il est désormais sur sa propre ligne, une par
 * journalier, avec le poste effectif présélectionné.
 */
export function JourneymenPanel({
  team,
  side,
  editable,
  onChoose,
}: {
  team: SheetTeam | null;
  side: "home" | "away";
  editable: boolean;
  /** `index` = rang du journalier dans `team.journeymen`. */
  onChoose: (index: number, positionSlug: string) => void;
}) {
  const journeymen = team?.journeymen ?? [];
  if (!team || journeymen.length === 0) return null;
  const options = team.journeymenOptions ?? [];
  const effective = team.journeymenChoices ?? [];
  /** Poste présélectionné du rang `i` : l'effectif, sinon le défaut. */
  const currentFor = (i: number): string => {
    const slug = effective[i] ?? journeymen[i]?.position;
    return slug && options.some((o) => o.slug === slug)
      ? slug
      : (options[0]?.slug ?? "");
  };
  return (
    <div
      data-testid={`journeymen-${side}`}
      className="space-y-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden>🧳</span>
        <span>
          <strong>{team.name}</strong> aligne{" "}
          <strong>
            {journeymen.length} journalier{journeymen.length > 1 ? "s" : ""}
          </strong>{" "}
          (moins de 11 joueurs disponibles).
        </span>
      </div>
      {options.length > 1 ? (
        <div className="space-y-1" data-testid={`journeymen-positions-${side}`}>
          <p className="font-semibold">
            Poste de chaque journalier ({options.length} types de trois-quarts
            disponibles) :
          </p>
          {journeymen.map((j, i) => (
            <label
              key={j.id}
              className="flex flex-wrap items-center gap-1.5"
              data-testid={`journeyman-row-${side}-${i}`}
            >
              <span className="w-28 shrink-0 font-medium">
                N°{j.number} {j.name}
              </span>
              <select
                value={currentFor(i)}
                onChange={(e) => onChoose(i, e.target.value)}
                disabled={!editable}
                aria-label={`Poste du journalier ${i + 1}`}
                data-testid={`journeymen-position-${side}-${i}`}
                className="rounded border px-1.5 py-1 text-xs"
              >
                {options.map((o) => (
                  <option key={o.slug} value={o.slug}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-amber-800/80">
          Poste : {journeymen[0]?.positionName ?? "Journalier"} — seul type de
          trois-quarts de ce roster.
        </p>
      )}
    </div>
  );
}

/**
 * Bandeau « Relever le Mort » (Maîtres de la Non-vie) / « Contagieux » d'une
 * équipe qui dispose d'une de ces règles : visible dès qu'un adversaire tué
 * est relevable (ou qu'un relevé est déjà posé). Le coach désigne le mort à
 * relever et, sur une fiche à plusieurs Trois-quarts (Morts-Vivants : Zombie
 * ou Squelette), le poste. Une fois par match : un seul relevé par équipe,
 * quelle que soit la règle.
 */
export function RaiseDeadPanel({
  team,
  side,
  editable,
  onChoose,
}: {
  team: SheetTeam | null;
  side: "home" | "away";
  editable: boolean;
  /** `victimId` null = annuler le relevé ; `position` null = Trois-quart de base. */
  onChoose: (victimId: string | null, position: string | null) => void;
}) {
  const info = team?.raiseDead;
  if (!team || !info) return null;
  if (info.victims.length === 0 && !info.choice) return null;
  const raised = team.raisedDead ?? null;
  // Sans `sources` (serveur antérieur), seule Maîtres de la Non-vie existait.
  const sources: RaiseSource[] =
    info.sources && info.sources.length > 0
      ? info.sources
      : ["masters_of_undeath"];
  // Le relevé posé parle de SA règle ; sans relevé, de la première du côté.
  const wording = raisedDeadWording(raised ? raised.source : sources[0]);
  const rules = sources.map((s) => raisedDeadWording(s).rule).join(" et ");
  const hireCost = raised
    ? (raised.hireCost ?? (wording.free ? 0 : (raised.cost ?? 0)))
    : 0;
  const currentVictim = info.choice?.victimId ?? "";
  const currentPosition =
    raised?.position ?? info.choice?.position ?? info.positions[0]?.slug ?? "";
  const victimKnown = info.victims.some((v) => v.id === currentVictim);
  return (
    <div
      data-testid={`raise-dead-${side}`}
      className="space-y-2 rounded border border-violet-300 bg-violet-50 px-3 py-2 text-xs text-violet-950"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden>{wording.emoji}</span>
        <span>
          <strong>{team.name}</strong> — {rules} (une fois par match).{" "}
          {sources.includes("masters_of_undeath") ? (
            <>
              <strong>Relever le Mort</strong> : un adversaire de Force 4 ou
              moins, sans Minus, tué pendant ce match peut rejoindre la réserve
              comme Trois-quart, puis être embauché gratuitement en fin de
              match.{" "}
            </>
          ) : null}
          {sources.includes("plague_ridden") ? (
            <>
              <strong>Contagieux</strong> : un adversaire tué sur un blocage
              d&apos;un porteur du Trait (ni Gros Bras, ni Décomposition, ni
              Régénération, ni Minus) rejoint la réserve comme Trois-quart, puis
              s&apos;embauche en fin de match comme un journalier, au prix du
              poste.
            </>
          ) : null}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5">
          <span className="font-medium">{wording.noun} :</span>
          <select
            value={currentVictim}
            onChange={(e) =>
              onChoose(
                e.target.value || null,
                e.target.value ? currentPosition || null : null,
              )
            }
            disabled={!editable}
            aria-label="Adversaire à relever"
            data-testid={`raise-dead-victim-${side}`}
            className="rounded border px-1.5 py-1 text-xs"
          >
            <option value="">— aucun —</option>
            {info.victims.map((v) => (
              <option key={v.id} value={v.id}>
                {`N°${v.number} ${v.name} — ${v.positionName}${
                  // Deux règles sur le même côté : dire laquelle joue.
                  sources.length > 1
                    ? raisedDeadWording(v.source).free
                      ? " (gratuit)"
                      : " (prix du poste)"
                    : ""
                }`}
              </option>
            ))}
            {/* Choix posé sur un mort dont la sortie a été retirée : le
                relevé n'existe plus, mais le choix reste visible pour être
                annulé ou remplacé. */}
            {currentVictim && !victimKnown ? (
              <option value={currentVictim}>
                {`${currentVictim} (sortie retirée)`}
              </option>
            ) : null}
          </select>
        </label>
        {info.positions.length > 1 ? (
          <label className="flex items-center gap-1.5">
            <span className="font-medium">Poste :</span>
            <select
              value={currentPosition}
              onChange={(e) =>
                onChoose(currentVictim || null, e.target.value || null)
              }
              disabled={!editable || !currentVictim}
              aria-label="Poste du joueur relevé"
              data-testid={`raise-dead-position-${side}`}
              className="rounded border px-1.5 py-1 text-xs"
            >
              {info.positions.map((o) => (
                <option key={o.slug} value={o.slug}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {raised ? (
        <p
          data-testid={`raise-dead-raised-${side}`}
          className="text-violet-900/80"
        >
          En réserve :{" "}
          <strong>
            N°{raised.number} {raised.name}
          </strong>{" "}
          — {raised.positionName}. Sélectionnable dans les évènements ; à
          l&apos;étape 4 (Embauches), un achat « {wording.purchaseLabel} »
          l&apos;ajoute au roster
          {wording.free
            ? ""
            : ` pour ${formatGold(hireCost)} (plus le surcoût d'une évolution)`}
          {info.canHire
            ? "."
            : " — impossible tant que la liste compte déjà 16 joueurs (sinon, il est perdu)."}
        </p>
      ) : null}
    </div>
  );
}

// ────────────────────────────── AVANT-MATCH ──────────────────────────────

export interface Inducement {
  /** Slug catalogue (ex: "bribe") ou "star_player". */
  slug: string;
  /** Libellé affichable (nom FR du coup de pouce ou nom du star player). */
  name: string;
  cost: number;
  qty: number;
  /** Pour slug="star_player" : slug du star player choisi. */
  starPlayerSlug?: string;
}

/** Prière à Nuffle obtenue au D16 (coup de pouce 0-3, 10 000 po pièce). */
export interface PrayerEntry {
  roll: number;
  /** Id de la prière dans la table du moteur (dérivable du jet). */
  prayerId?: string;
}

export interface PreMatchValues {
  weatherTable: string;
  weather: string;
  forfeitSide: "home" | "away" | null;
  /** Côté ayant gagné le toss d'avant-match. */
  tossWinner: "home" | "away" | null;
  /** Choix du vainqueur : engager (donner le coup d'envoi) ou recevoir. */
  tossChoice: "kick" | "receive" | null;
  popularityHome: number | null;
  popularityAway: number | null;
  inducementsHome: Inducement[];
  inducementsAway: Inducement[];
  prayersHome: PrayerEntry[];
  prayersAway: PrayerEntry[];
}

function sumInducements(list: Inducement[]): number {
  return list.reduce(
    (acc, i) => acc + Math.max(0, i.cost) * Math.max(1, i.qty),
    0,
  );
}

/** Nombre max de Prières à Nuffle par équipe (coup de pouce 0-3). */
const MAX_PRAYERS = 3;

/**
 * FR16 — éditeur des Prières à Nuffle : enregistre les résultats du D16
 * (jets faits autour de la table, doublons relancés donc interdits ici)
 * à partir de la table du moteur (`PRAYERS_TABLE`, D16 → nom + effet).
 */
function PrayersEditor({
  list,
  onChange,
  disabled,
  testId,
}: {
  list: PrayerEntry[];
  onChange: (l: PrayerEntry[]) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const usedRolls = new Set(list.map((e) => e.roll));
  const addable = Object.entries(PRAYERS_TABLE).filter(
    ([roll]) => !usedRolls.has(Number(roll)),
  );
  return (
    <div data-testid={testId} className="text-xs">
      <div className="mb-1 font-medium text-slate-600">
        Prières à Nuffle{" "}
        <span className="font-normal text-slate-400">
          (coup de pouce 0-3, D16 par prière achetée)
        </span>
      </div>
      <div className="space-y-1.5">
        {list.map((entry, i) => {
          const prayer = PRAYERS_TABLE[entry.roll];
          return (
            <div
              key={entry.roll}
              className="flex items-start gap-1.5 rounded border border-violet-200 bg-violet-50/60 p-1.5"
              data-testid={testId ? `${testId}-entry-${entry.roll}` : undefined}
            >
              <span className="shrink-0 rounded bg-violet-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                {entry.roll}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-medium text-violet-900">
                  {prayer?.nameFr ?? `Prière ${entry.roll}`}
                </span>
                {prayer ? (
                  <span className="block text-[11px] text-slate-600">
                    {prayer.descriptionFr ?? prayer.description}
                  </span>
                ) : null}
              </span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => onChange(list.filter((_, idx) => idx !== i))}
                  className="px-1 text-sm text-red-600"
                  aria-label="retirer la prière"
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
        {!disabled && list.length < MAX_PRAYERS && (
          <select
            value=""
            onChange={(e) => {
              const roll = Number(e.target.value);
              if (!roll) return;
              onChange([...list, { roll, prayerId: PRAYERS_TABLE[roll]?.id }]);
            }}
            data-testid={testId ? `${testId}-add` : undefined}
            className="w-full rounded border px-2 py-1.5 text-xs"
          >
            <option value="">+ résultat du D16…</option>
            {addable.map(([roll, prayer]) => (
              <option key={roll} value={roll}>
                {roll} — {prayer.nameFr}
              </option>
            ))}
          </select>
        )}
        {!disabled && list.length >= MAX_PRAYERS && (
          <p className="text-[11px] text-slate-400">
            Maximum de {MAX_PRAYERS} prières atteint.
          </p>
        )}
      </div>
    </div>
  );
}

/** Trouve la table météo sélectionnée (ou undefined). */
function findWeatherTable(
  tables: WeatherTable[],
  id: string,
): WeatherTable | undefined {
  return tables.find((t) => t.id === id);
}

/**
 * Sélecteur de coups de pouce piloté par le catalogue officiel :
 * un menu déroulant (coups de pouce + star players de l'équipe) ajoute des
 * lignes au coût auto-rempli. La quantité est bornée par `maxQuantity`. Le
 * total est confronté au budget (Petite Monnaie + trésorerie).
 */
function InducementEditor({
  list,
  onChange,
  disabled,
  testId,
  catalogue,
  starPlayers,
  budget,
  cupBudget = false,
  detail,
}: {
  list: Inducement[];
  onChange: (l: Inducement[]) => void;
  disabled?: boolean;
  testId?: string;
  catalogue: InducementOption[];
  starPlayers: StarPlayerOption[];
  budget: TeamBudget;
  /**
   * Coupe : la trésorerie n'est jamais débitée, elle n'entre donc pas dans
   * le budget — seule la petite monnaie (écart de VEA) se dépense.
   */
  cupBudget?: boolean;
  /** Composition lisible du budget (« écart de VEA + dépense adverse… »). */
  detail?: string;
}) {
  const [pick, setPick] = useState("");

  const optBySlug = new Map(catalogue.map((o) => [o.slug, o]));
  const starBySlug = new Map(starPlayers.map((s) => [s.slug, s]));

  const total = sumInducements(list);
  const remaining = budget.maxBudget - total;
  const overBudget = remaining < 0;

  const update = (i: number, patch: Partial<Inducement>) =>
    onChange(list.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));

  // Les anciennes feuilles peuvent contenir plusieurs achats du même type.
  const purchased = (slug: string) =>
    list.reduce((sum, item) => sum + (item.slug === slug ? item.qty : 0), 0);
  const addPick = (value: string) => {
    if (!value) return;
    if (value.startsWith("star:")) {
      const slug = value.slice(5);
      const sp = starBySlug.get(slug);
      if (sp) {
        onChange([
          ...list,
          {
            slug: "star_player",
            starPlayerSlug: sp.slug,
            name: sp.name,
            cost: sp.cost,
            qty: 1,
          },
        ]);
      }
    } else {
      const opt = optBySlug.get(value);
      if (opt && purchased(opt.slug) < opt.maxQuantity) {
        const existing = list.findIndex(item => item.slug === opt.slug);
        if (existing >= 0 && !opt.variableCost) {
          update(existing, { qty: list[existing].qty + 1 });
          setPick("");
          return;
        }
        onChange([
          ...list,
          { slug: opt.slug, name: opt.name, cost: opt.cost, qty: 1 },
        ]);
      }
    }
    setPick("");
  };

  return (
    <div data-testid={testId} className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="text-xs font-medium text-slate-600">Coups de pouce</div>
        <div className="text-[11px] text-slate-500">
          Budget {formatGold(budget.maxBudget)}
        </div>
      </div>

      {/* Jauge de budget. */}
      <div className="space-y-0.5">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className={`h-full ${overBudget ? "bg-red-500" : "bg-emerald-500"}`}
            style={{
              width: `${Math.min(100, budget.maxBudget > 0 ? (total / budget.maxBudget) * 100 : total > 0 ? 100 : 0)}%`,
            }}
          />
        </div>
        <div className="flex justify-between text-[11px] text-slate-500">
          <span data-testid={`${testId}-budget-detail`}>
            {detail ? (
              detail
            ) : cupBudget ? (
              <>
                Petite Monnaie {formatGold(budget.pettyCash)} (écart de VEA,
                pas de trésorerie en coupe)
              </>
            ) : (
              <>
                Petite Monnaie {formatGold(budget.pettyCash)} + cagnotte{" "}
                {formatGold(budget.treasury)}
              </>
            )}
          </span>
          <span
            className={overBudget ? "font-semibold text-red-600" : ""}
            data-testid={`${testId}-remaining`}
          >
            {overBudget
              ? `Dépassé de ${formatGold(-remaining)}`
              : `Reste ${formatGold(remaining)}`}
          </span>
        </div>
      </div>

      {list.length === 0 && (
        <p className="text-xs text-slate-400">Aucun coup de pouce.</p>
      )}
      {list.map((it, i) => {
        const opt = optBySlug.get(it.slug);
        const maxQty = it.slug === "star_player" || !opt ? 1 :
          Math.max(1, opt.maxQuantity - (purchased(it.slug) - it.qty));
        return (
          <div
            key={i}
            className="flex flex-wrap items-center gap-1.5 rounded border bg-white px-2 py-1.5"
          >
            <span
              className="min-w-0 flex-1 truncate text-sm"
              title={opt?.description}
            >
              {it.name}
              {it.slug === "star_player" && (
                <span className="ml-1 text-[10px] font-semibold text-nuffle-gold">
                  ★
                </span>
              )}
            </span>
            {maxQty > 1 || it.qty > 1 ? (
              <select
                aria-label={`Quantité — ${it.name}`}
                value={it.qty}
                onChange={(e) => update(i, { qty: Number(e.target.value) })}
                disabled={disabled}
                title={`Quantité (max ${maxQty})`}
                className="w-14 rounded border px-2 py-1 text-sm"
              >
                {it.qty > maxQty && <option disabled value={it.qty}>{it.qty}</option>}
                {Array.from({ length: maxQty }, (_, n) => (
                  <option key={n + 1} value={n + 1}>{n + 1}</option>
                ))}
              </select>
            ) : (
              <span className="w-8 text-center text-xs text-slate-400">×1</span>
            )}
            {/* A53 — prix variable (Mercenaires) : coût unitaire saisi. */}
            {opt?.variableCost ? (
              <input
                type="number"
                min={0}
                step={5000}
                value={it.cost}
                onChange={(e) =>
                  update(i, { cost: Math.max(0, Number(e.target.value) || 0) })
                }
                disabled={disabled}
                title="Coût unitaire (po) — prix variable"
                data-testid={`${testId}-cost-${i}`}
                className="w-24 rounded border px-2 py-1 text-sm tabular-nums"
              />
            ) : null}
            <span className="w-20 text-right text-xs tabular-nums text-slate-600">
              {formatGold(it.cost * it.qty)}
            </span>
            {!disabled && (
              <button
                type="button"
                onClick={() => onChange(list.filter((_, idx) => idx !== i))}
                className="px-1.5 text-sm text-red-600"
                aria-label="retirer"
              >
                ✕
              </button>
            )}
          </div>
        );
      })}

      {!disabled && (
        <select
          value={pick}
          onChange={(e) => addPick(e.target.value)}
          data-testid={`${testId}-add`}
          className="block w-full rounded border border-dashed px-2 py-1.5 text-sm text-slate-600"
        >
          <option value="">+ Ajouter un coup de pouce…</option>
          <optgroup label="Coups de pouce">
            {catalogue.map((o) => (
              <option key={o.slug} value={o.slug} disabled={purchased(o.slug) >= o.maxQuantity}>
                {o.name} — {formatGold(o.cost)}
              </option>
            ))}
          </optgroup>
          {starPlayers.length > 0 && (
            <optgroup label="Joueurs Star">
              {starPlayers.map((s) => (
                <option key={s.slug} value={`star:${s.slug}`}>
                  ★ {s.name} — {formatGold(s.cost)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      )}
    </div>
  );
}

export function PreMatchPanel({
  initial,
  homeName,
  awayName,
  homeFans,
  awayFans,
  disabled: readOnly,
  onSave,
  reference,
  forfeitOnly = false,
  cupBudget = false,
  inducementsLocked = false,
  editableInducementSides = ["home", "away"],
  onDirtyChange,
  inducementOrder = null,
  onInducementsDone,
}: {
  initial: PreMatchValues;
  homeName: string;
  awayName: string;
  /** Fans dévoués de chaque équipe (1-6). Optionnels : rétro-compat API. */
  homeFans?: number | null;
  awayFans?: number | null;
  disabled?: boolean;
  onSave: SheetSave;
  onDirtyChange?: (dirty: boolean) => void;
  reference: MatchSheetReference;
  /**
   * Saisie SIMPLIFIÉE d'une coupe : le même panneau, réduit au forfait (seul
   * champ d'avant-match qui compte en coupe). Météo, pile ou face,
   * popularité, coups de pouce et prières sont retirés, pas redessinés.
   */
  forfeitOnly?: boolean;
  /**
   * Feuille de COUPE : le budget de coups de pouce est la seule petite
   * monnaie, sans trésorerie ni dépense adverse ajoutée à l'outsider.
   */
  cupBudget?: boolean;
  /**
   * Coupe en `build` (coups de pouce achetés à la création) ou `none` :
   * l'avant-match ne vend rien, l'éditeur de coups de pouce disparaît.
   */
  inducementsLocked?: boolean;
  /** Les deux coachs peuvent saisir les deux côtés par défaut. */
  editableInducementSides?: ReadonlyArray<"home" | "away">;
  /** Ordre d'achat servi par la feuille (absent : serveur antérieur). */
  inducementOrder?: InducementOrderView | null;
  /** « J'ai fini mes achats » (ou son retrait) pour un côté. */
  onInducementsDone?: (side: "home" | "away", done: boolean) => Promise<void>;
}) {
  const draft = useSheetDraft({
    ...initial,
    weatherTable: initial.weatherTable || null,
    weather: initial.weather || null,
  }, [["weatherTable", "weather"], ["tossWinner", "tossChoice"]]);
  const disabled = readOnly || draft.busy;
  useEffect(() => onDirtyChange?.(draft.dirty), [draft.dirty, onDirtyChange]);
  const weatherTable = draft.values.weatherTable ?? "";
  const weather = draft.values.weather ?? "";
  const forfeitSide = draft.values.forfeitSide ?? "";
  const tossWinner = draft.values.tossWinner ?? "";
  const tossChoice = draft.values.tossChoice ?? "";
  const popH = draft.values.popularityHome?.toString() ?? "";
  const popA = draft.values.popularityAway?.toString() ?? "";
  const indH = draft.values.inducementsHome;
  const indA = draft.values.inducementsAway;
  const prH = draft.values.prayersHome;
  const prA = draft.values.prayersAway;

  const setWeatherTable = (value: string) => draft.set("weatherTable", value || null);
  const setWeather = (value: string) => draft.set("weather", value || null);
  const setForfeitSide = (value: "home" | "away" | "") => draft.set("forfeitSide", value || null);
  const setTossWinner = (value: "home" | "away" | "") => draft.set("tossWinner", value || null);
  const setTossChoice = (value: "kick" | "receive" | "") => draft.set("tossChoice", value || null);
  const setPopH = (value: string) => draft.set("popularityHome", value === "" ? null : Number(value));
  const setPopA = (value: string) => draft.set("popularityAway", value === "" ? null : Number(value));
  const setIndH = (value: Inducement[]) => draft.set("inducementsHome", value);
  const setIndA = (value: Inducement[]) => draft.set("inducementsAway", value);
  const setPrH = (value: PrayerEntry[]) => draft.set("prayersHome", value);
  const setPrA = (value: PrayerEntry[]) => draft.set("prayersAway", value);

  // A63 — formule officielle : chaque équipe reçoit la moyenne des deux
  // facteurs de popularité × 10k ; les +10k/TD s'ajoutent en cours de
  // match (gains auto recalculés côté serveur).
  const sharedWinnings = Math.floor(
    (((Number(popH) || 0) + (Number(popA) || 0)) * WINNINGS_PER_POPULARITY) / 2,
  );
  const winningsH = sharedWinnings;
  const winningsA = sharedWinnings;

  const tables = reference.weatherTables;
  const selectedTable = findWeatherTable(tables, weatherTable);
  // La météo dépend de la table : on liste les conditions de la table choisie.
  const weatherResults = selectedTable?.results ?? [];
  const selectedWeather = weatherResults.find((r) => r.condition === weather);

  // A55 — la Petite Monnaie de l'outsider = écart de VEA + dépense adverse
  // (celle AFFICHÉE, qui suit la saisie du commissaire et les relectures).
  // En coupe, ni trésorerie ni dépense adverse : le budget servi fait foi.
  const spentH = sumInducements(indH);
  const spentA = sumInducements(indA);
  const viewHome = effectiveSideBudget(reference.budget.home, reference.budget.away, {
    opponentSpent: spentA,
    cup: cupBudget,
  });
  const viewAway = effectiveSideBudget(reference.budget.away, reference.budget.home, {
    opponentSpent: spentH,
    cup: cupBudget,
  });
  const effectiveMaxHome = viewHome.maxBudget;
  const effectiveMaxAway = viewAway.maxBudget;
  const canEditHome = editableInducementSides.includes("home");
  const canEditAway = editableInducementSides.includes("away");
  // Seuls les côtés que le viewer saisit bloquent l'enregistrement : la
  // liste adverse n'est ni envoyée ni modifiable ici.
  const overHome = canEditHome && spentH > effectiveMaxHome;
  const overAway = canEditAway && spentA > effectiveMaxAway;
  const overBudget = overHome || overAway;
  // Ordre d'achat : la confirmation porte sur la liste ENREGISTRÉE — une
  // saisie en cours doit d'abord être enregistrée.
  const unsavedInducements = {
    home: JSON.stringify(indH) !== JSON.stringify(initial.inducementsHome),
    away: JSON.stringify(indA) !== JSON.stringify(initial.inducementsAway),
  };
  const showOrder = !!inducementOrder && !inducementsLocked && !forfeitOnly;
  const favoriteName =
    inducementOrder?.favorite === "home" ? homeName : awayName;
  const [doneBusy, setDoneBusy] = useState(false);
  const toggleDone = async (side: "home" | "away", done: boolean) => {
    if (!onInducementsDone) return;
    setDoneBusy(true);
    try {
      await onInducementsDone(side, done);
    } finally {
      setDoneBusy(false);
    }
  };

  const sides = [
    {
      side: "home" as const,
      name: homeName,
      fans: homeFans ?? null,
      pop: popH,
      setPop: setPopH,
      winnings: winningsH,
      ind: indH,
      setInd: setIndH,
      prayers: prH,
      setPrayers: setPrH,
      catalogue: reference.inducements.home,
      stars: reference.starPlayers.home,
      budget: {
        ...reference.budget.home,
        pettyCash: viewHome.pettyCash,
        maxBudget: effectiveMaxHome,
      },
      budgetDetail: `${budgetDetailLabel(viewHome, formatGold)}${
        showOrder && inducementOrder?.provisionalSide === "home"
          ? " — provisoire"
          : ""
      }`,
      canEditInducements: canEditHome,
    },
    {
      side: "away" as const,
      name: awayName,
      fans: awayFans ?? null,
      pop: popA,
      setPop: setPopA,
      winnings: winningsA,
      ind: indA,
      setInd: setIndA,
      prayers: prA,
      setPrayers: setPrA,
      catalogue: reference.inducements.away,
      stars: reference.starPlayers.away,
      budget: {
        ...reference.budget.away,
        pettyCash: viewAway.pettyCash,
        maxBudget: effectiveMaxAway,
      },
      budgetDetail: `${budgetDetailLabel(viewAway, formatGold)}${
        showOrder && inducementOrder?.provisionalSide === "away"
          ? " — provisoire"
          : ""
      }`,
      canEditInducements: canEditAway,
    },
  ];

  return (
    <section
      data-testid="pre-match-panel"
      className="rounded-lg border bg-white p-4"
    >
      <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-nuffle-bronze">
        Avant-match
      </h2>

      {!forfeitOnly && (
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            Table météo
            <select
              value={weatherTable}
              onChange={(e) => {
                setWeatherTable(e.target.value);
                setWeather(""); // la météo dépend de la table -> on réinitialise
              }}
              disabled={disabled}
              data-testid="weather-table-select"
              className="mt-1 block w-full rounded border px-2 py-2 text-sm"
            >
              <option value="">— Choisir —</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {/* Valeur héritée hors catalogue (ancienne saisie). */}
              {weatherTable && !selectedTable && (
                <option value={weatherTable}>{weatherTable}</option>
              )}
            </select>
          </label>
          <label className="block text-xs">
            Météo (2D6)
            <select
              value={weather}
              onChange={(e) => setWeather(e.target.value)}
              disabled={disabled || weatherResults.length === 0}
              data-testid="weather-select"
              className="mt-1 block w-full rounded border px-2 py-2 text-sm disabled:bg-slate-100"
            >
              <option value="">
                {weatherResults.length === 0 ? "— Table d'abord —" : "—"}
              </option>
              {weatherResults.map((r) => (
                <option key={r.roll} value={r.condition}>
                  {r.roll} — {r.condition}
                </option>
              ))}
              {weather && !selectedWeather && (
                <option value={weather}>{weather}</option>
              )}
            </select>
          </label>
        </div>
      )}

      {/* Toss d'avant-match : vainqueur + choix (engager ou recevoir). */}
      {!forfeitOnly && (
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            Toss gagné par
            <select
              value={tossWinner}
              onChange={(e) => {
                const v = e.target.value as "home" | "away" | "";
                setTossWinner(v);
                // Le choix appartient au vainqueur : sans vainqueur, pas de choix.
                if (v === "") setTossChoice("");
              }}
              disabled={disabled}
              data-testid="toss-winner-select"
              className="mt-1 block w-full rounded border px-2 py-2 text-sm"
            >
              <option value="">—</option>
              <option value="home">{homeName}</option>
              <option value="away">{awayName}</option>
            </select>
          </label>
          <label className="block text-xs">
            Choix du vainqueur
            <select
              value={tossChoice}
              onChange={(e) =>
                setTossChoice(e.target.value as "kick" | "receive" | "")
              }
              disabled={disabled || tossWinner === ""}
              data-testid="toss-choice-select"
              className="mt-1 block w-full rounded border px-2 py-2 text-sm disabled:bg-slate-100"
            >
              <option value="">
                {tossWinner === "" ? "— Vainqueur d'abord —" : "—"}
              </option>
              <option value="kick">Donne le coup d&apos;envoi (engage)</option>
              <option value="receive">Reçoit le coup d&apos;envoi</option>
            </select>
          </label>
        </div>
      )}

      {/* Équipe qui engage, déduite du toss (informatif). */}
      {!forfeitOnly && tossWinner !== "" && tossChoice !== "" && (
        <div
          data-testid="toss-kicking-team"
          className="mb-3 rounded border-l-4 border-nuffle-gold bg-nuffle-gold/5 px-3 py-2 text-xs text-slate-700"
        >
          <span className="font-semibold text-nuffle-anthracite">
            {(tossChoice === "kick") === (tossWinner === "home")
              ? homeName
              : awayName}
          </span>{" "}
          donne le coup d&apos;envoi.
        </div>
      )}

      {/* Ordre d'achat des coups de pouce : le favori d'abord. Indicatif —
          l'outsider peut saisir, le commissaire n'attend personne. */}
      {showOrder && inducementOrder?.waitingFor && (
        <div
          data-testid="inducements-waiting"
          className="mb-3 rounded border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          <strong>En attente des achats de {favoriteName}.</strong> L&apos;équipe
          à la VEA la plus haute achète ses coups de pouce en premier : le
          budget de{" "}
          {inducementOrder.provisionalSide === "home" ? homeName : awayName}{" "}
          (écart de VEA + dépense adverse) est provisoire jusqu&apos;à sa
          confirmation.
        </div>
      )}

      {/* Conséquences (informatives) de la météo sélectionnée. */}
      {!forfeitOnly && selectedWeather && (
        <div
          data-testid="weather-consequence"
          className="mb-3 rounded border-l-4 border-nuffle-gold bg-nuffle-gold/5 px-3 py-2 text-xs text-slate-700"
        >
          <span className="font-semibold text-nuffle-anthracite">
            {selectedWeather.condition}
          </span>{" "}
          — {selectedWeather.description}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {sides.map((c) => (
          <div
            key={c.side}
            className="space-y-3 rounded border bg-slate-50/60 p-3"
          >
            <div className="text-sm font-semibold text-nuffle-anthracite">
              {c.name}
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-red-700">
              <input
                type="checkbox"
                checked={forfeitSide === c.side}
                onChange={(e) => setForfeitSide(e.target.checked ? c.side : "")}
                disabled={disabled}
                data-testid={`forfeit-${c.side}`}
                className="h-4 w-4 rounded border-slate-300"
              />
              Déclarer forfait
            </label>
            {!forfeitOnly && (
              <>
                <label className="block text-xs">
                  {/* Formule officielle : 1D3 + fans dévoués DE L'ÉQUIPE. */}
                  <span data-testid={`popularity-label-${c.side}`}>
                    Facteur de popularité (1D3 +{" "}
                    {c.fans !== null
                      ? `${c.fans} fans dévoués`
                      : "fans dévoués"}
                    )
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    value={c.pop}
                    onChange={(e) => c.setPop(e.target.value)}
                    disabled={disabled || !c.canEditInducements}
                    data-testid={`popularity-${c.side}`}
                    className="mt-1 block w-24 rounded border px-2 py-2 text-sm"
                  />
                  {c.fans !== null ? (
                    <span className="mt-0.5 block text-[11px] text-slate-500">
                      Résultat attendu entre {c.fans + 1} et {c.fans + 3}.
                    </span>
                  ) : null}
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Gains auto : {c.winnings.toLocaleString("fr-FR")} po (+10
                    000 po par TD marqué, +10 000 po si l&apos;équipe n&apos;a
                    pas temporisé)
                  </span>
                </label>
                {!inducementsLocked && (
                  <InducementEditor
                    list={c.ind}
                    onChange={c.setInd}
                    disabled={disabled || !c.canEditInducements}
                    testId={`inducements-${c.side}`}
                    catalogue={c.catalogue}
                    starPlayers={c.stars}
                    budget={c.budget}
                    cupBudget={cupBudget}
                    detail={c.budgetDetail}
                  />
                )}
                {showOrder && inducementOrder?.favorite === c.side && (
                  <div
                    data-testid={`inducements-done-${c.side}`}
                    className="flex flex-wrap items-center gap-2 text-xs"
                  >
                    {inducementOrder.favoriteDone ? (
                      <span className="font-medium text-emerald-700">
                        ✓ Achats terminés
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        VEA la plus haute : achetez en premier.
                      </span>
                    )}
                    {!disabled &&
                      c.canEditInducements &&
                      onInducementsDone &&
                      (inducementOrder.favoriteDone ? (
                        <button
                          type="button"
                          onClick={() => void toggleDone(c.side, false)}
                          disabled={doneBusy}
                          data-testid={`inducements-reopen-${c.side}`}
                          className="rounded border px-2 py-1 text-slate-600 disabled:opacity-50"
                        >
                          Rouvrir mes achats
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void toggleDone(c.side, true)}
                          disabled={doneBusy || unsavedInducements[c.side]}
                          title={
                            unsavedInducements[c.side]
                              ? "Enregistrez d'abord l'avant-match"
                              : undefined
                          }
                          data-testid={`inducements-confirm-${c.side}`}
                          className="rounded bg-emerald-600 px-2 py-1 font-medium text-white disabled:opacity-50"
                        >
                          J&apos;ai fini mes achats
                        </button>
                      ))}
                  </div>
                )}
                <PrayersEditor
                  list={c.prayers}
                  onChange={c.setPrayers}
                  disabled={disabled || !c.canEditInducements}
                  testId={`prayers-${c.side}`}
                />
              </>
            )}
          </div>
        ))}
      </div>

      <DraftConflict draft={draft} />
      {!readOnly && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void draft.submit(onSave)}
            disabled={draft.busy || !draft.dirty || !!draft.conflict || (overBudget && !forfeitOnly)}
            data-testid="save-pre-match"
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Enregistrer l&apos;avant-match
          </button>
          {overBudget && !forfeitOnly && (
            <span className="text-xs font-medium text-red-600">
              Budget de coups de pouce dépassé.
            </span>
          )}
        </div>
      )}
    </section>
  );
}

// ────────────────────────────── FIN DU MATCH ──────────────────────────────

export interface CostlyError {
  cost: number;
  reason?: string;
}
export type StaffKind =
  | "assistant"
  | "cheerleader"
  | "apothecary"
  | "dedicated_fan";

export interface Purchase {
  kind:
    | "player"
    | "reroll"
    | "staff"
    | "other"
    | "journeyman"
    /**
     * Recrutement du Trois-quart relevé pendant ce match — mort relevé
     * (Maîtres de la Non-vie) : gratuit ; Contaminé (Contagieux) : prix du
     * poste. Le serveur fixe le coût d'après la règle et redérive poste, PSP
     * et évolution depuis la feuille.
     */
    | "raised_dead";
  name: string;
  cost: number;
  /** Pour `kind:'player'` : slug de position (sinon resolu par cout serveur). */
  position?: string;
  /** Pour `kind:'staff'` : sous-type de staff materialise. */
  staff?: StaffKind;
  /**
   * Pour `kind:'journeyman'` : id synthétique du journalier recruté. Le
   * serveur redérive tout le reste (poste, PSP du match, évolution prise à
   * l'étape 3) — la saisie ne porte que l'identité du journalier.
   */
  journeymanId?: string;
}

const STAFF_KINDS: ReadonlyArray<{ value: StaffKind; label: string }> = [
  { value: "assistant", label: "Assistant" },
  { value: "cheerleader", label: "Pom-pom girl" },
  { value: "apothecary", label: "Apothicaire" },
  { value: "dedicated_fan", label: "Fan dévoué" },
];

export interface SppBonusEntry {
  playerId: string;
  spp: number;
}

export interface PostMatchValues {
  winningsHomeManual: number | null;
  winningsAwayManual: number | null;
  dedicatedFansDeltaHome: number;
  dedicatedFansDeltaAway: number;
  rankingBonusHome?: number | null;
  rankingBonusAway?: number | null;
  sppBonus: SppBonusEntry[];
  motmPlayerIds: string[];
  costlyErrorsHome: CostlyError[];
  costlyErrorsAway: CostlyError[];
  purchasesHome: Purchase[];
  purchasesAway: Purchase[];
  /** Licenciements de fin de match : [teamPlayerId] (des 2 equipes). */
  firedPlayerIds: string[];
}

/** Editeur de licenciements d'une equipe : liste de pickers joueur. */
function FiredEditor({
  team,
  ids,
  onChange,
  disabled,
  testId,
}: {
  team: SheetTeam | null;
  ids: string[];
  onChange: (l: string[]) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const update = (i: number, v: string) =>
    onChange(ids.map((it, idx) => (idx === i ? v : it)));
  return (
    <div data-testid={testId} className="space-y-1.5">
      {ids.map((id, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <div className="min-w-0 flex-1">
            {/* Licenciement : un joueur absent (voire mort) peut etre
                licencie en fin de match — liste complete du roster REEL
                (pas les journaliers, qui partent seuls). */}
            <PlayerSelect
              team={team}
              value={id}
              onChange={(v) => update(i, v)}
              disabled={disabled}
              includeUnavailable
              includeJourneymen={false}
            />
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(ids.filter((_, idx) => idx !== i))}
              className="px-1.5 text-sm text-red-600"
              aria-label="retirer"
            >
              ✕
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...ids, ""])}
          className="text-xs font-medium text-blue-600"
        >
          + licenciement
        </button>
      )}
    </div>
  );
}

/** Editeur de SPP bonus "Nuffle" pour une equipe (picker joueur + spp). */
function SppBonusEditor({
  team,
  entries,
  onChange,
  disabled,
  testId,
}: {
  team: SheetTeam | null;
  entries: SppBonusEntry[];
  onChange: (l: SppBonusEntry[]) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const update = (i: number, patch: Partial<SppBonusEntry>) =>
    onChange(entries.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  return (
    <div data-testid={testId} className="space-y-1.5">
      {entries.map((it, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <div className="min-w-0 flex-1">
            {/* SPP bonus persistes au roster : joueurs reels uniquement. */}
            <PlayerSelect
              team={team}
              value={it.playerId}
              onChange={(id) => update(i, { playerId: id })}
              disabled={disabled}
              includeJourneymen={false}
            />
          </div>
          <input
            type="number"
            min={0}
            value={it.spp}
            onChange={(e) => update(i, { spp: Number(e.target.value) || 0 })}
            disabled={disabled}
            placeholder="SPP"
            className="w-16 rounded border px-2 py-1 text-sm"
          />
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(entries.filter((_, idx) => idx !== i))}
              className="px-1.5 text-sm text-red-600"
              aria-label="retirer"
            >
              ✕
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...entries, { playerId: "", spp: 0 }])}
          className="text-xs font-medium text-blue-600"
        >
          + SPP bonus
        </button>
      )}
    </div>
  );
}

const PURCHASE_KINDS: ReadonlyArray<{
  value: Purchase["kind"];
  label: string;
}> = [
  { value: "player", label: "Joueur" },
  { value: "journeyman", label: "Journalier du match" },
  { value: "raised_dead", label: "Mort relevé (gratuit)" },
  { value: "reroll", label: "Relance" },
  { value: "staff", label: "Staff" },
  { value: "other", label: "Dépense diverse" },
];

/**
 * Le champ « Nom » n'a un sens que pour un joueur recruté (son nom) ou une
 * dépense diverse (son libellé). Pour une relance il est ignoré par le
 * serveur, et pour le staff le sous-type vient déjà du select « type… ».
 */
function purchaseHasNameField(kind: Purchase["kind"]): boolean {
  return kind === "player" || kind === "other" || kind === "raised_dead";
}

/** Placeholder du champ « Nom » selon le type d'achat. */
function purchaseNamePlaceholder(kind: Purchase["kind"]): string {
  return kind === "other" ? "Libellé (ex: ajustement)" : "Nom du joueur";
}

function CostlyErrorEditor({
  list,
  onChange,
  disabled,
  testId,
}: {
  list: CostlyError[];
  onChange: (l: CostlyError[]) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const update = (i: number, patch: Partial<CostlyError>) =>
    onChange(list.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  return (
    <div data-testid={testId} className="space-y-1.5">
      {list.map((it, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <input
            value={it.reason ?? ""}
            onChange={(e) => update(i, { reason: e.target.value })}
            disabled={disabled}
            placeholder="Raison (ex: Crise évitée)"
            className="min-w-0 flex-1 rounded border px-2 py-1 text-sm"
          />
          <input
            type="number"
            min={0}
            value={it.cost}
            onChange={(e) => update(i, { cost: Number(e.target.value) || 0 })}
            disabled={disabled}
            placeholder="po perdus"
            className="w-24 rounded border px-2 py-1 text-sm"
          />
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(list.filter((_, idx) => idx !== i))}
              className="px-1.5 text-sm text-red-600"
              aria-label="retirer"
            >
              ✕
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...list, { cost: 0, reason: "" }])}
          className="text-xs font-medium text-blue-600"
        >
          + erreur coûteuse
        </button>
      )}
    </div>
  );
}

/**
 * FR16 — assistant « Erreurs Coûteuses » : à partir de la trésorerie
 * estimée à cette étape de la séquence d'après-match (trésorerie +
 * gains − achats), propose le résultat du tableau officiel pour le jet
 * de D6 fait autour de la table, calcule la perte (D3/2D6 saisis si le
 * résultat l'exige) et pré-remplit une ligne d'erreur coûteuse.
 */
function ExpensiveMistakeHelper({
  treasuryAtStep,
  onAdd,
  disabled,
  testId,
}: {
  treasuryAtStep: number;
  onAdd: (entry: CostlyError) => void;
  disabled?: boolean;
  testId?: string;
}) {
  const [d6, setD6] = useState<string>("");
  const [d3, setD3] = useState<string>("");
  const [twoD6, setTwoD6] = useState<string>("");

  if (disabled) return null;
  if (treasuryAtStep < EXPENSIVE_MISTAKES_THRESHOLD) {
    return (
      <p className="text-[11px] text-slate-500" data-testid={testId}>
        Trésorerie estimée à cette étape :{" "}
        {treasuryAtStep.toLocaleString("fr-FR")} po — sous 100 000 po, pas de
        jet d&apos;Erreurs Coûteuses.
      </p>
    );
  }

  const outcome: ExpensiveMistakeOutcome | null =
    d6 === "" ? null : expensiveMistakeOutcome(treasuryAtStep, Number(d6));
  const needsD3 = outcome === "minor_incident";
  const needsTwoD6 = outcome === "catastrophe";
  let loss: number | null = null;
  if (outcome) {
    try {
      loss = expensiveMistakeLoss(treasuryAtStep, outcome, {
        d3: d3 === "" ? undefined : Number(d3),
        twoD6: twoD6 === "" ? undefined : Number(twoD6),
      });
    } catch {
      loss = null; // dé complémentaire pas encore saisi
    }
  }

  return (
    <div
      data-testid={testId}
      className="space-y-1.5 rounded border border-amber-200 bg-amber-50/60 p-2"
    >
      <p className="text-[11px] text-amber-800">
        Trésorerie estimée à cette étape :{" "}
        <strong>{treasuryAtStep.toLocaleString("fr-FR")} po</strong> — jet
        d&apos;Erreurs Coûteuses requis (≥ 100 000 po).
      </p>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <label>
          D6
          <select
            value={d6}
            onChange={(e) => setD6(e.target.value)}
            data-testid={testId ? `${testId}-d6` : undefined}
            className="ml-1 rounded border px-1.5 py-1"
          >
            <option value="">—</option>
            {[1, 2, 3, 4, 5, 6].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {outcome ? (
          <span
            className="font-medium text-amber-900"
            data-testid={testId ? `${testId}-outcome` : undefined}
          >
            → {EXPENSIVE_MISTAKE_LABELS_FR[outcome]}
          </span>
        ) : null}
        {needsD3 ? (
          <label>
            D3
            <select
              value={d3}
              onChange={(e) => setD3(e.target.value)}
              data-testid={testId ? `${testId}-d3` : undefined}
              className="ml-1 rounded border px-1.5 py-1"
            >
              <option value="">—</option>
              {[1, 2, 3].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {needsTwoD6 ? (
          <label>
            2D6
            <input
              type="number"
              min={2}
              max={12}
              value={twoD6}
              onChange={(e) => setTwoD6(e.target.value)}
              data-testid={testId ? `${testId}-2d6` : undefined}
              className="ml-1 w-14 rounded border px-1.5 py-1"
            />
          </label>
        ) : null}
      </div>
      {outcome && loss !== null ? (
        <div className="flex items-center gap-2">
          <span
            className="text-[11px] text-amber-900"
            data-testid={testId ? `${testId}-loss` : undefined}
          >
            Perte : {loss.toLocaleString("fr-FR")} po
          </span>
          <button
            type="button"
            onClick={() => {
              onAdd({
                cost: loss ?? 0,
                reason: EXPENSIVE_MISTAKE_LABELS_FR[outcome],
              });
              setD6("");
              setD3("");
              setTwoD6("");
            }}
            data-testid={testId ? `${testId}-add` : undefined}
            className="rounded bg-amber-600 px-2 py-1 text-[11px] font-medium text-white"
          >
            Ajouter la perte
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Positions distinctes deja fieldees par l'equipe (suggestions d'achat
 * joueur), avec leur nom d'affichage lisible. `slug` = valeur technique
 * envoyee au serveur ; `name` = libelle montre au coach.
 */
function teamPositions(
  team: SheetTeam | null,
): ReadonlyArray<{ slug: string; name: string }> {
  if (!team) return [];
  const bySlug = new Map<string, string>();
  for (const p of team.players) {
    if (!bySlug.has(p.position)) bySlug.set(p.position, playerPositionName(p));
  }
  return Array.from(bySlug, ([slug, name]) => ({ slug, name })).sort((a, b) =>
    a.name.localeCompare(b.name, "fr"),
  );
}

/**
 * Libellé d'un poste dans le picker d'embauche : nom + quota consommé, pour
 * que le coach voie POURQUOI un poste est indisponible (« 2/2 ») plutôt que
 * de le chercher dans une liste où il a disparu.
 */
export function purchaseOptionLabel(o: {
  name: string;
  cost: number;
  currentCount: number;
  maxCount: number;
  canAdd: boolean;
}): string {
  const quota = `${o.currentCount}/${o.maxCount}`;
  const price = formatGold(o.cost);
  return o.canAdd
    ? `${o.name} (${quota}) — ${price}`
    : `${o.name} (${quota}) — complet`;
}

function PurchaseEditor({
  list,
  onChange,
  disabled,
  testId,
  team,
  treasuryBefore,
  journeymanHireCost,
  options,
}: {
  list: Purchase[];
  onChange: (l: Purchase[]) => void;
  disabled?: boolean;
  testId?: string;
  team: SheetTeam | null;
  /**
   * Trésorerie disponible AVANT achats à cette étape de la séquence
   * (cagnotte figée au début du match + gains du match). Sert à afficher
   * ce qu'il reste et à alerter sur un dépassement.
   */
  treasuryBefore: number;
  /** Prix de recrutement d'un journalier (poste + évolution de l'étape 3). */
  journeymanHireCost: (journeymanId: string) => number | null;
  /**
   * Catalogue d'embauche de l'équipe (postes du roster + staff, avec quota
   * et prix). Absent ⇒ saisie libre, comme avant le catalogue.
   */
  options?: PurchaseOptions;
}) {
  const update = (i: number, patch: Partial<Purchase>) =>
    onChange(list.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  // Postes du CATALOGUE du roster (quota + prix) ; à défaut, les postes
  // déjà présents à l'effectif — qui ne disent rien des quotas ni des prix.
  const catalogue = options?.positions ?? [];
  const positions =
    catalogue.length > 0
      ? catalogue
      : teamPositions(team).map((pos) => ({
          slug: pos.slug,
          name: pos.name,
          cost: 0,
          currentCount: 0,
          maxCount: 0,
          canAdd: true,
        }));
  const staffOptions = options?.staff ?? [];
  const staffOption = (kind: StaffKind | "reroll") =>
    staffOptions.find((o) => o.kind === kind) ?? null;
  const rerollOption = staffOption("reroll");
  /** Prix catalogue de la ligne, s'il est connu (pour signaler un écart). */
  const catalogueCost = (it: Purchase): number | null => {
    if (it.kind === "player")
      return positions.find((p) => p.slug === it.position)?.cost ?? null;
    if (it.kind === "reroll") return rerollOption?.cost ?? null;
    if (it.kind === "staff")
      return it.staff ? (staffOption(it.staff)?.cost ?? null) : null;
    if (it.kind === "journeyman")
      return it.journeymanId ? journeymanHireCost(it.journeymanId) : null;
    // Joueur relevé : gratuit (mort relevé) ou prix du poste (Contaminé) —
    // sa valeur pleine entre en VE dans les deux cas.
    if (it.kind === "raised_dead") return team?.raisedDead?.hireCost ?? 0;
    return null;
  };
  // Journaliers ayant joué CE match : recrutables à l'étape EMBAUCHES.
  const journeymen = team?.journeymen ?? [];
  // Joueur relevé (mort relevé ou Contaminé) : le type d'achat n'est proposé
  // qu'à une équipe qui en a un, sous le libellé de SA règle.
  const raisedDead = team?.raisedDead ?? null;
  const raisedWording = raisedDeadWording(raisedDead?.source);
  const kinds = PURCHASE_KINDS.filter(
    (k) => k.value !== "raised_dead" || raisedDead !== null,
  ).map((k) =>
    k.value === "raised_dead"
      ? { ...k, label: raisedWording.purchaseLabel }
      : k,
  );
  const spent = list.reduce((sum, p) => sum + (p.cost || 0), 0);
  const remaining = treasuryBefore - spent;
  return (
    <div data-testid={testId} className="space-y-1.5">
      <p
        data-testid={testId ? `${testId}-treasury` : undefined}
        className={`text-[11px] ${
          remaining < 0 ? "font-semibold text-red-600" : "text-slate-500"
        }`}
      >
        Trésorerie disponible : <strong>{formatGold(treasuryBefore)}</strong>
        {spent > 0 ? (
          <>
            {" "}
            − {formatGold(spent)} d&apos;achats ={" "}
            <strong>{formatGold(remaining)}</strong>
          </>
        ) : null}
        {remaining < 0 ? " — dépassement de trésorerie !" : null}
      </p>
      {list.map((it, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <select
            value={it.kind}
            onChange={(e) => {
              // Changer de type invalide le poste/staff déjà choisi ET son
              // prix : une relance à 100 000 po ne doit pas rester collée à
              // un « Joueur » qu'on sélectionnera ensuite.
              const kind = e.target.value as Purchase["kind"];
              update(i, {
                kind,
                // Joueur relevé : poste et nom pré-remplis, coût de SA règle
                // (0 pour un mort relevé, prix du poste pour un Contaminé).
                position:
                  kind === "raised_dead" ? raisedDead?.position : undefined,
                staff: undefined,
                journeymanId: undefined,
                name:
                  kind === "raised_dead" ? (raisedDead?.name ?? "") : it.name,
                cost:
                  kind === "reroll"
                    ? (rerollOption?.cost ?? 0)
                    : kind === "raised_dead"
                      ? (raisedDead?.hireCost ?? 0)
                      : 0,
              });
            }}
            disabled={disabled}
            aria-label="type d'achat"
            data-testid={testId ? `${testId}-kind-${i}` : undefined}
            className="rounded border px-1.5 py-1 text-sm"
          >
            {kinds.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
          {/* Joueur relevé : un seul candidat possible, rappelé tel quel. */}
          {it.kind === "raised_dead" && (
            <span
              data-testid={testId ? `${testId}-raised-${i}` : undefined}
              className="rounded border border-violet-200 bg-violet-50 px-1.5 py-1 text-xs text-violet-900"
            >
              {raisedDead
                ? `${raisedWording.emoji} N°${raisedDead.number} ${raisedDead.name} — ${raisedDead.positionName}`
                : "aucun joueur relevé sur cette feuille"}
            </span>
          )}
          {/* Joueur : poste à recruter. Le catalogue du roster donne le
              QUOTA (0-2 Blitzers…) et le PRIX : un poste complet est
              proposé grisé, et le prix se remplit tout seul au choix. */}
          {it.kind === "player" && (
            <select
              value={it.position ?? ""}
              onChange={(e) => {
                const slug = e.target.value || undefined;
                const pos = positions.find((o) => o.slug === slug);
                update(i, {
                  position: slug,
                  // Un catalogue absent (maxCount 0) laisse la saisie libre.
                  cost: pos && pos.maxCount > 0 ? pos.cost : it.cost,
                });
              }}
              disabled={disabled}
              aria-label="poste"
              data-testid={testId ? `${testId}-position-${i}` : undefined}
              className="rounded border px-1.5 py-1 text-sm"
            >
              <option value="">poste…</option>
              {positions.map((pos) => (
                <option key={pos.slug} value={pos.slug} disabled={!pos.canAdd}>
                  {pos.maxCount > 0 ? purchaseOptionLabel(pos) : pos.name}
                </option>
              ))}
            </select>
          )}
          {/* Journalier du match : recrutement (règle BB, étape EMBAUCHES).
              Le prix est pré-rempli (coût du poste + surcoût de l'évolution
              prise à l'étape 3) ; le serveur le recalcule à la validation. */}
          {it.kind === "journeyman" && (
            <select
              value={it.journeymanId ?? ""}
              onChange={(e) => {
                const id = e.target.value || undefined;
                const j = journeymen.find((jm) => jm.id === id);
                update(i, {
                  journeymanId: id,
                  name: j?.name ?? "",
                  cost: id ? (journeymanHireCost(id) ?? it.cost) : it.cost,
                });
              }}
              disabled={disabled}
              aria-label="journalier"
              data-testid={testId ? `${testId}-journeyman-${i}` : undefined}
              className="rounded border px-1.5 py-1 text-sm"
            >
              <option value="">journalier…</option>
              {journeymen.map((j) => (
                <option key={j.id} value={j.id}>
                  {`N°${j.number} ${j.name} — ${j.positionName}`}
                </option>
              ))}
            </select>
          )}
          {/* Staff : sous-type matérialisé, avec son plafond et son prix.
              Un roster sans apothicaire (morts-vivants…) le voit grisé. */}
          {it.kind === "staff" && (
            <select
              value={it.staff ?? ""}
              onChange={(e) => {
                const kind = (e.target.value || undefined) as
                  | StaffKind
                  | undefined;
                const opt = kind ? staffOption(kind) : null;
                update(i, { staff: kind, cost: opt ? opt.cost : it.cost });
              }}
              disabled={disabled}
              aria-label="type de staff"
              data-testid={testId ? `${testId}-staff-${i}` : undefined}
              className="rounded border px-1.5 py-1 text-sm"
            >
              <option value="">type…</option>
              {STAFF_KINDS.map((k) => {
                const opt = staffOption(k.value);
                return (
                  <option
                    key={k.value}
                    value={k.value}
                    disabled={!!opt && !opt.canAdd}
                  >
                    {opt ? purchaseOptionLabel(opt) : k.label}
                  </option>
                );
              })}
            </select>
          )}
          {purchaseHasNameField(it.kind) ? (
            <input
              value={it.name}
              onChange={(e) => update(i, { name: e.target.value })}
              disabled={disabled}
              placeholder={purchaseNamePlaceholder(it.kind)}
              className="min-w-0 flex-1 rounded border px-2 py-1 text-sm"
            />
          ) : (
            <span className="flex-1" />
          )}
          <input
            type="number"
            min={0}
            value={it.cost}
            onChange={(e) => update(i, { cost: Number(e.target.value) || 0 })}
            disabled={disabled}
            placeholder="Coût (po)"
            aria-label="coût"
            data-testid={testId ? `${testId}-cost-${i}` : undefined}
            className="w-24 rounded border px-2 py-1 text-sm"
          />
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(list.filter((_, idx) => idx !== i))}
              className="px-1.5 text-sm text-red-600"
              aria-label="retirer"
            >
              ✕
            </button>
          )}
          {/* Le prix reste corrigeable (ajustement de ligue), mais un écart
              au catalogue est signalé : c'est ce montant qui débite la
              trésorerie. */}
          {(() => {
            const ref = catalogueCost(it);
            if (ref === null || ref === it.cost) return null;
            return (
              <span
                data-testid={testId ? `${testId}-cost-hint-${i}` : undefined}
                className="w-full text-[11px] text-amber-700"
              >
                Prix catalogue : {formatGold(ref)}
              </span>
            );
          })()}
        </div>
      ))}
      {!disabled && (
        <button
          type="button"
          onClick={() =>
            onChange([...list, { kind: "player", name: "", cost: 0 }])
          }
          className="text-xs font-medium text-blue-600"
          data-testid={testId ? `${testId}-add` : undefined}
        >
          + achat
        </button>
      )}
    </div>
  );
}

/**
 * Une étape numérotée de la séquence d'après-match (livre p.68). Les cinq
 * étapes sont un ORDRE de jeu, pas une décoration : le numéro et le titre
 * sont affichés pour que le coach saisisse dans le bon ordre.
 */
function SequenceStep({
  step,
  title,
  side,
  children,
}: {
  step: number;
  title: string;
  side: "home" | "away";
  children: ReactNode;
}) {
  return (
    <section
      data-testid={`post-match-step-${step}-${side}`}
      className="space-y-2 rounded border border-slate-200 bg-white p-2"
    >
      <h4 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-nuffle-bronze">
        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-nuffle-bronze text-[10px] font-bold text-white">
          {step}
        </span>
        {title}
      </h4>
      {children}
    </section>
  );
}

export function PostMatchPanel({
  initial,
  home,
  away,
  disabled: readOnly,
  isCommissioner = false,
  onSave,
  onDirtyChange,
  editableSides = ["home", "away"],
  computedSpp = {},
  autoWinnings,
  journeymanHireCost,
  purchaseOptions,
  onGoToAdvancements,
}: {
  initial: PostMatchValues;
  home: SheetTeam | null;
  away: SheetTeam | null;
  disabled?: boolean;
  isCommissioner?: boolean;
  onSave: SheetSave;
  onDirtyChange?: (dirty: boolean) => void;
  editableSides?: readonly ("home" | "away")[];
  /** SPP autoritaire par teamPlayerId (calcul officiel serveur). */
  computedSpp?: Record<string, number>;
  /** Gains auto-calculés (depuis la popularité) par côté, en po. */
  autoWinnings?: { home: number; away: number };
  /**
   * Prix de recrutement d'un journalier ayant joué le match : coût de son
   * poste + surcoût de l'évolution qu'il a prise à l'étape 3. Résolu par la
   * page (qui connaît les évolutions stagées) ; le serveur le recalcule à
   * la validation.
   */
  journeymanHireCost?: (journeymanId: string) => number | null;
  /**
   * Catalogue d'embauche par côté (postes du roster avec quota et prix,
   * staff avec ses plafonds), servi par `reference.purchases`. Absent, la
   * saisie du poste et du montant reste libre comme auparavant.
   */
  purchaseOptions?: { home?: PurchaseOptions; away?: PurchaseOptions };
  /**
   * Bascule vers l'onglet « Évolutions » (étape 3 de la séquence). Absent,
   * l'étape rappelle seulement où la saisie se fait.
   */
  onGoToAdvancements?: () => void;
}) {
  const playerIn = (team: SheetTeam | null, id: string) => team?.players.some((player) => player.id === id);
  const matchPlayerIn = (team: SheetTeam | null, id: string) =>
    playerIn(team, id) || team?.journeymen?.some((player) => player.id === id) ||
    team?.starPlayersHired?.some((player) => player.id === id) || team?.raisedDead?.id === id;
  const draft = useSheetDraft({
    winningsHomeManual: initial.winningsHomeManual,
    winningsAwayManual: initial.winningsAwayManual,
    dedicatedFansDeltaHome: initial.dedicatedFansDeltaHome,
    dedicatedFansDeltaAway: initial.dedicatedFansDeltaAway,
    rankingBonusHome: initial.rankingBonusHome ?? null,
    rankingBonusAway: initial.rankingBonusAway ?? null,
    motmHome: initial.motmPlayerIds.find((id) => matchPlayerIn(home, id)) ?? null,
    motmAway: initial.motmPlayerIds.find((id) => matchPlayerIn(away, id)) ?? null,
    costlyErrorsHome: initial.costlyErrorsHome,
    costlyErrorsAway: initial.costlyErrorsAway,
    purchasesHome: initial.purchasesHome,
    purchasesAway: initial.purchasesAway,
    firedPlayerIdsHome: initial.firedPlayerIds.filter((id) => playerIn(home, id)),
    firedPlayerIdsAway: initial.firedPlayerIds.filter((id) => playerIn(away, id)),
    sppBonusHome: initial.sppBonus.filter((entry) => playerIn(home, entry.playerId)),
    sppBonusAway: initial.sppBonus.filter((entry) => playerIn(away, entry.playerId)),
  });
  const disabled = readOnly || draft.busy;
  useEffect(() => onDirtyChange?.(draft.dirty), [draft.dirty, onDirtyChange]);

  const winH = draft.values.winningsHomeManual?.toString() ?? "";
  const setWinH = (value: string) => draft.set("winningsHomeManual", value === "" ? null : Number(value));
  const winA = draft.values.winningsAwayManual?.toString() ?? "";
  const setWinA = (value: string) => draft.set("winningsAwayManual", value === "" ? null : Number(value));
  const fansH = draft.values.dedicatedFansDeltaHome;
  const setFansH = (value: number) => draft.set("dedicatedFansDeltaHome", value);
  const fansA = draft.values.dedicatedFansDeltaAway;
  const setFansA = (value: number) => draft.set("dedicatedFansDeltaAway", value);
  const ceH = draft.values.costlyErrorsHome;
  const setCeH = (value: CostlyError[]) => draft.set("costlyErrorsHome", value);
  const ceA = draft.values.costlyErrorsAway;
  const setCeA = (value: CostlyError[]) => draft.set("costlyErrorsAway", value);
  const buyH = draft.values.purchasesHome;
  const setBuyH = (value: Purchase[]) => draft.set("purchasesHome", value);
  const buyA = draft.values.purchasesAway;
  const setBuyA = (value: Purchase[]) => draft.set("purchasesAway", value);
  const firedH = draft.values.firedPlayerIdsHome;
  const setFiredH = (value: string[]) => draft.set("firedPlayerIdsHome", value);
  const firedA = draft.values.firedPlayerIdsAway;
  const setFiredA = (value: string[]) => draft.set("firedPlayerIdsAway", value);
  const rbH = draft.values.rankingBonusHome?.toString() ?? "";
  const setRbH = (value: string) => draft.set("rankingBonusHome", value === "" ? null : Number(value));
  const rbA = draft.values.rankingBonusAway?.toString() ?? "";
  const setRbA = (value: string) => draft.set("rankingBonusAway", value === "" ? null : Number(value));
  const sppH = draft.values.sppBonusHome;
  const setSppH = (value: SppBonusEntry[]) => draft.set("sppBonusHome", value);
  const sppA = draft.values.sppBonusAway;
  const setSppA = (value: SppBonusEntry[]) => draft.set("sppBonusAway", value);
  const motmHome = draft.values.motmHome ?? "";
  const motmAway = draft.values.motmAway ?? "";
  const setMotmSide = (side: "home" | "away", id: string) =>
    draft.set(side === "home" ? "motmHome" : "motmAway", id || null);

  const save = () => draft.submit((patch) => {
    for (const key of ["sppBonusHome", "sppBonusAway"] as const) {
      const entries = patch[key] as SppBonusEntry[] | undefined;
      if (entries) patch[key] = entries.filter((entry) => entry.playerId && entry.spp);
    }
    for (const key of ["firedPlayerIdsHome", "firedPlayerIdsAway"] as const) {
      const entries = patch[key] as string[] | undefined;
      if (entries) patch[key] = entries.filter(Boolean);
    }
    return onSave(patch);
  });

  /**
   * Trésorerie disponible à l'étape 4 de la séquence de fin de match
   * (EMBAUCHES) : cagnotte FIGÉE au début du match + gains consignés à
   * l'étape 1. Les coups de pouce de l'avant-match sont déjà payés (petty
   * cash / trésorerie) et les erreurs coûteuses viennent APRÈS (étape 5).
   */
  const treasuryBefore = (
    team: SheetTeam | null,
    manualWinnings: string,
    auto: number,
  ): number =>
    (team?.treasury ?? 0) +
    (manualWinnings !== "" ? Number(manualWinnings) || 0 : auto);

  const sides = [
    {
      side: "home" as const,
      team: home,
      name: home?.name ?? "Domicile",
      treasuryBeforePurchases: treasuryBefore(
        home,
        winH,
        autoWinnings?.home ?? 0,
      ),
      win: winH,
      setWin: setWinH,
      fans: fansH,
      setFans: setFansH,
      motmVal: motmHome,
      ce: ceH,
      setCe: setCeH,
      buy: buyH,
      setBuy: setBuyH,
      rb: rbH,
      setRb: setRbH,
      spp: sppH,
      setSpp: setSppH,
      fired: firedH,
      setFired: setFiredH,
    },
    {
      side: "away" as const,
      team: away,
      name: away?.name ?? "Extérieur",
      treasuryBeforePurchases: treasuryBefore(
        away,
        winA,
        autoWinnings?.away ?? 0,
      ),
      win: winA,
      setWin: setWinA,
      fans: fansA,
      setFans: setFansA,
      motmVal: motmAway,
      ce: ceA,
      setCe: setCeA,
      buy: buyA,
      setBuy: setBuyA,
      rb: rbA,
      setRb: setRbA,
      spp: sppA,
      setSpp: setSppA,
      fired: firedA,
      setFired: setFiredA,
    },
  ];

  return (
    <section
      data-testid="post-match-panel"
      className="rounded-lg border bg-white p-4"
    >
      <h2 className="text-sm font-bold uppercase tracking-wide text-nuffle-bronze">
        Fin du match
      </h2>
      {/* E41 — la séquence d'après-match est une RÈGLE, pas une mise en
          page : une compétence gagnée à l'étape 3 change le prix d'embauche
          d'un journalier à l'étape 4, et les embauches précèdent les renvois.
          Les étapes sont donc numérotées et rendues dans cet ordre. */}
      <p
        data-testid="post-match-sequence-legend"
        className="mb-3 mt-1 text-[11px] text-slate-500"
      >
        Séquence d&apos;après-match, dans l&apos;ordre du livre :{" "}
        <strong>1</strong> résultats et gains · <strong>2</strong> fans dévoués
        · <strong>3</strong> amélioration de joueurs · <strong>4</strong>{" "}
        embauches puis renvois · <strong>5</strong> erreurs coûteuses.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {sides.map((c) => (
          <div
            key={c.side}
            className="space-y-3 rounded border bg-slate-50/60 p-3"
          >
            <div className="text-sm font-semibold text-nuffle-anthracite">
              {c.name}
            </div>

            <SequenceStep
              step={1}
              title="Consigner résultats et gains"
              side={c.side}
            >
              <label className="block text-xs">
                Joueur du match
                <PlayerSelect
                  team={c.team}
                  value={c.motmVal}
                  onChange={(id) => setMotmSide(c.side, id)}
                  disabled={disabled || !editableSides.includes(c.side)}
                  testId={`motm-${c.side}`}
                />
              </label>

              <label className="block text-xs">
                Gains (override, sinon auto)
                <input
                  type="number"
                  min={0}
                  value={c.win}
                  onChange={(e) => c.setWin(e.target.value)}
                  disabled={disabled || !editableSides.includes(c.side)}
                  placeholder="auto"
                  data-testid={`winnings-${c.side}`}
                  className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                />
                {autoWinnings ? (
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Gains auto :{" "}
                    {(c.side === "home"
                      ? autoWinnings.home
                      : autoWinnings.away
                    ).toLocaleString("fr-FR")}{" "}
                    po
                  </span>
                ) : null}
              </label>

              {isCommissioner && (
                <label className="block text-xs">
                  Bonus au classement (points)
                  <input
                    type="number"
                    value={c.rb}
                    onChange={(e) => c.setRb(e.target.value)}
                    disabled={disabled || !editableSides.includes(c.side)}
                    placeholder="0"
                    data-testid={`ranking-bonus-${c.side}`}
                    className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                  />
                  <span className="mt-0.5 block text-[11px] text-slate-400">
                    Compté dans la colonne bonus (« Bo ») du classement, à part
                    des points génériques.
                  </span>
                </label>
              )}
            </SequenceStep>

            <SequenceStep
              step={2}
              title="Mettre à jour les fans dévoués"
              side={c.side}
            >
              <label className="block text-xs">
                Fans dévoués
                <select
                  value={c.fans}
                  onChange={(e) => c.setFans(Number(e.target.value))}
                  disabled={disabled || !editableSides.includes(c.side)}
                  data-testid={`fans-${c.side}`}
                  className="mt-1 block w-full rounded border px-2 py-2 text-sm"
                >
                  <option value={-1}>-1</option>
                  <option value={0}>0</option>
                  <option value={1}>+1</option>
                </select>
                {typeof c.team?.dedicatedFans === "number" ? (
                  <span
                    data-testid={`fans-hint-${c.side}`}
                    className="mt-0.5 block text-[11px] text-slate-500"
                  >
                    Actuel : {c.team.dedicatedFans} — vainqueur : +1 si D6 ≥{" "}
                    {c.team.dedicatedFans} · perdant : −1 si D6 &lt;{" "}
                    {c.team.dedicatedFans}
                  </span>
                ) : null}
              </label>
            </SequenceStep>

            <SequenceStep
              step={3}
              title="Amélioration de joueurs"
              side={c.side}
            >
              {/* SPP estimés (auto, depuis les évènements + MVP). Read-only :
                  le calcul officiel est appliqué à la validation. */}
              {(() => {
                // Les journaliers gagnent aussi des PSP (ils comptent à leur
                // recrutement, étape 4) : ils figurent dans l'estimation.
                const players = [
                  ...(c.team?.players ?? []),
                  ...(c.team?.journeymen ?? []),
                  ...(c.team?.raisedDead ? [c.team.raisedDead] : []),
                ].filter((p) => (computedSpp[p.id] ?? 0) > 0);
                if (players.length === 0) return null;
                const total = players.reduce(
                  (acc, p) => acc + (computedSpp[p.id] ?? 0),
                  0,
                );
                return (
                  <div
                    className="rounded border border-emerald-200 bg-emerald-50/60 p-2 text-xs"
                    data-testid={`auto-spp-${c.side}`}
                  >
                    <div className="mb-1 font-medium text-emerald-800">
                      SPP estimés (auto) · +{total}
                    </div>
                    <ul className="space-y-0.5 text-emerald-900/80">
                      {players.map((p) => (
                        <li key={p.id} className="flex justify-between gap-2">
                          <span className="truncate">
                            N°{p.number} {p.name}
                          </span>
                          <span className="tabular-nums">
                            +{computedSpp[p.id]}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-[10px] text-emerald-700/70">
                      Appliqué au roster à la validation du commissaire.
                    </p>
                  </div>
                );
              })()}

              <div className="text-xs">
                <div className="mb-1 font-medium text-slate-600">
                  SPP bonus (Nuffle)
                </div>
                <SppBonusEditor
                  team={c.team}
                  entries={c.spp}
                  onChange={c.setSpp}
                  disabled={disabled || !editableSides.includes(c.side)}
                  testId={`spp-bonus-${c.side}`}
                />
              </div>

              {/* Les paliers d'évolution se saisissent dans l'onglet dédié.
                  Le rappel est ici parce que l'étape 3 se joue AVANT les
                  embauches : une compétence prise maintenant renchérit le
                  recrutement d'un journalier à l'étape 4. */}
              <p
                data-testid={`advancements-hint-${c.side}`}
                className="rounded border border-sky-200 bg-sky-50/70 px-2 py-1.5 text-[11px] text-sky-900"
              >
                Les paliers d&apos;évolution se saisissent dans l&apos;onglet{" "}
                <strong>Évolutions</strong>
                {onGoToAdvancements ? (
                  <>
                    {" — "}
                    <button
                      type="button"
                      onClick={onGoToAdvancements}
                      data-testid={`go-to-advancements-${c.side}`}
                      className="font-semibold underline"
                    >
                      y aller
                    </button>
                  </>
                ) : null}
                . Une compétence prise ici renchérit le recrutement d&apos;un
                journalier à l&apos;étape 4.
              </p>
            </SequenceStep>

            <SequenceStep step={4} title="Embauches puis renvois" side={c.side}>
              <div className="text-xs">
                <div className="mb-1 font-medium text-slate-600">
                  Embauches (achats)
                </div>
                <PurchaseEditor
                  list={c.buy}
                  onChange={c.setBuy}
                  disabled={disabled || !editableSides.includes(c.side)}
                  testId={`purchases-${c.side}`}
                  team={c.team}
                  treasuryBefore={c.treasuryBeforePurchases}
                  journeymanHireCost={journeymanHireCost ?? (() => null)}
                  options={purchaseOptions?.[c.side]}
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  « Dépense diverse » débite seulement la trésorerie (aucun
                  joueur/relance/staff créé).
                </p>
                {/* Le Trois-quart relevé pendant le match s'embauche ici —
                    gratuitement (mort relevé) ou au prix du poste (Contaminé,
                    comme un journalier) — tant que la liste ne compte pas
                    déjà 16 joueurs, sinon il est perdu. */}
                {c.team?.raisedDead &&
                !c.buy.some((p) => p.kind === "raised_dead") ? (
                  <p
                    data-testid={`raise-dead-hire-hint-${c.side}`}
                    className="mt-1 rounded border border-violet-200 bg-violet-50 px-2 py-1.5 text-[11px] text-violet-900"
                  >
                    {raisedDeadWording(c.team.raisedDead.source).emoji}{" "}
                    <strong>{c.team.raisedDead.name}</strong>
                    {raisedDeadWording(c.team.raisedDead.source).free
                      ? ", relevé d'entre les morts, peut rejoindre le roster "
                      : ", contaminé, peut rejoindre le roster comme un journalier "}
                    <strong>
                      {raisedDeadWording(c.team.raisedDead.source).free
                        ? "gratuitement"
                        : `pour ${formatGold(c.team.raisedDead.hireCost ?? 0)}`}
                    </strong>
                    {c.team.raiseDead?.canHire === false
                      ? " — mais la liste compte déjà 16 joueurs : sinon, il est perdu."
                      : "."}
                    {!disabled && c.team.raiseDead?.canHire !== false ? (
                      <>
                        {" "}
                        <button
                          type="button"
                          onClick={() =>
                            c.setBuy([
                              ...c.buy,
                              {
                                kind: "raised_dead",
                                name: c.team?.raisedDead?.name ?? "",
                                cost: c.team?.raisedDead?.hireCost ?? 0,
                                position: c.team?.raisedDead?.position,
                              },
                            ])
                          }
                          data-testid={`raise-dead-hire-add-${c.side}`}
                          className="font-semibold underline"
                        >
                          L&apos;embaucher
                        </button>
                      </>
                    ) : null}
                  </p>
                ) : null}
              </div>

              <div className="text-xs">
                <div className="mb-1 font-medium text-slate-600">
                  Renvois (licenciements)
                </div>
                <FiredEditor
                  team={c.team}
                  ids={c.fired}
                  onChange={c.setFired}
                  disabled={disabled || !editableSides.includes(c.side)}
                  testId={`fired-${c.side}`}
                />
                <p className="mt-1 text-[10px] text-slate-500">
                  Les embauches précèdent les renvois : sans place pour un
                  positionnel, il faut attendre le match suivant.
                </p>
              </div>
            </SequenceStep>

            <SequenceStep step={5} title="Erreurs coûteuses" side={c.side}>
              <div className="text-xs">
                <ExpensiveMistakeHelper
                  treasuryAtStep={
                    c.treasuryBeforePurchases -
                    c.buy.reduce((sum, p) => sum + (p.cost || 0), 0)
                  }
                  onAdd={(entry) => c.setCe([...c.ce, entry])}
                  disabled={disabled || !editableSides.includes(c.side)}
                  testId={`expensive-mistake-${c.side}`}
                />
                <CostlyErrorEditor
                  list={c.ce}
                  onChange={c.setCe}
                  disabled={disabled || !editableSides.includes(c.side)}
                  testId={`costly-${c.side}`}
                />
              </div>
            </SequenceStep>
          </div>
        ))}
      </div>

      <DraftConflict draft={draft} />
      {!readOnly && (
        <button
          type="button"
          onClick={save}
          disabled={draft.busy || !draft.dirty || !!draft.conflict}
          data-testid="save-post-match"
          className="mt-3 rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          Enregistrer la fin de match
        </button>
      )}
    </section>
  );
}

// ────────────────────────────── INVALIDATION ──────────────────────────────

export function InvalidateControl({
  canInvalidate,
  reasonClosed,
  deadCount = 0,
  firedCount = 0,
  onInvalidate,
}: {
  canInvalidate: boolean;
  reasonClosed?: string;
  /** Nb de joueurs tués dans ce match : l'invalidation les ressuscitera. */
  deadCount?: number;
  /** Nb de joueurs licenciés par cette feuille : ils seront réintégrés. */
  firedCount?: number;
  onInvalidate: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  if (!canInvalidate) {
    return (
      <p className="text-xs text-slate-500" data-testid="invalidate-closed">
        Invalidation impossible
        {reasonClosed === "both_teams_played_later"
          ? " : les 2 equipes ont deja rejoue."
          : "."}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-testid="invalidate-control">
      {deadCount > 0 && (
        <p
          className="rounded border border-amber-400 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900"
          data-testid="invalidate-dead-warning"
        >
          ⚠️ {deadCount} joueur{deadCount > 1 ? "s" : ""} tué
          {deadCount > 1 ? "s" : ""} dans ce match{" "}
          {deadCount > 1 ? "seront ressuscités" : "sera ressuscité"} (statut «
          mort » annulé) si vous invalidez la feuille.
        </p>
      )}
      {firedCount > 0 && (
        <p
          className="rounded border border-amber-400 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900"
          data-testid="invalidate-fired-warning"
        >
          ⚠️ {firedCount} joueur{firedCount > 1 ? "s" : ""} licencié
          {firedCount > 1 ? "s" : ""} par cette feuille{" "}
          {firedCount > 1 ? "seront réintégrés" : "sera réintégré"} au roster si
          vous invalidez la feuille.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Motif (optionnel)"
          className="rounded border px-2 py-1 text-sm"
        />
        <button
          type="button"
          className="rounded bg-red-600 px-3 py-2 text-sm text-white disabled:opacity-50"
          disabled={busy}
          onClick={async () => {
            const undone = [
              deadCount > 0
                ? `${deadCount} joueur(s) tué(s) ressuscité(s)`
                : null,
              firedCount > 0
                ? `${firedCount} joueur(s) licencié(s) réintégré(s)`
                : null,
            ].filter(Boolean);
            if (
              undone.length > 0 &&
              !window.confirm(
                `Invalider ce match aura pour effet : ${undone.join(", ")}. Confirmer ?`,
              )
            ) {
              return;
            }
            setBusy(true);
            try {
              await onInvalidate(reason);
            } finally {
              setBusy(false);
            }
          }}
          data-testid="invalidate-sheet"
        >
          Invalider le match
        </button>
      </div>
    </div>
  );
}
