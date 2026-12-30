import { prisma } from "../prisma";
import { computeCupStandings, type CupWithParticipantsAndScoring, type CupParticipantTeam, type LocalMatchWithRelations } from "../cupScoring";
import { isCompetitionBadgeMetric, type BadgeRule } from "../schemas/badge-rule.schemas";
import { competitionMetricKey } from "./badge-rule-evaluation";

type Condition = BadgeRule["conditions"][number];
type OwnerTeam = { id: string; ownerId: string };
type Pairing = { status: string; homeTeam: OwnerTeam; awayTeam: OwnerTeam | null; localMatch: { status: string; teamAId: string; teamBId: string | null; scoreTeamA: number | null; scoreTeamB: number | null } | null };

/** No title until the actual final is validated, including a replay after a draw. */
export function finalWinnerOwner(pairing: Pairing | undefined): string | undefined {
  const match = pairing?.localMatch;
  if (!pairing || pairing.status !== "played" || !pairing.awayTeam || !match || match.status !== "completed" ||
      match.scoreTeamA == null || match.scoreTeamB == null || match.scoreTeamA === match.scoreTeamB) return;
  const teams = [pairing.homeTeam, pairing.awayTeam];
  if (!teams.some(t => t.id === match.teamAId) || !teams.some(t => t.id === match.teamBId) || match.teamAId === match.teamBId) return;
  const winnerTeamId = match.scoreTeamA > match.scoreTeamB ? match.teamAId : match.teamBId;
  return teams.find(t => t.id === winnerTeamId)?.ownerId;
}

/** Awards only concern completed public events; no private competition data in public badges. */
export async function competitionBadgeHolders(condition: Condition): Promise<Set<string>> {
  const id = condition.competitionId;
  if (!id) return new Set();
  if (condition.metric === "leagueSeasonParticipant") {
    const rows = await prisma.leagueParticipant.findMany({
      where: { seasonId: id, status: "active", season: { status: "completed", league: { isPublic: true } } },
      select: { team: { select: { ownerId: true } } },
    }) as { team: { ownerId: string } }[];
    return new Set(rows.map(r => r.team.ownerId));
  }
  if (condition.metric === "leagueSeasonChampion") {
    const row = await prisma.leagueSeasonAward.findFirst({
      where: { seasonId: id, season: { status: "completed", league: { isPublic: true } } },
      select: { championUserId: true },
    });
    return new Set<string>(row?.championUserId ? [row.championUserId] : []);
  }
  const closed = { id, isPublic: true, status: { in: ["terminee", "archivee"] } };
  if (condition.metric === "cupParticipant") {
    const rows = await prisma.cupParticipant.findMany({
      where: { cupId: id, cup: closed }, select: { team: { select: { ownerId: true } } },
    }) as { team: { ownerId: string } }[];
    return new Set(rows.map(r => r.team.ownerId));
  }
  if (condition.metric !== "cupChampion") return new Set();
  const cup = await prisma.cup.findFirst({
    where: closed,
    include: {
      participants: { include: { team: { select: { id: true, name: true, roster: true, ownerId: true } } } },
      localMatches: { where: { status: "completed" }, include: { teamA: true, teamB: true, actions: true } },
      rounds: { include: { pairings: { include: {
        homeTeam: { select: { id: true, ownerId: true } },
        awayTeam: { select: { id: true, ownerId: true } },
        localMatch: { select: { status: true, teamAId: true, teamBId: true, scoreTeamA: true, scoreTeamB: true } },
      } } } },
    },
  }) as (Omit<CupWithParticipantsAndScoring, "participants"> & {
    playoffSize: number; playoffsPublished: boolean | null;
    participants: { team: CupParticipantTeam & OwnerTeam }[];
    localMatches: (LocalMatchWithRelations & { teamA: OwnerTeam; teamB: OwnerTeam | null })[];
    rounds: { kind: string; bracketSlot: string | null; pairings: Pairing[] }[];
  }) | null;
  if (!cup) return new Set();
  const final = cup.rounds.find(r => r.bracketSlot === "final");
  if (cup.playoffSize > 0 || final || cup.rounds.some(r => r.kind === "playoff")) {
    const owner = cup.playoffsPublished === false ? undefined : finalWinnerOwner(final?.pairings[0]);
    return new Set(owner ? [owner] : []);
  }
  const { cupByesByTeamId } = await import("./cup-rounds");
  const first = computeCupStandings(cup, cup.localMatches, { byesByTeamId: cupByesByTeamId(cup.rounds) }).teamStats[0];
  const teams = [...cup.participants.map(p => p.team), ...cup.localMatches.flatMap(m => m.teamB ? [m.teamA, m.teamB] : [m.teamA])];
  const owner = first && first.matchesPlayed > 0 ? teams.find(t => t.id === first.teamId)?.ownerId : undefined;
  return new Set(owner ? [owner] : []);
}

/** Cache within one scan only; no repeated standings calculation per coach. */
export function createCompetitionBadgeCache() {
  const cache = new Map<string, Promise<Set<string>>>();
  return async (userId: string, rules: BadgeRule[]): Promise<Record<string, number>> => {
    const values: Record<string, number> = {};
    for (const rule of rules) for (const condition of rule.conditions) {
      if (!isCompetitionBadgeMetric(condition.metric) || !condition.competitionId) continue;
      const key = competitionMetricKey(condition.metric, condition.competitionId);
      if (!cache.has(key)) cache.set(key, competitionBadgeHolders(condition));
      values[key] = (await cache.get(key)!).has(userId) ? 1 : 0;
    }
    return values;
  };
}
