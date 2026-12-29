import { expect, it } from "vitest";
import { awayReplay } from "./away-replay";

function row(revision: number, userId = "other", type = "MOVE") {
  return { payload: { type: "gameplay-move", userId, move: { type }, route: ["secret"], resolutionReplay: "secret",
    gameState: { commandRevision: revision, seed: "secret", players: [
      { id: "A", team: "A", number: 7, pos: { x: revision, y: 3 }, skills: ["secret"] },
      { id: "B", team: "B", pos: { x: -1, y: -1 } },
    ], gameLog: Array.from({ length: revision }, (_, i) => ({ message: "pas " + (i + 1) })) } } };
}

it("starts from the last visible square and exposes only public outcomes", () => {
  const turns = [row(1), row(2), row(3), row(4, "other", "BLOCK")];
  const recap = awayReplay(turns, "coach", 2)!;
  expect(recap.revision).toBe(4);
  expect(recap.frames.map(f => f.commandRevision)).toEqual([undefined, 3, 4]);
  expect(recap.frames.map(f => f.players.map(p => p.x))).toEqual([[2], [3], [4]]);
  expect(recap.frames.flatMap(f => f.notes)).toEqual(["pas 3", "pas 4"]);
  expect(recap.frames.at(-1)?.label).toBe("Blocage");
  expect(JSON.stringify(recap)).not.toContain("secret");
  expect(awayReplay(turns, "coach", 4)).toBeUndefined();
  expect(awayReplay(turns, "coach", -1)).toBeUndefined();
});

it("discards actions before the coach's own latest command", () => {
  const turns = [row(1), row(2, "coach")];
  expect(awayReplay(turns, "coach", 0)).toBeUndefined();
  expect(awayReplay([...turns, row(3)], "coach", 0)?.frames.map(f => f.players[0].x)).toEqual([2,3]);
});

it("projects the block participants without revealing decision options", () => {
  const first = row(1);
  const next = row(2);
  Object.assign(first.payload.gameState, { pendingPushChoice: { attackerId: "A", targetId: "B", options: ["private"] } });
  next.payload.move.type = "ANSWER_DECISION";
  const replay = awayReplay([first, next], "coach", 1)!;
  expect(replay.frames[1]).toMatchObject({ contact: { attacker: "A", target: "B" } });
  expect(JSON.stringify(replay)).not.toContain("private");
});
