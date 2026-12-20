import { expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CommissionerRosterEditor from "./CommissionerRosterEditor";
import { apiRequest } from "../lib/api-client";

vi.mock("../lib/api-client", () => ({ apiRequest: vi.fn() }));

it("enregistre les corrections du joueur sélectionné puis recharge la fiche", async () => {
  const onSaved = vi.fn();
  const stats = { ma: 7, st: 3, ag: 3, pa: 4, av: 11, spp: 10 };
  const player = {
    ...stats,
    id: "p",
    name: "Rat",
    number: 2,
    position: "runner",
    skills: "block",
    dead: false,
    value: 70000,
  };
  vi.mocked(apiRequest)
    .mockResolvedValueOnce({
      before: { ...stats, skills: ["block"], valueOverride: null },
      revision: "version",
      catalogue: [
        { slug: "block", nameFr: "Blocage" },
        { slug: "dodge", nameFr: "Esquive" },
      ],
    })
    .mockResolvedValueOnce({ saved: true });
  render(
    <CommissionerRosterEditor
      base="/cup/c/teams/t"
      players={[player]}
      onSaved={onSaved}
    />,
  );
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "p" } });
  fireEvent.click(await screen.findByText("Blocage ×"));
  fireEvent.change(screen.getByLabelText("Ajouter une compétence"), {
    target: { value: "dodge" },
  });
  fireEvent.change(screen.getByLabelText("F"), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("CP"), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText(/Valeur fixe/), {
    target: { value: "95000" },
  });
  fireEvent.click(screen.getByText("Enregistrer"));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  const [url, init] = vi.mocked(apiRequest).mock.calls[1];
  expect(url).toBe("/cup/c/teams/t/players/p/correction");
  expect(init?.method).toBe("PATCH");
  expect(JSON.parse(String(init?.body))).toEqual({
    ...stats,
    st: 4,
    pa: null,
    skills: ["dodge"],
    valueOverride: 95000,
    revision: "version",
  });
});
