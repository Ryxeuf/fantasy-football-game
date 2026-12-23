import { TEAM_ROSTERS_BY_RULESET, DEFAULT_RULESET, type Ruleset } from "@bb/game-engine";

export interface SnapshotPlayerView {
  id?: string;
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
 * lue par les consommateurs quand elle est disponible. Le catalogue compilé affichait des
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

