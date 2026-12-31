import { setup } from "@bb/game-engine";
import { expect, it } from "vitest";
import { pieceStatus, tokenColor } from "./piece-status";

it("keeps injury cues without a texture and suppresses spent movement", () => {
  const state = setup(),
    p = state.players[0];
  expect(pieceStatus(state, p).available).toBe(true);
  expect(pieceStatus(state, { ...p, stunned: true }).mark).toBe("↓");
  expect(
    pieceStatus(state, { ...p, state: "stunned", stunned: false }),
  ).toMatchObject({ available: false, mark: "Zz" });
  state.playerActions[p.id] = "BLOCK";
  expect(pieceStatus(state, p)).toMatchObject({ available: false, mark: "✓" });
  expect(pieceStatus(state, { ...p, team: "B" }).mark).toBe("");
});
it("retains a custom jersey on the fallback token", () => {
  const state = setup();
  state.teamColorOverrides = {
    teamA: { primary: 0x001122, secondary: 0xffffff },
  };
  expect(tokenColor(state, state.players[0])).toBe("#001122");
});
