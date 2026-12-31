import { setup, type ExtendedGameState } from "@bb/game-engine";
import { routeMotion } from "../utils/route-motion";
import { it, expect, vi } from "vitest";
import { render, fireEvent, within } from "@testing-library/react";
import { Scene, RollTheatre } from "./RollTheatre";

it("choisit le deuxième dé du jet même si les faces sont identiques", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  try {
    const pick = vi.fn(), next = vi.fn();
    const state = setup() as ExtendedGameState;
    state.pendingBlock = {
      attackerId: state.players[0].id, targetId: state.players[2].id, chooser: "attacker",
      options: ["PUSH_BACK", "PUSH_BACK"], totalStrength: 4, targetStrength: 3,
      offensiveAssists: 0, defensiveAssists: 0,
    };
    const view = render(<Scene choiceState={state} step={{
      id: "die-a", rollIds: ["die-a", "die-b"], actor: "Ogre", title: "Blocage",
      skin: "nuffle", block: true, result: "", dice: [{value: 3, sides: 6}, {value: 3, sides: 6}],
    }} index={0} total={1} next={next} chooseDie={(step, i) => () => pick(step.rollIds?.[i])} />);
    const button = await within(view.container).findByRole("button", { name: /Choisir le dé 2/ });
    const description = button.getAttribute("aria-describedby");
    expect(document.getElementById(description ?? "")?.textContent).toMatch(/Dé 2.*Repousse/);
    expect(pick).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(pick).toHaveBeenCalledWith("die-b");
    expect(next).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

vi.mock("../../../lib/api-client", () => ({
  apiRequest: async (url: string) => ({
    recap: url === "/match/away/sequence?after=7"
      ? { revision: 10, frames: [{ label: "Blocage", players: [], notes: [] }] }
      : undefined,
    steps: ["first", "last"].map((id) => ({
      id, title: id, actor: "Coach", skin: "nuffle", result: "OK",
      commandRevision: id === "first" ? 11 : 12,
      movementRevision: id === "first" ? 11 : 12,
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

it("attend le serveur puis présente chaque jet sur la bonne case avant de repartir", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const done = vi.fn();
  const path = [1, 2].map(x => ({
    x, y: 0, rolls: [{ kind: "Esquive" as const, target: 3 }],
  }));
  const motion = routeMotion("A", { x: 0, y: 0 }, path, done, 10);
  const complete = vi.fn();
  const view = render(<RollTheatre matchId="walk" onComplete={complete} side="A" motion={motion}
    state={{ commandRevision: 12 } as unknown as import("@bb/game-engine").ExtendedGameState} />);
  const ui = within(view.container);
  try {
    await vi.waitFor(() => expect(motion.getSnapshot().x).toBe(1));
    expect(ui.queryByText("first")).toBeNull();
    motion.finish(path[1], 2);
    for (const [title, label, x] of [["first", /Étape suivante/, 1], ["last", /Retour au terrain/, 2]] as const) {
      expect(await ui.findByText(title)).toBeTruthy();
      const button = ui.getByText(label) as HTMLButtonElement;
      await vi.waitFor(() => expect(button.disabled).toBe(false));
      expect(motion.getSnapshot().x).toBe(x);
      expect(done).not.toHaveBeenCalled();
      expect(complete).not.toHaveBeenCalled();
      fireEvent.click(button);
      expect(ui.queryByText("last")).toBeNull();
    }
    await vi.waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith(12);
  } finally {
    motion.cancel();
    view.unmount();
    localStorage.removeItem("arena-rolls:walk:A");
    vi.unstubAllGlobals();
  }
});

it("offers the missed actions once when returning to an async turn", async () => {
  const key = "arena-rolls:away:A";
  localStorage.setItem(key, "last");
  localStorage.setItem(key + ":visible", "7");
  const props = { matchId: "away", side: "A" as const, asyncReturn: true,
    state: { commandRevision: 10 } as unknown as import("@bb/game-engine").ExtendedGameState };
  const view = render(<RollTheatre {...props} />);
  try {
    expect(await within(view.container).findByText("Revoir les actions adverses")).toBeTruthy();
    expect(localStorage.getItem(key)).toBe("last");
    expect(localStorage.getItem(key + ":visible")).toBe("10");
    view.unmount();
    const next = render(<RollTheatre {...props} />);
    await within(next.container).findByText(/Revoir les jets/);
    expect(within(next.container).queryByText("Revoir les actions adverses")).toBeNull();
    next.unmount();
  } finally {
    localStorage.removeItem(key);
    localStorage.removeItem(key + ":visible");
  }
});

it("saute uniquement les révisions acquittées quand le curseur a disparu", async () => {
  const key = "arena-rolls:compact:A";
  localStorage.setItem(key, "ancien-id");
  localStorage.setItem(key + ":ack", "11");
  localStorage.setItem(key + ":visible", "12");
  try {
    const view = render(<RollTheatre matchId="compact" side="A" state={{commandRevision:12} as unknown as ExtendedGameState}/>);
    const ui = within(view.container);
    expect(await ui.findByRole("dialog",{name:"last"})).toBeTruthy();
    expect(ui.queryByRole("dialog",{name:"first"})).toBeNull();
    view.unmount();
  } finally {
    for(const suffix of ["",":ack",":visible"]) localStorage.removeItem(key+suffix);
  }
});
