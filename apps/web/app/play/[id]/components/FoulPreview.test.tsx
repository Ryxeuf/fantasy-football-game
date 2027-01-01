import { fireEvent, render, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { setup, foulPreview } from "@bb/game-engine";
import { FoulPreview } from "./FoulPreview";

it("shows the assists and waits for explicit foul confirmation", () => {
  const state = setup();
  const [a, b, c] = state.players;
  state.currentPlayer = "A";
  state.players = [
    { ...a, team: "A", pos: { x: 4, y: 4 }, skills: [] },
    { ...b, team: "B", pos: { x: 5, y: 4 }, stunned: true, skills: [] },
    { ...c, team: "A", pos: { x: 6, y: 4 }, name: "Soutien rouge", skills: [] },
  ];
  const info = foulPreview(state, a.id, b.id)!;
  const cancel = vi.fn();
  const confirm = vi.fn();
  const view = render(<FoulPreview {...{ info, cancel, confirm }} />);
  const dialog = within(view.getByRole("dialog"));
  expect(dialog.getByText(/Soutien rouge/)).toBeTruthy();
  expect(dialog.getByText("Expulsion")).toBeTruthy();
  fireEvent.click(dialog.getByText("Annuler"));
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByText("Agresser"));
  expect(confirm).toHaveBeenCalledOnce();
});
