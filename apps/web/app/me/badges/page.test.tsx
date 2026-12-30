// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../lib/api-client", () => ({ apiRequest: vi.fn() }));
import { apiRequest } from "../../lib/api-client";
import MyBadgesPage from "./page";

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const badge = (slug: string, canFeature = true) => ({ slug, title: slug, description: "", icon: "🏅", color: "#C89B3C", category: "community", awardedAt: "2026-12-29T12:00:00Z", canFeature, requiresConsent: !canFeature });
describe("my badge favorites", () => {
  it("selects, reorders and saves only available badges", async () => {
    vi.mocked(apiRequest).mockResolvedValueOnce({ badges: [badge("A"), badge("B"), badge("C"), badge("D"), badge("Ko-fi", false)], featuredSlugs: ["A", "B"], maxFeatured: 3, privateProfile: false }).mockResolvedValueOnce({ featuredSlugs: ["B", "A", "C"] });
    render(<MyBadgesPage/>);
    await screen.findByText("Badges mis en avant (2/3)");
    fireEvent.click(screen.getByRole("button", { name: "Monter B" }));
    const pins = screen.getAllByRole("button", { name: "☆ Épingler" });
    fireEvent.click(pins[0]); // C
    expect((screen.getByRole("button", { name: "☆ Épingler" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer mes favoris" }));
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith("/me/badges/featured", { method: "PUT", body: JSON.stringify({ slugs: ["B", "A", "C"] }) }));
    expect(await screen.findByText("Favoris enregistrés.")).toBeTruthy();
    expect(screen.getByText("Gérer mon consentement Ko-fi")).toBeTruthy();
  });
});
