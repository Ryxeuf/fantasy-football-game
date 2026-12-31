import { fireEvent, render, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setup, throwPreview, passPreview } from "@bb/game-engine";
import { ThrowPreview } from "./ThrowPreview";
import { PassPreview } from "./PassPreview";

function fixture() {
  const state = setup();
  const [a, b] = state.players;
  state.players = [
    {
      ...a,
      skills: ["throw-team-mate", "always-hungry"],
      hasBall: false,
      pos: { x: 16, y: 7 },
      pa: 5,
    },
    {
      ...b,
      skills: ["right-stuff"],
      st: 2,
      hasBall: true,
      pos: { x: 17, y: 7 },
      state: "active",
      stunned: false,
    },
  ];
  return state;
}
it("shows dispersion and touchdown chances before submitting a throw", () => {
  const state = fixture();
  const [a, b] = state.players;
  const info = throwPreview(state, {
    playerId: a.id,
    thrownPlayerId: b.id,
    targetPos: { x: 24, y: 7 },
  })!;
  expect(info.touchdown).toBeGreaterThan(0);
  const confirm = vi.fn(),
    cancel = vi.fn();
  const view = render(
    <ThrowPreview info={info} confirm={confirm} cancel={cancel} />,
  );
  const dialog = within(view.getByRole("dialog"));
  expect(dialog.getByRole("img").querySelectorAll("text")).toHaveLength(
    info.landings.length,
  );
  expect(dialog.getByText(/Toujours affamé/)).toBeTruthy();
  expect(dialog.getByText(/Touchdown direct/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Annuler" }));
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
});
it("confirms handoffs without pass or interception thresholds", () => {
  const state = fixture();
  const [a, b] = state.players;
  const info = passPreview(state, b.id, a.id, true)!;
  const confirm = vi.fn();
  const view = render(
    <PassPreview
      state={state}
      info={info}
      confirm={confirm}
      cancel={vi.fn()}
    />,
  );
  const dialog = within(view.getByRole("dialog", { name: /transmission/ }));
  expect(dialog.getByText(/aucun jet de passe/)).toBeTruthy();
  expect(dialog.queryByText(/Lancer /)).toBeNull();
  fireEvent.click(
    dialog.getByRole("button", { name: "Confirmer la transmission" }),
  );
  expect(confirm).toHaveBeenCalledOnce();
});
