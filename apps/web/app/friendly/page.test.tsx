import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import FriendlyPage from "./page";
const { router, api } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  api: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../contexts/FeatureFlagContext", () => ({
  useOptionalFeatureFlagContext: () => ({
    flags: new Set(["friendly_sheets"]),
    loading: false,
  }),
}));
vi.mock("../lib/api-client", () => ({ apiRequest: api }));
const token = "a".repeat(64);
beforeEach(() => {
  localStorage.setItem("auth_token", "test");
  api.mockImplementation(async (path: string, opts?: RequestInit) => {
    if (path === "/team/mine") return { teams: [{ id: "t", name: "Team" }] };
    if (opts?.method === "POST") return { id: "fr_x", token };
    return {
      fixtures: [
        {
          id: "fr_x",
          createdAt: new Date().toISOString(),
          homeTeam: { name: "Team" },
          awayTeam: null,
        },
      ],
    };
  });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  history.replaceState(null, "", "/");
});
it("creates a local QR and a link with the token in the fragment", async () => {
  render(<FriendlyPage />);
  await screen.findByRole("option");
  fireEvent.click(screen.getByText("Créer un lien et un QR code"));
  const link = await screen.findByLabelText("Lien d’invitation");
  expect((link as HTMLInputElement).value).toBe(
    location.origin + "/friendly#" + token,
  );
  expect(screen.getByTitle("Invitation au match amical")).toBeTruthy();
});
it("retains the invitation through login and waits for explicit acceptance", async () => {
  localStorage.clear();
  history.replaceState(null, "", "/friendly#" + token);
  const first = render(<FriendlyPage />);
  expect(router.replace).toHaveBeenCalledWith("/login?redirect=/friendly");
  expect(location.hash).toBe("");
  expect(api).not.toHaveBeenCalled();
  first.unmount();
  localStorage.setItem("auth_token", "signed-in");
  render(<FriendlyPage />);
  await screen.findByRole("option");
  fireEvent.click(screen.getByText("Accepter l’invitation"));
  await waitFor(() =>
    expect(router.push).toHaveBeenCalledWith("/friendly/pairings/fr_x/sheet"),
  );
  expect(api).toHaveBeenCalledWith("/friendly", {
    method: "POST",
    body: JSON.stringify({ teamId: "t", token }),
  });
  expect(sessionStorage.getItem("friendly-invite")).toBeNull();
});
