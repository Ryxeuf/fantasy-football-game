import { fireEvent, render, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setup, passPreview } from "@bb/game-engine";
import { PassPreview } from "./PassPreview";

it("shows the lane and separates preview, cancellation and submission", () => {
  const state = setup();
  const [a, b, c] = state.players;
  state.players = [
    { ...a, hasBall: true, pos: { x: 4, y: 4 }, number: 1, skills: [] },
    { ...b, team: a.team, pos: { x: 8, y: 4 }, number: 2, skills: [] },
    { ...c, pos: { x: 6, y: 4 }, number: 3, name: "Intercepteur", skills: [] },
  ];
  const info = passPreview(state, a.id, b.id)!;
  const cancel = vi.fn(),
    confirm = vi.fn();
  const view = render(
    <PassPreview state={state} info={info} cancel={cancel} confirm={confirm} />,
  );
  const dialog = within(view.getByRole("dialog"));
  expect(dialog.getByText(/#3 Intercepteur/)).toBeTruthy();
  const lane = dialog.getByRole("img").querySelector("line")!;
  expect(["x1", "y1", "x2", "y2"].map((key) => lane.getAttribute(key))).toEqual(
    ["45", "45", "45", "85"],
  );
  expect(dialog.getByText(/Turnover direct/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Annuler" }));
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Confirmer la passe" }));
  expect(confirm).toHaveBeenCalledOnce();
});
