/**
 * Header : l'entrée « Parties Offline » (bureau ET mobile) n'existe que si
 * le flag `offline_match` est actif. Sans lui, aucun lien du menu ne mène à
 * un écran « fonctionnalité désactivée ».
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";

vi.mock("../lib/featureFlags", () => ({
  fetchMyFlags: vi.fn().mockResolvedValue([]),
}));
vi.mock("../lib/auth-cookie", () => ({
  syncAuthCookie: vi.fn().mockResolvedValue(true),
  clearAuthCookie: vi.fn().mockResolvedValue(true),
}));
vi.mock("../lib/auth-refresh", () => ({
  refreshAccessToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("../lib/api-client", () => ({
  apiRequest: vi.fn().mockResolvedValue({}),
}));

import { fetchMyFlags } from "../lib/featureFlags";
import { LanguageProvider } from "../contexts/LanguageContext";
import { FeatureFlagProvider } from "../contexts/FeatureFlagContext";
import { NotificationsProvider } from "../contexts/NotificationsContext";
import Header from "./Header";

const mockedFetchMyFlags = fetchMyFlags as unknown as ReturnType<typeof vi.fn>;
const fetchMock = vi.fn();

function renderHeader() {
  return render(
    <LanguageProvider>
      <FeatureFlagProvider>
        <NotificationsProvider>
          <Header />
        </NotificationsProvider>
      </FeatureFlagProvider>
    </LanguageProvider>,
  );
}

/** Liens (bureau + mobile) pointant vers le hub des parties offline. */
function offlineLinks(): Element[] {
  return Array.from(document.querySelectorAll('a[href="/local-matches"]'));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ user: { email: "coach@nuffle.fr", roles: ["user"] } }),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Header — entrée « Parties Offline »", () => {
  it("absente tant que le flag `offline_match` est coupé", async () => {
    mockedFetchMyFlags.mockResolvedValue([]);
    renderHeader();
    await waitFor(() => expect(mockedFetchMyFlags).toHaveBeenCalled());
    // Le menu mobile porte les mêmes liens : on l'ouvre pour tout couvrir.
    fireEvent.click(screen.getByLabelText("Menu"));
    await waitFor(() => expect(screen.getByTestId("mobile-nav-my-teams")).toBeTruthy());
    expect(offlineLinks()).toHaveLength(0);
  });

  it("présente dès que le flag est actif", async () => {
    mockedFetchMyFlags.mockResolvedValue(["offline_match"]);
    renderHeader();
    await waitFor(() => expect(offlineLinks().length).toBeGreaterThan(0));
  });

  it("le flag `online_play` seul ne la ramène pas", async () => {
    mockedFetchMyFlags.mockResolvedValue(["online_play"]);
    renderHeader();
    await waitFor(() => expect(screen.getByTestId("nav-play-online")).toBeTruthy());
    expect(offlineLinks()).toHaveLength(0);
  });
});

it("keeps the tools accessible through landscape rotation until desktop navigation takes over", async () => {
  vi.stubGlobal("innerWidth",390);
  renderHeader();
  fireEvent.click(screen.getByLabelText("Menu"));
  const link=screen.getByText("Kit hors ligne");
  expect(link.getAttribute("href")).toBe("/offline-kit");
  vi.stubGlobal("innerWidth",844);
  fireEvent(window,new Event("resize"));
  expect(document.body.contains(link)).toBe(true);
  vi.stubGlobal("innerWidth",1024);
  fireEvent(window,new Event("resize"));
  expect(document.body.contains(link)).toBe(false);
  expect(document.body.style.overflow).toBe("");
});

it("captures installation before the menu opens and consumes the offer once", async () => {
  vi.stubGlobal("innerWidth",390);
  renderHeader();
  const prompt=vi.fn().mockResolvedValue(undefined);
  const event=Object.assign(new Event("beforeinstallprompt",{cancelable:true}),{prompt,userChoice:Promise.resolve({outcome:"dismissed"})});
  fireEvent(window,event);
  expect(event.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByLabelText("Menu"));
  const button=screen.getByText("Installer NuffleArena") as HTMLButtonElement;
  fireEvent.click(button);
  await waitFor(()=>expect(button.disabled).toBe(false));
  fireEvent.click(button);
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Sur iPhone/)).toBeTruthy();
  fireEvent(window,new Event("appinstalled"));
  expect(document.body.contains(button)).toBe(false);
});
