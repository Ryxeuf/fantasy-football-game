import { it, expect, vi } from "vitest";
import { render, fireEvent, within } from "@testing-library/react";
import { Scene, RollTheatre } from "./RollTheatre";

it("choisit le deuxième dé du jet même si les faces sont identiques", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  try {
    const pick = vi.fn(), next = vi.fn();
    const view = render(<Scene step={{
      id: "die-a", rollIds: ["die-a", "die-b"], actor: "Ogre", title: "Blocage",
      skin: "nuffle", block: true, result: "", dice: [{value: 3, sides: 6}, {value: 3, sides: 6}],
    }} index={0} total={1} next={next} chooseDie={(step, i) => () => pick(step.rollIds?.[i])} />);
    const button = await within(view.container).findByRole("button", { name: /Choisir le dé 2/ });
    fireEvent.click(button);
    expect(pick).toHaveBeenCalledWith("die-b");
    expect(next).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

vi.mock("../../../lib/api-client", () => ({
  apiRequest: async () => ({
    steps: ["first", "last"].map((id) => ({
      id, title: id, actor: "Coach", skin: "nuffle", result: "OK",
      block: true, dice: [{ value: 3, sides: 6 }],
    })),
  }),
}));

it("replays in both directions without changing the saved cursor or choosing dice", async () => {
  const key = "arena-rolls:history:A";
  localStorage.setItem(key, "last");
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const choose = vi.fn();
  const view = render(<RollTheatre matchId="history" side="A"
    state={{} as import("@bb/game-engine").ExtendedGameState} chooseDie={choose} />);
  const ui = within(view.container);
  try {
    fireEvent.click(await ui.findByText(/Revoir les jets/));
    const forward = await ui.findByText(/Étape suivante/);
    await vi.waitFor(() => expect((forward as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(forward);
    expect(await ui.findByText(/Relecture · 2/)).toBeTruthy();
    fireEvent.click(ui.getByText(/Précédent/));
    expect(await ui.findByText(/Relecture · 1/)).toBeTruthy();
    fireEvent.click(ui.getByText(/Quitter la relecture/));
    expect(await ui.findByText(/Revoir les jets/)).toBeTruthy();
    expect(localStorage.getItem(key)).toBe("last");
    expect(choose).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    localStorage.removeItem(key);
    vi.unstubAllGlobals();
  }
});
