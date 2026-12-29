import { expect, it, vi } from "vitest";
import { act, fireEvent, render, within } from "@testing-library/react";
import { AwayReplay } from "./AwayReplay";

it("replays outcomes locally, pauses, accelerates and closes", () => {
  vi.useFakeTimers();
  const dismiss = vi.fn();
  const frames = ["Avant", "Blocage", "Fin"].map(label => ({ label, notes: [label], players: [] }));
  const view = render(<AwayReplay recap={{ revision: 3, frames }} dismiss={dismiss} />);
  const ui = within(view.container);
  try {
    expect(ui.queryByRole("dialog")).toBeNull();
    fireEvent.click(ui.getByText("Revoir les actions adverses"));
    fireEvent.click(ui.getByText("Pause"));
    act(() => vi.advanceTimersByTime(5000));
    expect(ui.getByText("Avant")).toBeTruthy();
    fireEvent.click(ui.getByText("×4"));
    fireEvent.click(ui.getByText("Lecture"));
    act(() => vi.advanceTimersByTime(420));
    expect(ui.getByText("Blocage")).toBeTruthy();
    fireEvent.change(ui.getByRole("slider"), { target: { value: "2" } });
    expect(ui.getByText("Fin")).toBeTruthy();
    fireEvent.click(ui.getByText("Fermer"));
    expect(dismiss).toHaveBeenCalledOnce();
  } finally { view.unmount(); vi.useRealTimers(); }
});
