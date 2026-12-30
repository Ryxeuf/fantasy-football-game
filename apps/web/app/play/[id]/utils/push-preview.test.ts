import { it, expect } from "vitest";
import { setup } from "@bb/game-engine";
import { projectPush } from "./push-preview";

function fixture(x = 8) {
  const state = setup();
  const [a, b, c] = state.players;
  state.players = [a, b, c].map((p, i) => ({
    ...p,
    skills: [],
    pos: { x: x + i, y: 6 },
  }));
  state.pushPreviewIds = [a.id, b.id, c.id];
  return state;
}
it("keeps the previous displacement during a chain without moving the pieces", () => {
  const state = fixture();
  const before = JSON.stringify(state);
  const preview = projectPush(state, "chain-push-direction", {
    id: "chain-push:1,1",
    position: { x: 11, y: 7 },
  });
  expect(preview?.arrows).toEqual([
    { kind: "push", from: { x: 9, y: 6 }, to: { x: 10, y: 6 } },
    { kind: "push", from: { x: 10, y: 6 }, to: { x: 11, y: 7 } },
    { kind: "follow", from: { x: 8, y: 6 }, to: { x: 9, y: 6 } },
  ]);
  expect(JSON.stringify(state)).toBe(before);
});
it("distinguishes a forced crowd push from a choice or Stand Firm", () => {
  const state = fixture(setup().width - 3);
  const [a, b, c] = state.players;
  state.pendingPushChoice = {
    attackerId: a.id,
    targetId: b.id,
    blockResult: "PUSH_BACK",
    availableDirections: [{ x: 1, y: 0 }],
    offensiveAssists: 0,
    defensiveAssists: 0,
    totalStrength: 3,
    targetStrength: 3,
  };
  const project = () =>
    projectPush(state, "push-direction", { id: "push:1,0", position: c.pos })!;
  expect(project().arrows[1].kind).toBe("out");
  c.skills = ["stand-firm"];
  expect(project().notes.join(" ")).toContain("Stabilité");
  expect(project().arrows.some((a) => a.kind === "out")).toBe(false);
  c.skills = [];
  state.width += 2;
  expect(project().arrows.filter((a) => a.kind === "choice")).toHaveLength(3);
});
it("previews staying and following independently, ignores unrelated decisions", () => {
  const state = fixture();
  const [a, t] = state.players;
  state.pendingFollowUpChoice = {
    attackerId: a.id,
    targetId: t.id,
    targetOldPosition: { x: 9, y: 6 },
    targetNewPosition: { x: 10, y: 6 },
  };
  expect(projectPush(state, "follow-up", { id: "stay" })?.arrows[0].to).toEqual(
    a.pos,
  );
  expect(
    projectPush(state, "follow-up", { id: "follow" })?.arrows[0].to,
  ).toEqual({ x: 9, y: 6 });
  expect(
    projectPush(state, "on-the-ball-square", { id: "other", position: t.pos }),
  ).toBeUndefined();
});
