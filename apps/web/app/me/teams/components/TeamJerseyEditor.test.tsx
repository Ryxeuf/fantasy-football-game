import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { apiRequest } from "../../../lib/api-client";
import TeamJerseyEditor from "./TeamJerseyEditor";

vi.mock("../../../lib/api-client", () => ({ apiRequest: vi.fn() }));

describe("TeamJerseyEditor", () => {
  beforeEach(() => vi.resetAllMocks());
  it("previews a role and saves both chosen colors", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ team: { jerseyPrimary: "#ff0000", jerseySecondary: "#123456" } });
    render(<TeamJerseyEditor teamId="team-1" initialPrimary="#112233" initialSecondary="#123456" />);
    const save = screen.getByRole("button", { name: "Enregistrer le maillot" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "4" } });
    expect(screen.getByRole("img", { name: /Ogre/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Couleur du maillot"), { target: { value: "#ff0000" } });
    fireEvent.click(save);
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith("/team/team-1/jersey", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ primary: "#ff0000", secondary: "#123456" }) })));
    expect((await screen.findByRole("status")).textContent).toContain("Maillot enregistré");
  });
  it("resets persisted colors", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ team: { jerseyPrimary: null, jerseySecondary: null } });
    render(<TeamJerseyEditor teamId="team-1" initialPrimary="#112233" initialSecondary="#445566" />);
    fireEvent.click(screen.getByRole("button", { name: "Rétablir les couleurs par défaut" }));
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith("/team/team-1/jersey", expect.objectContaining({ body: JSON.stringify({ primary: null, secondary: null }) })));
    expect((await screen.findByRole("status")).textContent).toContain("Maillot enregistré");
  });
});
