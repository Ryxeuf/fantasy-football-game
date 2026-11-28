"use client";

import { useEffect, useMemo, useState } from "react";
import {
  TEAM_ROSTERS_BY_RULESET,
  DEFAULT_RULESET,
  getPositionBySlug,
  SURCHARGE_PER_ADVANCEMENT,
  type Ruleset,
} from "@bb/game-engine";
import { apiRequest } from "../../../../../lib/api-client";
import SkillTooltip from "../../../../../me/teams/components/SkillTooltip";
import { makePlayerValueResolver } from "../../../../../me/teams/[id]/roster-player-value";
import {
  buildPositionMetaByPosition,
  type PositionMeta,
} from "../../../../../me/teams/[id]/roster-skill-access";
import type {
  SheetJourneyman,
  SheetPlayer,
  SheetRaisedDead,
} from "./MatchSheetPanels";

// ---------------------------------------------------------------------------
// Roster « version du match » : snapshot figé au DÉMARRAGE de la feuille
// (roster, staff, VE/VEA, trésorerie, fans). Le repli « état actuel » ne
// sert plus que le temps que le gel soit posé (capture best-effort).
// ---------------------------------------------------------------------------

export interface SnapshotPlayerView {
  name: string;
  /** Poste lisible quand on le connaît, slug sinon. */
  position: string;
  number: number;
  ma: number;
  st: number;
  ag: number;
  pa: number | null;
  av: number;
  skills: string;
  spp: number;
  advancements?: string;
}

/** Parse tolérant (JSON string PG/sqlite ou objet natif). */
export function parseRosterSnapshot(raw: unknown): {
  capturedAt?: number;
  roster?: string;
  ruleset?: string;
  players: SnapshotPlayerView[];
  treasury?: number;
  teamValue?: number;
  rerolls?: number;
  cheerleaders?: number;
  assistants?: number;
  apothecary?: boolean;
  dedicatedFans?: number;
} | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const players = (obj as { players?: unknown }).players;
  if (!Array.isArray(players)) return null;
  const o = obj as Record<string, unknown>;
  const number = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
  return {
    capturedAt: number(o.capturedAt),
    roster: typeof o.roster === "string" ? o.roster : undefined,
    ruleset: typeof o.ruleset === "string" ? o.ruleset : undefined,
    players: players as SnapshotPlayerView[],
    treasury: number(o.treasury),
    teamValue: number(o.teamValue),
    rerolls: number(o.rerolls),
    cheerleaders: number(o.cheerleaders),
    assistants: number(o.assistants),
    apothecary: typeof o.apothecary === "boolean" ? o.apothecary : undefined,
    dedicatedFans: number(o.dedicatedFans),
  };
}

/**
 * Noms de poste lisibles pour un roster/ruleset donnés (le snapshot stocke
 * les SLUGS de position). Fallback : la valeur brute (déjà lisible pour la
 * vue live et les journaliers).
 *
 * Repli seulement : la source de vérité est `Position.displayName` en base,
 * lue par `usePositionNames` ci-dessous. Le catalogue compilé affichait des
 * libellés périmés, et le slug brut pour un poste créé en admin (W15 de
 * l'audit).
 */
export function positionNameResolver(
  roster: string | undefined,
  ruleset: string | undefined,
): (position: string) => string {
  const rs = (ruleset as Ruleset) ?? DEFAULT_RULESET;
  const map =
    TEAM_ROSTERS_BY_RULESET[rs] ?? TEAM_ROSTERS_BY_RULESET[DEFAULT_RULESET];
  const def = roster
    ? (
        map as Record<
          string,
          { positions?: ReadonlyArray<{ slug: string; displayName: string }> }
        >
      )[roster]
    : undefined;
  const names = new Map<string, string>();
  for (const p of def?.positions ?? []) names.set(p.slug, p.displayName);
  return (position: string) => names.get(position) ?? position;
}

/**
 * Roster courant (tel que chargé par la feuille) ramené à la même vue que
 * le snapshot. Les joueurs sortis du roster (morts, licenciés) et les
 * absents (missNextMatch : ils ratent CE match) ne font pas partie de
 * l'équipe qui va jouer : on ne les liste pas.
 */
export function livePlayersToView(
  players: readonly SheetPlayer[] | undefined,
  journeymen: readonly SheetJourneyman[] = [],
  raisedDead: SheetRaisedDead | null = null,
): SnapshotPlayerView[] | null {
  if (
    (!players || players.length === 0) &&
    journeymen.length === 0 &&
    !raisedDead
  ) {
    return null;
  }
  return [
    ...(players ?? [])
      .filter((p) => !p.dead && !p.missNextMatch)
      .map((p) => ({
        name: p.name,
        position: p.positionName ?? p.position,
        number: p.number,
        ma: p.stats?.ma ?? 0,
        st: p.stats?.st ?? 0,
        ag: p.stats?.ag ?? 0,
        pa: p.stats?.pa ?? null,
        av: p.stats?.av ?? 0,
        skills: p.skills ?? "",
        spp: p.spp,
      })),
    // Journaliers dérivés (équipe à moins de 11 joueurs disponibles).
    ...journeymen.map((j) => ({
      name: j.name,
      position: j.positionName,
      number: j.number,
      ma: j.stats?.ma ?? 0,
      st: j.stats?.st ?? 0,
      ag: j.stats?.ag ?? 0,
      pa: j.stats?.pa ?? null,
      av: j.stats?.av ?? 0,
      skills: j.skills ?? "",
      spp: 0,
    })),
    ...(raisedDead ? [raisedDeadToView(raisedDead)] : []),
  ];
}

/**
 * Mort relevé (Maîtres de la Non-vie) : il rejoint la réserve PENDANT le
 * match, donc après le gel — il s'ajoute à la vue, figée ou live.
 */
export function raisedDeadToView(r: SheetRaisedDead): SnapshotPlayerView {
  return {
    name: r.name,
    position: r.positionName,
    number: r.number,
    ma: r.stats?.ma ?? 0,
    st: r.stats?.st ?? 0,
    ag: r.stats?.ag ?? 0,
    pa: r.stats?.pa ?? null,
    av: r.stats?.av ?? 0,
    skills: r.skills ?? "",
    spp: 0,
  };
}

/**
 * Roster d'une équipe, consultable depuis la feuille par les deux coachs
 * (et le commissaire) — y compris celui de l'adversaire.
 *
 * Deux états possibles :
 *  - la « version du match » quand le snapshot existe (figé au démarrage
 *    de la feuille) : c'est la référence pour ce match ;
 *  - à défaut, le roster COURANT de l'équipe, explicitement annoncé comme
 *    non figé. Sans ce repli, l'adversaire ne pouvait rien consulter tant
 *    que personne n'avait soumis, c'est-à-dire pendant toute la
 *    préparation du match.
 */
/**
 * Libellés de poste servis par la BASE (`/api/rosters/:slug` →
 * `Position.displayName`). Carte vide tant qu'elle n'est pas chargée, ou si
 * l'API échoue : l'appelant retombe alors sur le catalogue compilé.
 */
function usePositionMeta(
  roster: string | undefined,
  ruleset: string | undefined,
): Map<string, PositionMeta> {
  const [detail, setDetail] = useState<{
    roster: string;
    ruleset: string | undefined;
    meta: Map<string, PositionMeta>;
  }>();
  useEffect(() => {
    if (!roster) return;
    let cancelled = false;
    apiRequest<{
      roster?: {
        positions?: Array<{
          slug?: string | null;
          displayName?: string | null;
          cost?: number | null;
        }>;
      };
    }>(
      `/api/rosters/${encodeURIComponent(roster)}?ruleset=${encodeURIComponent(
        ruleset || DEFAULT_RULESET,
      )}`,
    )
      .then((r) => {
        if (cancelled) return;
        setDetail({
          roster,
          ruleset,
          meta: buildPositionMetaByPosition(r.roster?.positions),
        });
      })
      .catch(() => {
        if (!cancelled) setDetail(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [roster, ruleset]);
  return detail && detail.roster === roster && detail.ruleset === ruleset
    ? detail.meta
    : new Map();
}

export function RosterSection({
  label,
  coachName,
  rosterName,
  raw,
  livePlayers,
  journeymen,
  raisedDead,
  roster,
  ruleset,
}: {
  label: string;
  coachName?: string;
  rosterName?: string;
  raw: unknown;
  livePlayers?: readonly SheetPlayer[];
  /** Journaliers dérivés — inclus dans la vue « état actuel ». */
  journeymen?: readonly SheetJourneyman[];
  /**
   * Mort relevé pendant CE match (Maîtres de la Non-vie) : ajouté à la vue,
   * version du match ou état actuel — il est arrivé après le gel.
   */
  raisedDead?: SheetRaisedDead | null;
  /** Roster/édition de l'équipe : sert à lire les libellés de poste en base. */
  roster?: string;
  ruleset?: string;
}) {
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const snapshot = useMemo(() => parseRosterSnapshot(raw), [raw]);
  const live = useMemo(
    () => (snapshot ? null : livePlayersToView(livePlayers, journeymen ?? [])),
    [snapshot, livePlayers, journeymen],
  );
  const effectiveRoster = snapshot?.roster ?? roster;
  const effectiveRuleset = snapshot?.ruleset ?? ruleset;
  const positionMeta = usePositionMeta(effectiveRoster, effectiveRuleset);
  const fallbackName = useMemo(
    () => positionNameResolver(effectiveRoster, effectiveRuleset),
    [effectiveRoster, effectiveRuleset],
  );
  const positionName = (position: string): string =>
    positionMeta.get(position)?.displayName ?? fallbackName(position);
  const basePlayers = snapshot?.players ?? live;
  const players =
    basePlayers && raisedDead
      ? [...basePlayers, raisedDeadToView(raisedDead)]
      : basePlayers;
  if (!players || players.length === 0) return null;

  async function exportRoster() {
    if (!snapshot || !players || exporting) return;
    setExporting(true);
    setExportError(false);
    try {
      const { exportTeamToPDF } = await import(
        "../../../../../me/teams/utils/exportPDF"
      );
      const edition = effectiveRuleset === "season_2" ? "season_2" : DEFAULT_RULESET;
      const costPo = (position: string) =>
        positionMeta.get(position)?.costPo ??
        journeymen?.find((player) => player.positionName === position)?.cost ??
        (raisedDead?.positionName === position ? raisedDead.cost : undefined) ??
        (getPositionBySlug(position, edition)?.cost ?? 0) * 1000;
      await exportTeamToPDF(
        {
          name: label,
          roster: effectiveRoster ?? "",
          players,
          treasury: snapshot.treasury ?? null,
          teamValue: snapshot.teamValue,
          rerolls: snapshot.rerolls,
          cheerleaders: snapshot.cheerleaders,
          assistants: snapshot.assistants,
          apothecary: snapshot.apothecary,
          dedicatedFans: snapshot.dedicatedFans,
          matchRoster: { capturedAt: snapshot.capturedAt },
        },
        costPo,
        coachName,
        "fr",
        { positionName, rosterName },
        makePlayerValueResolver({
          served: undefined,
          hireCostOf: costPo,
          surchargeByType: SURCHARGE_PER_ADVANCEMENT,
        }),
      );
    } catch {
      setExportError(true);
    } finally {
      setExporting(false);
    }
  }

  const heading = snapshot
    ? `Roster de ${label} — version du match${
        snapshot.capturedAt
          ? ` (figé le ${new Date(snapshot.capturedAt).toLocaleDateString("fr-FR")})`
          : ""
      }`
    : `Roster de ${label} — état actuel (gel en cours)`;

  return (
    <div className="rounded border border-slate-200">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        data-testid={`snapshot-roster-toggle-${label}`}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-slate-700"
      >
        <span>{heading}</span>
        <span className="text-slate-400">{open ? "▲" : "▼"}</span>
      </button>
      {open ? (
        <div className="overflow-x-auto px-2 pb-2">
          {snapshot && (
            <div className="pb-2">
              <button
                type="button"
                onClick={() => void exportRoster()}
                disabled={exporting}
                className="rounded border border-slate-200 px-2 py-1 text-xs font-medium hover:bg-slate-50 focus-visible:outline disabled:opacity-50"
              >
                {exporting ? "Génération…" : "Exporter le roster du match (PDF)"}
              </button>
              {exportError && <p role="alert">Impossible d’exporter le roster du match.</p>}
            </div>
          )}
          <table className="w-full text-xs">
            <thead className="text-left uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-1 py-1">N°</th>
                <th className="px-1 py-1">Nom</th>
                <th className="px-1 py-1">Poste</th>
                <th className="px-1 py-1">M</th>
                <th className="px-1 py-1">F</th>
                <th className="px-1 py-1">AG</th>
                <th className="px-1 py-1">CP</th>
                <th className="px-1 py-1">AR</th>
                <th className="px-1 py-1">Compétences</th>
                <th className="px-1 py-1">PSP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...players]
                .sort((a, b) => a.number - b.number)
                .map((p) => (
                  <tr key={`${p.number}-${p.name}`}>
                    <td className="px-1 py-1 font-mono">{p.number}</td>
                    <td className="px-1 py-1 font-medium">{p.name}</td>
                    <td className="px-1 py-1 text-slate-500">
                      {positionName(p.position)}
                    </td>
                    <td className="px-1 py-1 tabular-nums">{p.ma}</td>
                    <td className="px-1 py-1 tabular-nums">{p.st}</td>
                    <td className="px-1 py-1 tabular-nums">{p.ag}+</td>
                    <td className="px-1 py-1 tabular-nums">
                      {p.pa != null ? `${p.pa}+` : "—"}
                    </td>
                    <td className="px-1 py-1 tabular-nums">{p.av}+</td>
                    <td className="px-1 py-1">
                      {/* Noms français + infobulle (slug brut avant). */}
                      <SkillTooltip skillsString={p.skills} />
                    </td>
                    <td className="px-1 py-1 tabular-nums">{p.spp}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
