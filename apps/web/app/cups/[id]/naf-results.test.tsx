import { it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { reviewRounds, nafXml, nafGames } from "./naf-results";
import NafExport from "./NafExport";
import type { CupRoundView } from "./CupRoundsView";
import { downloadCoachFile } from "../../lib/coach-files";
vi.mock("../../contexts/LanguageContext", () => ({
  useDisplayLanguage: () => "fr",
}));
vi.mock("../../lib/coach-files", () => ({ downloadCoachFile: vi.fn() }));

const team = (id: string) => ({ id, name: id, roster: "Orc", coachName: id });
const game = {
  tableNumber: 1,
  status: "played",
  homeTeam: team("A"),
  awayTeam: team("B"),
  matchSheet: { status: "validated", forfeit: false },
  localMatch: {
    id: "m1",
    teamAId: "B",
    teamBId: "A",
    status: "completed",
    scoreTeamA: 3,
    scoreTeamB: 1,
  },
};
function round(roundNumber: number, ...pairings: object[]) {
  return { roundNumber, status: "completed", pairings } as CupRoundView;
}
const rounds = [
  round(2, {
    ...game,
    localMatch: { ...game.localMatch, id: "m2", teamAId: "A", teamBId: "B" },
  }),
  round(
    1,
    game,
    { status: "bye", homeTeam: team("C"), awayTeam: null },
    {
      ...game,
      homeTeam: team("D"),
      awayTeam: team("E"),
      matchSheet: { status: "validated", forfeit: true },
    },
    { status: "cancelled", homeTeam: team("F"), awayTeam: team("G") },
  ),
];
const fields: Record<string, string> = {
  "round-1": "2026-03-10T09:00",
  "round-2": "2026-03-10T11:00",
  "name-A": "Éric",
  "name-B": "Ada",
  "race-A": "Orc",
  "race-B": "Human",
  "number-A": "12",
  "number-B": "13",
};
it("reconciles the two rounds, excludes non-games and lists each coach once", () => {
  const { games, excluded, errors } = reviewRounds(rounds);
  expect(errors).toEqual([]);
  expect(excluded.map((v) => v.split(" · ").pop())).toEqual([
    "exemption",
    "forfait",
    "annulation",
  ]);
  const xml = nafXml(games, (k) => fields[k]);
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  expect(doc.querySelectorAll("coach")).toHaveLength(2);
  expect(
    Array.from(doc.querySelectorAll("timeStamp"), (n) => n.textContent),
  ).toEqual(["2026-03-10 09:00", "2026-03-10 11:00"]);
  expect(
    Array.from(doc.querySelectorAll("playerRecord"), (n) => [
      n.querySelector("name")?.textContent,
      n.querySelector("touchDowns")?.textContent,
    ]),
  ).toEqual([
    ["Éric", "1"],
    ["Ada", "3"],
    ["Éric", "3"],
    ["Ada", "1"],
  ]);
});
it.each([
  { "round-1": "2026-02-29T13:00" },
  { "round-2": fields["round-1"] },
  { "round-2": "2026-03-09T12:00" },
  { "name-B": " ÉRIC " },
  { "number-B": "01" },
  { "number-B": "12345678" },
  { "race-B": "\uffff" },
  { "name-A": "\ud800" },
])("blocks invalid fields %o", (changes) => {
  expect(() =>
    nafXml(
      nafGames(rounds),
      (k) => Object.assign({}, fields, changes)[k],
    ),
  ).toThrow();
});
it.each([
  { teamBId: "C" },
  { teamBId: null },
  { scoreTeamB: -1 },
  { scoreTeamA: 1.5 },
  { status: "pending" },
])("rejects inconsistent games %o", (changes) => {
  expect(() =>
    nafGames([
      round(1, { ...game, localMatch: { ...game.localMatch, ...changes } }),
    ]),
  ).toThrow();
});
it("blocks duplicate appearances and reused games", () => {
  expect(() => nafGames([round(1, game, game)])).toThrow();
  expect(() => nafGames([round(1, game), round(2, game)])).toThrow();
});
it("reports multiple errors before allowing a corrected download", () => {
  const { container } = render(<NafExport rounds={rounds} />);
  const set = (key: string, value: string) =>
    fireEvent.change(container.querySelector('[name="' + key + '"]')!, {
      target: { value },
    });
  for (const [k, v] of Object.entries(fields)) set(k, v);
  set("number-B", "12");
  set("round-2", fields["round-1"]);
  const submit = screen.getByText("Télécharger le XML");
  fireEvent.click(submit);
  expect(screen.getByRole("alert").children).toHaveLength(2);
  expect(downloadCoachFile).not.toHaveBeenCalled();
  set("number-B", "13");
  set("round-2", fields["round-2"]);
  fireEvent.click(submit);
  expect(downloadCoachFile).toHaveBeenCalledTimes(1);
});
