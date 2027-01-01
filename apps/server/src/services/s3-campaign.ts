import {
  buildEngineRoster,
  runFullDriver,
  extractNewLogEntries,
  replayJournal,
  ENGINE_VER,
  type SimInput,
} from "@bb/sim-engine";
import { isDeepStrictEqual } from "node:util";
import { engineVersion } from "./engine-journal";

export type Catalogue = NonNullable<Parameters<typeof buildEngineRoster>[3]>;
export function fixture(
  catalogue: Catalogue,
  home: string,
  away: string,
  seed: number,
): SimInput {
  function team(side: "home" | "away", slug: string) {
    const roster = buildEngineRoster(side, slug, 13, catalogue);
    if (roster.length < 11) throw new Error("Effectif incomplet " + slug);
    return { side, id: side + "-" + slug, name: slug, roster };
  }
  return { seed, home: team("home", home), away: team("away", away) };
}

export function simulate(input: SimInput) {
  const start = performance.now();
  const incidents: string[] = [];
  const skills = new Map<string, number>();
  const record = {
    seed: input.seed,
    home: input.home.name,
    away: input.away.name,
    version: ENGINE_VER,
    engineVersion,
    ruleset: "season_3",
    steps: 0,
    turnovers: 0,
    blocks: 0,
    score: "—",
    ended: false,
    incidents,
  };
  try {
    const result = runFullDriver(input, {
      onFallback: (index, move, reason) =>
        incidents.push(index + 1 + " " + reason + " " + move.type),
    });
    const { journal, fullReplay } = result;
    if (!journal || !fullReplay) throw new Error("Journal absent");
    const { initialState, moves, states } = fullReplay;
    if (initialState.ruleset === "season_2")
      throw new Error("Mauvaise édition");
    record.steps = moves.length;
    record.turnovers = result.summary.turnoverCount;
    record.blocks = moves.filter(
      (m) => m.type === "BLOCK" || m.type === "BLITZ",
    ).length;
    record.ended = states.at(-1)?.gamePhase === "ended";
    record.score = result.summary.score.home + "–" + result.summary.score.away;
    if (!record.ended) incidents.push("arrêt prématuré après " + moves.length);
    for (const [i, state] of states.entries()) {
      const prev = i === 0 ? initialState : states[i - 1];
      for (const entry of extractNewLogEntries(prev, state)) {
        const slug = entry.details?.skill;
        if (typeof slug === "string")
          skills.set(slug, (skills.get(slug) ?? 0) + 1);
      }
      for (const player of state.players) {
        if (!player.usedRerollSkills?.length) continue;
        const before = prev.players.find(
          (p) => p.id === player.id,
        )?.usedRerollSkills;
        for (const slug of player.usedRerollSkills)
          if (!before?.includes(slug))
            skills.set(
              "relance/" + slug,
              (skills.get("relance/" + slug) ?? 0) + 1,
            );
      }
      const occupied = state.players
        .filter((p) => p.pos.x >= 0)
        .map((p) => p.pos.x + "," + p.pos.y);
      if (
        new Set(occupied).size !== occupied.length &&
        !state.pendingPushChoice &&
        !incidents.some((s) => s.includes("superposition"))
      )
        incidents.push(i + 1 + " superposition");
    }
    const replay = replayJournal(JSON.parse(JSON.stringify(journal)));
    if (replay.states.length !== states.length)
      incidents.push("journal tronqué");
    const mismatch = states.findIndex(
      (state, i) =>
        !isDeepStrictEqual(
          JSON.parse(JSON.stringify(state)),
          JSON.parse(JSON.stringify(replay.states[i] ?? null)),
        ),
    );
    if (mismatch >= 0) incidents.push(mismatch + 1 + " divergence");
  } catch (error) {
    incidents.push(error instanceof Error ? error.message : "Erreur moteur");
  }
  return {
    ...record,
    skills: Object.fromEntries([...skills].sort()),
    elapsedMs: Math.round(performance.now() - start),
  };
}
