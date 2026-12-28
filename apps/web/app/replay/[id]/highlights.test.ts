import { expect, it } from "vitest";
import type { ReplayFrame } from "@bb/game-engine";
import { highlights } from "./highlights";

function frame(team = "A", turnover = false, score = 0, half = 1) {
  return { gameState: {
    half, turn: 1, currentPlayer: team, isTurnover: turnover,
    score: { teamA: score, teamB: 0 },
  } } as unknown as ReplayFrame;
}

it("keeps the first frame and groups overlapping highlights by frame", () => {
  expect(highlights([
    frame(), frame(), frame("B", true), frame("B", true),
    frame("A", false, 1, 2), frame("A", false, 1, 2),
  ])).toEqual([
    { index: 0, label: "MT1 · Tour 1 · A" },
    { index: 2, label: "MT1 · Tour 1 · B · Turnover" },
    { index: 4, label: "MT2 · Tour 1 · A · Score 1–0" },
  ]);
});

it("accepts an empty match and a pre-game snapshot without a log", () => {
  expect(highlights([])).toEqual([]);
  expect(highlights([frame("A", false, 0, 0)])).toEqual([
    { index: 0, label: "Avant-match" },
  ]);
});

it("keeps a score change within the same turn and a later turnover", () => {
  expect(highlights([frame(), frame("A", false, 1), frame("A", true, 1)]))
    .toEqual([
      { index: 0, label: "MT1 · Tour 1 · A" },
      { index: 1, label: "Score 1–0" },
      { index: 2, label: "Turnover" },
    ]);
});
