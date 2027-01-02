import type { GameState } from "@bb/game-engine";
import type { MatchEventInput, MatchEventTeam } from "./league-match-summary";

type Side = "home" | "away";
type Selection = { teamId: string | null; userId: string; createdAt: Date };
type Fixture = {
  homeTeamId: string;
  awayTeamId: string;
  homeOwnerId: string;
  awayOwnerId: string;
};
type Player = { id?: string; number: number; name: string };
type ResultState = Pick<
  GameState,
  | "matchStats"
  | "players"
  | "score"
  | "casualtyResults"
  | "lastingInjuryDetails"
>;
export class ProjectionError extends Error {}

// Match-start assigns A and B by selection time, independently of the calendar.
export function engineSides(ctx: Fixture, teams: Selection[]) {
  if (
    teams.length !== 2 ||
    teams[0].createdAt.getTime() === teams[1].createdAt.getTime()
  )
    throw new ProjectionError("Ordre des équipes indéterminé.");
  const side = (t: Selection): Side => {
    if (t.teamId === ctx.homeTeamId && t.userId === ctx.homeOwnerId)
      return "home";
    if (t.teamId === ctx.awayTeamId && t.userId === ctx.awayOwnerId)
      return "away";
    throw new ProjectionError(
      "Les équipes et leurs coachs doivent correspondre à la rencontre.",
    );
  };
  const A = side(teams[0]),
    B = side(teams[1]);
  if (A === B)
    throw new ProjectionError("Deux équipes distinctes sont requises.");
  return { A, B };
}

export function projectEngineResult(
  state: ResultState | undefined,
  sides: Record<"A" | "B", Side>,
  rosters: Record<Side, readonly Player[]>,
  winner?: string | null,
) {
  const events: (MatchEventInput & { meta?: { stat: string } })[] = [];
  const motmPlayerIds: string[] = [];
  if (winner) {
    if (winner !== "A" && winner !== "B")
      throw new ProjectionError("Vainqueur du forfait inconnu.");
    return {
      events,
      motmPlayerIds,
      forfeitSide: sides[winner === "A" ? "B" : "A"],
    };
  }
  if (!state?.score || !state.matchStats || !Array.isArray(state.players))
    throw new ProjectionError("État final incomplet.");
  const seen = new Set<string>();
  const totals = { A: 0, B: 0 };
  for (const p of state.players) {
    const team: MatchEventTeam = sides[p.team];
    const stats = state.matchStats[p.id];
    const injury = state.casualtyResults?.[p.id];
    if (!stats && !injury) continue;
    if (!team || seen.has(p.id))
      throw new ProjectionError("Joueur moteur ambigu.");
    seen.add(p.id);
    const roster = rosters[team];
    const player =
      roster.find((x) => x.id === p.id) ??
      roster.find((x) => x.number === p.number && x.name === p.name);
    const substitutes = state.players.filter(
      (x) => x.team === p.team && x.isJourneyman,
    );
    const actorPlayerId = p.isJourneyman
      ? "journeyman-" + team + "-" + (substitutes.indexOf(p) + 1)
      : player?.id;
    if (
      !actorPlayerId &&
      (stats?.touchdowns ||
        stats?.completions ||
        stats?.interceptions ||
        stats?.casualties ||
        stats?.mvp)
    )
      throw new ProjectionError(
        "Impossible de rattacher les statistiques au roster figé : " + p.name,
      );
    function emit(kind: MatchEventInput["kind"], count = 0) {
      if (!Number.isInteger(count) || count < 0 || count > 256)
        throw new ProjectionError("Compteur moteur invalide.");
      for (let i = 0; i < count; i++)
        events.push({ team, actorPlayerId, kind });
    }
    totals[p.team] += stats?.touchdowns ?? 0;
    emit("touchdown", stats?.touchdowns);
    emit("pass_complete", stats?.completions);
    emit("interception", stats?.interceptions);
    emit("casualty", stats?.casualties);
    if (stats?.mvp && actorPlayerId) motmPlayerIds.push(actorPlayerId);
    // The final counters do not identify which block caused a particular injury.
    // Keep victim effects separate, without crediting a second casualty.
    if (injury) {
      if (!actorPlayerId)
        throw new ProjectionError(
          "Joueur blessé absent du roster figé : " + p.name,
        );
      const severity = {
        dead: "dead",
        badly_hurt: "badly_hurt",
        seriously_hurt: "mng",
        serious_injury: "niggling",
        lasting_injury: "stat_loss",
      }[injury];
      const stat = state.lastingInjuryDetails?.[p.id]?.injuryType?.slice(2);
      if (
        !severity ||
        (severity === "stat_loss" &&
          (!stat || !["ma", "st", "ag", "pa", "av"].includes(stat)))
      )
        throw new ProjectionError("Blessure permanente incomplète.");
      events.push({
        team,
        actorPlayerId,
        kind: "other_elim",
        causeDetail: "engine",
        injurySeverity: severity,
        ...(severity === "stat_loss" && stat ? { meta: { stat } } : {}),
      });
    }
  }
  if (totals.A !== state.score.teamA || totals.B !== state.score.teamB)
    throw new ProjectionError(
      "Les marqueurs ne correspondent pas au score final.",
    );
  return { events, motmPlayerIds, forfeitSide: null };
}
