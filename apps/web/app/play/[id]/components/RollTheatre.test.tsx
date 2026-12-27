import { it, expect, vi } from "vitest";
import { render, fireEvent, within } from "@testing-library/react";
import { Scene } from "./RollTheatre";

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
