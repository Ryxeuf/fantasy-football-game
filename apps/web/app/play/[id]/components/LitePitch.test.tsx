import { it, expect, vi } from "vitest";
import { render, fireEvent, within } from "@testing-library/react";
import { setup } from "@bb/game-engine";
import { normalizeState } from "../utils/normalize-state";
import { decisionLabel } from "../utils/decision-label";
import { LitePitch, PitchBoundary } from "./LitePitch";

it("conserve le plateau et les actions tactiles après une erreur de rendu", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  function Broken(): never {
    throw new Error("WebGL indisponible");
  }
  const cell = vi.fn(),
    player = vi.fn();
  const state = normalizeState(setup());
  try {
    const { container } = render(
      <PitchBoundary
        fallback={
          <LitePitch
            state={state}
            selected={null}
            targets={[{ x: 12, y: 7 }]}
            cell={cell}
            player={player}
          />
        }
      >
        <Broken />
      </PitchBoundary>,
    );
    const pitch = within(container);
    expect(cell).not.toHaveBeenCalled();
    fireEvent.click(pitch.getByLabelText(/Grim Ironjaw/));
    expect(player).toHaveBeenCalledWith("A1");
    fireEvent.click(pitch.getByLabelText("Case 13, 8"));
    expect(cell).toHaveBeenCalledWith({ x: 12, y: 7 });
  } finally {
    error.mockRestore();
  }
});
it("lit les anciennes fiches sans modifier la sauvegarde et identifie les choix adverses", () => {
  const raw = {
    preMatch: { phase: "setup", currentCoach: "A" },
    players: [
      { id: "b", number: 3, name: "Bert", skills: "block, dodge" },
      { id: "c" },
    ],
  };
  const state = normalizeState(raw);
  expect(state.preMatch.legalSetupPositions.length).toBeGreaterThan(0);
  expect(state.players[0].skills).toEqual(["block", "dodge"]);
  expect(state.players[1].skills).toEqual([]);
  expect(raw.players[0].skills).toBe("block, dodge");
  expect(
    decisionLabel({ kind: "player", playerId: "b", id: "target" }, state),
  ).toBe("#3 · Bert");
  expect(
    decisionLabel(
      { kind: "square", position: { x: 1, y: 2 }, id: "square" },
      state,
    ),
  ).toBe("Case 2, 3");
  expect(decisionLabel({ kind: "die", id: "PUSH_BACK/1" }, state)).toMatch(
    /repouss/i,
  );
  expect(decisionLabel({ kind: "accept", id: "stand-firm" }, state)).toMatch(
    /Stabilité/,
  );
});

it("bascule sur les deux fosses sans recharger après perte du contexte GPU", () => {
  const state = normalizeState(setup());
  state.players[0].state = "stunned";
  state.players[0].stunned = false;
  const view = render(<PitchBoundary fallback={<LitePitch state={state} selected={null} targets={[]} cell={vi.fn()} player={vi.fn()}/>}>
    <canvas data-testid="gpu"/>
  </PitchBoundary>);
  const ui = within(view.container);
  fireEvent(ui.getByTestId("gpu"),new Event("webglcontextlost"));
  expect(ui.getByRole("status").textContent).toMatch(/simplifié/);
  expect(ui.getByText(/^Fosse A/)).toBeTruthy();
  expect(ui.getByText(/^Fosse B/)).toBeTruthy();
  expect(ui.getByLabelText(/Grim Ironjaw · Sonné/).textContent).toContain("Zz");
  fireEvent.click(ui.getByText("Réessayer"));
  expect(ui.getByTestId("gpu")).toBeTruthy();
});
