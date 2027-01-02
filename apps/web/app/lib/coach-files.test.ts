import { expect, it } from "vitest";
import { readTemplate } from "./coach-files";
import { nafGames, nafXml } from "../cups/[id]/naf-results";
import type { CupRoundView } from "../cups/[id]/CupRoundsView";
const context = { roster: "skaven", ruleset: "season_3", format: "bb11" };
const draft = {
  ...context,
  counts: { line: 11 },
  rerolls: 2,
  cheerleaders: 0,
  assistants: 0,
  dedicatedFans: 1,
  apothecary: false,
};
const read = (change: object) =>
  readTemplate(
    JSON.stringify({ version: 1, ...draft, ...change }),
    context,
    [{ slug: "line", min: 0, max: 16 }],
    {
      maxPlayers: 16,
      maxRerolls: 8,
      maxCheerleaders: 12,
      maxAssistants: 6,
      maxDedicatedFans: 6,
      apothecaryAllowed: false,
    },
  );
it("imports only roster choices", () =>
  expect(read({ cupId: "other", ownerId: "other" })).toEqual(draft));
it.each([
  { version: 2 },
  { format: "sevens" },
  { roster: "orc" },
  { ruleset: "season_2" },
  { counts: { line: 1.5 } },
  { counts: { unknown: 3 } },
  { counts: { line: 17 } },
  { rerolls: -1 },
  { apothecary: true },
])("rejects incompatible data %o", (change) =>
  expect(() => read(change)).toThrow(),
);
const pairing = {
  status: "played",
  homeTeam: { id: "a" },
  awayTeam: { id: "b" },
  matchSheet: { status: "validated", forfeit: false },
  localMatch: {
    teamAId: "b",
    teamBId: "a",
    status: "completed",
    scoreTeamA: 3,
    scoreTeamB: 1,
  },
};
const games = (p: object) =>
  nafGames([
    {
      roundNumber: 1,
      status: "completed",
      pairings: [p, { status: "bye", homeTeam: { id: "c" }, awayTeam: null }],
    },
  ] as CupRoundView[]);
const fields: Record<string, string> = {
  "round-1": "2026-12-30T12:00",
  "name-a": "A & B",
  "name-b": "<C>",
  "number-a": "123",
  "number-b": "345",
  "race-a": "Orc",
  "race-b": "Human",
};
it("orients scores, escapes names and skips byes", () => {
  const doc = new DOMParser().parseFromString(
    nafXml(games(pairing), (k) => fields[k]),
    "application/xml",
  );
  expect(doc.querySelectorAll("game")).toHaveLength(1);
  expect(doc.querySelector("name")?.textContent).toBe("A & B");
  expect(
    Array.from(doc.querySelectorAll("touchDowns"), (el) => el.textContent),
  ).toEqual(["1", "3"]);
});
it("blocks pending results and duplicate numbers", () => {
  expect(() =>
    games({ ...pairing, matchSheet: { status: "both_submitted" } }),
  ).toThrow();
  expect(() =>
    nafXml(games(pairing), (k) => (k === "number-b" ? "123" : fields[k])),
  ).toThrow();
});
