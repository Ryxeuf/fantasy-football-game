import type { CupRoundView } from "./CupRoundsView";
import { cupPairingScore } from "../../lib/competition-pdf/adapters/cup";

export function nafGames(rounds: CupRoundView[]) {
  return [...rounds]
    .sort((a, b) => a.roundNumber - b.roundNumber)
    .flatMap((round) =>
      round.pairings.flatMap((p) => {
        if (!p.awayTeam) return [];
        const score = cupPairingScore(p);
        if (
          !score ||
          round.status !== "completed" ||
          (p.matchSheet && p.matchSheet.status !== "validated") ||
          ![p.homeTeam.id, p.awayTeam.id].includes(p.localMatch!.teamAId) ||
          [score.home, score.away].some(
            (n) => !Number.isSafeInteger(n) || n < 0,
          )
        )
          throw Error("Incomplete results");
        return [
          {
            round: round.roundNumber,
            home: p.homeTeam,
            away: p.awayTeam,
            score,
          },
        ];
      }),
    );
}

function escapeXml(s: string) {
  if (!s.trim() || Array.from(s).some((c) => c.charCodeAt(0) < 32))
    throw Error("Invalid text");
  return s
    .trim()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function nafXml(
  games: ReturnType<typeof nafGames>,
  field: (key: string) => string,
) {
  const identities = new Map<string, string>();
  const numbers = new Set<string>();
  const names = new Set<string>();
  let lastTime = "";
  let lastRound: number | undefined;
  const results = games.map((g) => {
    const time = field("round-" + g.round).replace("T", " ");
    if (
      !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(time) ||
      (lastRound !== g.round && time <= lastTime)
    )
      throw Error("Invalid round order");
    lastRound = g.round;
    lastTime = time;
    const records = ([g.home, g.away] as const).map((team, i) => {
      if (!identities.has(team.id)) {
        const name = escapeXml(field("name-" + team.id));
        const number = field("number-" + team.id).trim();
        if (
          !/^[1-9]\d*$/.test(number) ||
          numbers.has(number) ||
          names.has(name.toLowerCase())
        )
          throw Error("Invalid coach");
        numbers.add(number);
        names.add(name.toLowerCase());
        identities.set(
          team.id,
          "<name>" +
            name +
            "</name><number>" +
            number +
            "</number><team>" +
            escapeXml(field("race-" + team.id)) +
            "</team>",
        );
      }
      return (
        "<playerRecord>" +
        identities.get(team.id) +
        "<touchDowns>" +
        (i ? g.score.away : g.score.home) +
        "</touchDowns></playerRecord>"
      );
    });
    return (
      "<game><timeStamp>" + time + "</timeStamp>" + records.join("") + "</game>"
    );
  });
  if (!results.length) throw Error("No games");
  const coaches = Array.from(
    identities.values(),
    (s) => "<coach>" + s + "</coach>",
  );
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<tournament><coaches>' +
    coaches.join("") +
    "</coaches><games>" +
    results.join("") +
    "</games></tournament>"
  );
}
