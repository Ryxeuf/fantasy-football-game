import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { FeatureFlagProvider } from "../../../contexts/FeatureFlagContext";
import { fetchMyFlags } from "../../../lib/featureFlags";
import { apiRequest } from "../../../lib/api-client";
import TeamJerseyEditor from "./TeamJerseyEditor";

vi.mock("../../../lib/api-client", () => ({ apiRequest: vi.fn() }));
vi.mock("../../../lib/featureFlags", () => ({ fetchMyFlags: vi.fn() }));

async function renderWithFlags(element: ReactElement, flags = ["online_play"]) {
  vi.mocked(fetchMyFlags).mockResolvedValue(flags);
  await act(async () => { render(<FeatureFlagProvider>{element}</FeatureFlagProvider>); });
}

describe("TeamJerseyEditor", () => {
  beforeEach(() => vi.resetAllMocks());
  it.each(["human", "skaven", "goblin", "orc", "dwarf", "lizardmen", "undead", "wood_elf", "dark_elf", "chaos_chosen", "amazon", "necromantic_horror", "halfling", "tomb_kings", "vampire", "nurgle", "black_orc", "high_elf", "ogre", "chaos_dwarf", "imperial_nobility", "bretonnian", "old_world_alliance", "underworld", "gnome", "khorne", "norse", "chaos_renegade", "slann", "snotling", "elven_union", "night_goblin"])("hides %s jersey customization without online_play", async (rosterSlug) => {
    await renderWithFlags(<TeamJerseyEditor teamId="team-1" rosterSlug={rosterSlug} initialPrimary="#112233" initialSecondary="#445566" />, ["dice_themes"]);
    expect(screen.queryByTestId("team-jersey-editor")).toBeNull();
    expect(apiRequest).not.toHaveBeenCalled();
  });
  it("stays hidden while permissions are loading or when the provider is absent", () => {
    vi.mocked(fetchMyFlags).mockReturnValue(new Promise<string[]>(() => {}));
    const view = render(<FeatureFlagProvider><TeamJerseyEditor teamId="team-1" /></FeatureFlagProvider>);
    expect(screen.queryByTestId("team-jersey-editor")).toBeNull();
    view.unmount();
    render(<TeamJerseyEditor teamId="team-1" />);
    expect(screen.queryByTestId("team-jersey-editor")).toBeNull();
    expect(apiRequest).not.toHaveBeenCalled();
  });
  it("previews a role and saves both chosen colors", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ team: { jerseyPrimary: "#ff0000", jerseySecondary: "#123456" } });
    await renderWithFlags(<TeamJerseyEditor teamId="team-1" initialPrimary="#112233" initialSecondary="#123456" />);
    const save = screen.getByRole("button", { name: "Enregistrer le maillot" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "4" } });
    expect(screen.getByRole("img", { name: /Ogre/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Couleur du maillot"), { target: { value: "#ff0000" } });
    fireEvent.click(save);
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith("/team/team-1/jersey", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ primary: "#ff0000", secondary: "#123456" }) })));
    expect((await screen.findByRole("status")).textContent).toContain("Maillot enregistré");
  });
  it.each([["human", "5", "Aspirant Halfling", 6], ["skaven", "3", "Coureur d\'égouts", 5], ["skaven", "4", "Rat Ogre", 5], ["goblin", "7", "Troll entraîné", 8], ["orc", "4", "Bloqueur Kosto", 6], ["dwarf", "4", "Roule-Mort", 5], ["lizardmen", "2", "Skink Caméléon", 4], ["undead", "4", "Momie", 5], ["wood_elf", "4", "Homme-Arbre de la Loren", 5], ["dark_elf", "4", "Furie Elfe Noire", 5], ["chaos_chosen", "4", "Minotaure", 5], ["amazon", "3", "Guerrière Léopard", 4], ["necromantic_horror", "4", "Loup-Garou", 5], ["halfling", "3", "Homme-Arbre de l'Altern", 4], ["tomb_kings", "1", "Gardien des Tombes", 4], ["vampire", "4", "Vargheist", 5], ["nurgle", "3", "Rejeton Putride", 4], ["black_orc", "2", "Troll entraîné", 3], ["high_elf", "3", "Lion Blanc", 4], ["ogre", "2", "Botte-nabots Ogre", 3], ["chaos_dwarf", "4", "Centaure taureau", 6], ["imperial_nobility", "4", "Ogre", 5], ["bretonnian", "3", "Chevalier du Graal", 4], ["old_world_alliance","10","Ogre",11], ["underworld","7","Rat-ogre",8], ["gnome","4","Homme-Arbre",7], ["khorne","3","Rejeton Sanglant",5], ["norse","5","Yéti",8], ["chaos_renegade","9","Rat Ogre Renégat",10], ["slann","3","Kroxigor",4], ["snotling","5","Troll entrainé",6], ["elven_union","3","Blitzer Elfe",4], ["night_goblin","5","Troll entrainé",6]] as const)(
    "previews all %s roles from its own atlas", async (rosterSlug, role, label, count) => {
      await renderWithFlags(<TeamJerseyEditor teamId="team-1" rosterSlug={rosterSlug} />);
      expect(screen.getAllByRole("option")).toHaveLength(count);
      fireEvent.change(screen.getByRole("combobox"), { target: { value: role } });
      const preview = screen.getByRole("img", { name: `Aperçu du maillot : ${label}` });
      expect(preview.style.backgroundImage).toContain(rosterSlug + "-base.webp");
      expect(preview.style.backgroundSize).toBe(`${count * 100}% 100%`);
    },
  );
  it("does not offer an editor for a roster with no miniature pack", async () => {
    await renderWithFlags(<TeamJerseyEditor teamId="team-1" rosterSlug="unknown_roster" />);
    expect(screen.queryByTestId("team-jersey-editor")).toBeNull();
  });
  it("resets persisted colors", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ team: { jerseyPrimary: null, jerseySecondary: null } });
    await renderWithFlags(<TeamJerseyEditor teamId="team-1" initialPrimary="#112233" initialSecondary="#445566" />);
    fireEvent.click(screen.getByRole("button", { name: "Rétablir les couleurs par défaut" }));
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith("/team/team-1/jersey", expect.objectContaining({ body: JSON.stringify({ primary: null, secondary: null }) })));
    expect((await screen.findByRole("status")).textContent).toContain("Maillot enregistré");
  });
});
