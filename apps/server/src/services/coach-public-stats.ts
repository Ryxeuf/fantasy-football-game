import { computeCoachMatchStats } from "./achievements";
export async function getPublicCoachStats(userId: string) {
  const s = await computeCoachMatchStats(userId, true);
  return { matchesPlayed:s.matchesPlayed, wins:s.wins, draws:s.draws, losses:s.losses, touchdowns:s.touchdowns, casualties:s.casualties,
    rostersPlayed:s.rostersPlayed.size, onlineMatches:s.onlineMatches, leagueMatches:s.leagueMatches, cupMatches:s.cupMatches,
    winRate:s.matchesPlayed ? Math.round(s.wins * 1000 / s.matchesPlayed) / 10 : null };
}
