import { expect, it } from "vitest";
import { fireEvent, render, within } from "@testing-library/react";
import { PracticeStep, TrainingLink } from "./PracticeStep";

it("allows retrying a block and explains the stronger side", () => {
  const view = render(<PracticeStep id="block" fr />);
  const ui = within(view.container);
  fireEvent.click(ui.getByText("Attaquant"));
  expect(ui.getByRole("status").textContent).toContain("encore");
  fireEvent.click(ui.getByText("Défenseur"));
  expect(ui.getByRole("status").textContent).toContain("avantage");
  view.unmount();
});

it("requires selection, then movement, then ending the turn", () => {
  const view = render(<PracticeStep id="move" fr />);
  const ui = within(view.container);
  const next = ui.getByLabelText("Case 3") as HTMLButtonElement;
  expect(next.disabled).toBe(true);
  fireEvent.click(ui.getByLabelText("#7"));
  fireEvent.click(next);
  fireEvent.click(ui.getByText("Fin du tour"));
  fireEvent.click(ui.getByText("Rejouer"));
  expect(ui.getByLabelText("Case 3").hasAttribute("disabled")).toBe(true);
  view.unmount();
});

it("keeps the first match link closed without the flag provider", () => {
  const view = render(<TrainingLink fr />);
  expect(view.container.querySelector("a")).toBeNull();
  view.unmount();
});

it("supports the English pickup drill without starting a game", () => {
  const view = render(<PracticeStep id="pickup" fr={false} />);
  const ui = within(view.container);
  fireEvent.click(ui.getByText("Turnover"));
  expect(ui.getByRole("status").textContent).toContain("ball bounces");
  view.unmount();
});
