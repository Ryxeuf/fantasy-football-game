import type { CupRoundView } from "./CupRoundsView";
import { cupPairingScore } from "../../lib/competition-pdf/adapters/cup";

type Team = CupRoundView["pairings"][number]["homeTeam"];
type Game = {
  round: number;
  home: Team;
  away: Team;
  score: { home: number; away: number };
};
export function reviewRounds(rounds: CupRoundView[], en = false) {
  const games: Game[] = [];
  const errors: string[] = [];
  const excluded: string[] = [];
  const seen = new Set<string>();
  const matches = new Set<string>();
  for (const r of [...rounds].sort((a, b) => a.roundNumber - b.roundNumber)) {
    const label = (en ? "Round " : "Ronde ") + r.roundNumber;
    if (
      r.status !== "completed" ||
      !Number.isSafeInteger(r.roundNumber) ||
      r.roundNumber < 1 ||
      !r.pairings.length
    ) {
      errors.push(
        label + (en ? " · incomplete or invalid" : " · incomplète ou invalide"),
      );
      continue;
    }
    for (const p of r.pairings) {
      const { homeTeam: h, awayTeam: a, localMatch: m, matchSheet: sheet } = p;
      const row =
        label +
        " · Table " +
        p.tableNumber +
        " · " +
        h.name +
        (a ? " / " + a.name : "") +
        " · ";
      if (p.status === "cancelled") {
        excluded.push(row + (en ? "cancelled" : "annulation"));
        continue;
      }
      const ids = [h.id, ...(a ? [a.id] : [])].map(
        (id) => r.roundNumber + ":" + id,
      );
      if (ids.some((id) => seen.has(id)) || a?.id === h.id) {
        errors.push(
          row + (en ? "duplicate pairing" : "équipe présente deux fois"),
        );
        continue;
      }
      ids.forEach((id) => seen.add(id));
      if (p.status === "bye" && !a && !m) {
        excluded.push(row + (en ? "bye" : "exemption"));
        continue;
      }
      if (
        !a ||
        p.status !== "played" ||
        sheet === undefined ||
        (sheet !== null &&
          (sheet.status !== "validated" || typeof sheet.forfeit !== "boolean"))
      ) {
        errors.push(
          row +
            (en
              ? "check pairing and sheet"
              : "appariement ou feuille à vérifier"),
        );
        continue;
      }
      if (sheet?.forfeit) {
        excluded.push(row + (en ? "forfeit" : "forfait"));
        continue;
      }
      if (
        !m ||
        !m.teamBId ||
        !(
          (m.teamAId === h.id && m.teamBId === a.id) ||
          (m.teamAId === a.id && m.teamBId === h.id)
        ) ||
        matches.has(m.id)
      ) {
        errors.push(
          row +
            (en
              ? "missing, mismatched or duplicate game"
              : "match manquant, incohérent ou dupliqué"),
        );
        continue;
      }
      matches.add(m.id);
      const score = cupPairingScore(p);
      if (
        !score ||
        [score.home, score.away].some((n) => !Number.isSafeInteger(n) || n < 0)
      ) {
        errors.push(
          row +
            (en
              ? "invalid score or unfinished game"
              : "score invalide ou match inachevé"),
        );
        continue;
      }
      games.push({ round: r.roundNumber, home: h, away: a, score });
    }
  }
  return { games, errors, excluded };
}

export function nafGames(rounds: CupRoundView[]) {
  const { games, errors } = reviewRounds(rounds);
  if (errors.length) throw Error(errors.join("\n"));
  return games;
}

function escapeXml(s: string) {
  if (
    !s.trim() ||
    Array.from(s).some((c) => {
      const n = c.codePointAt(0)!;
      return (
        n < 32 || (n >= 0xd800 && n <= 0xdfff) || n === 0xfffe || n === 0xffff
      );
    })
  )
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
  const errors = reviewFields(games, field);
  if (errors.length) throw Error(errors.join("\n"));
  const identities = new Map<string, string>();
  const results = games.map((g) => {
    const time = field("round-" + g.round).replace("T", " ");
    const records = ([g.home, g.away] as const).map((team, i) => {
      if (!identities.has(team.id)) {
        const name = escapeXml(field("name-" + team.id));
        const number = field("number-" + team.id).trim();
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

export const nafNumberPattern = /^[1-9][0-9]{0,6}$/;

export function reviewFields(
  games: Game[],
  field: (key: string) => string,
  en = false,
) {
  const errors: string[] = [];
  const numbers = new Set<string>(),
    names = new Set<string>();
  let previous = "";
  for (const round of new Set(games.map((g) => g.round))) {
    const time = field("round-" + round);
    const date = new Date(time + "Z");
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) ||
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 16) !== time ||
      time <= previous
    ) {
      errors.push(
        (en ? "Round " : "Ronde ") +
          round +
          (en
            ? " · invalid or unordered start"
            : " · horaire invalide ou non chronologique"),
      );
    } else previous = time;
  }
  for (const team of new Map(
    games.flatMap((g) => [g.home, g.away]).map((t) => [t.id, t]),
  ).values()) {
    const number = field("number-" + team.id).trim();
    const name = field("name-" + team.id)
      .trim()
      .normalize("NFC")
      .toLowerCase();
    if (!nafNumberPattern.test(number) || numbers.has(number))
      errors.push(
        team.name +
          (en
            ? " · invalid or duplicate NAF number"
            : " · numéro NAF invalide ou en double"),
      );
    if (names.has(name))
      errors.push(
        team.name + (en ? " · duplicate name" : " · nom NAF en double"),
      );
    numbers.add(number);
    names.add(name);
    try {
      escapeXml(name);
      escapeXml(field("race-" + team.id));
    } catch {
      errors.push(
        team.name +
          (en ? " · invalid name or race" : " · nom ou race invalide"),
      );
    }
  }
  return errors;
}
