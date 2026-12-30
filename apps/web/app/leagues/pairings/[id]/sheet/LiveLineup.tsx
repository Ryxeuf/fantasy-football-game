import {
  getTeamSpriteManifest,
  resolveTabletopMiniatureFrame,
} from "@bb/game-engine";
import SkillTooltip from "../../../../components/SkillTooltip";
import type { SheetTeam } from "./_components/MatchSheetPanels";
import type { EventKind } from "./event-fields";

type Entry = {
  kind: EventKind;
  actorPlayerId: string | null;
  targetPlayerId: string | null;
  injurySeverity: string | null;
};
export function playerStates(events: readonly Entry[]) {
  const states = new Map<string, string>();
  for (const e of events) {
    const id = e.actorPlayerId;
    if (id && e.kind === "ko") states.set(id, "KO");
    if (id && e.kind === "ko_return" && states.get(id) === "KO")
      states.delete(id);
    if (id && e.kind === "expulsion") states.set(id, "Expulsé");
    const victim = e.targetPlayerId ?? id;
    if (victim && e.injurySeverity && e.injurySeverity !== "healed")
      states.set(victim, "Blessé");
  }
  return states;
}

export default function LiveLineup({
  side,
  selected,
  choose,
  events,
}: {
  side: SheetTeam;
  selected: string;
  choose: (id: string) => void;
  events: readonly Entry[];
}) {
  const states = playerStates(events);
  const current = side.players.find((p) => p.id === selected);
  const atlas = getTeamSpriteManifest(side.roster);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1 sm:grid-cols-5">
        {side.players
          .filter((p) => !p.dead && !p.missNextMatch)
          .map((p) => {
            const frame =
              atlas?.frames[
                resolveTabletopMiniatureFrame(side.roster, p.position) ?? "idle"
              ];
            return (
              <button
                type="button"
                key={p.id}
                aria-pressed={p.id === selected}
                onClick={() => choose(p.id)}
                className="min-w-0 rounded-lg border bg-white p-1 text-xs aria-pressed:border-emerald-800 aria-pressed:bg-emerald-100"
              >
                {frame && atlas && (
                  <span
                    aria-hidden
                    className="mx-auto block size-10"
                    style={{
                      backgroundImage: "url(" + atlas.atlasUrl + ")",
                      backgroundSize: "auto 40px",
                      backgroundPosition: (-40 * frame.x) / frame.w + "px 0",
                    }}
                  />
                )}
                <strong className="block truncate">
                  #{p.number} {p.name}
                </strong>
                <span className="block truncate">
                  {p.positionName ?? p.position}
                </span>
                {states.has(p.id) && (
                  <strong className="text-red-800">{states.get(p.id)}</strong>
                )}
              </button>
            );
          })}
      </div>
      {current?.skills && (
        <div className="flex flex-wrap gap-2">
          {current.skills
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => (
              <SkillTooltip key={s} skillSlug={s} />
            ))}
        </div>
      )}
    </div>
  );
}
