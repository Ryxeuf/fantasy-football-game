import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { GET } from "../offline-kit/route";
import { setAuthTokens, clearAuthTokens } from "./auth-storage";
import { saveLocal, privateKey } from "./offline-storage";
import { pendingEvents } from "./offline-events";

const script = (name: string) =>
  readFileSync(resolve(process.cwd(), "public", name), "utf8");

describe("MOBILE-02 — kit public", () => {
  it("restaure la feuille et relit les événements du kit après fermeture", async () => {
    const html = await GET().text();
    expect(html).toContain("Coup d'envoi");
    document.body.innerHTML = html;
    setAuthTokens({ token: "x." + btoa(JSON.stringify({ sub: "a" })) + ".y" });
    const side = {
      name: "Lions",
      players: [{ id: "p", name: "Marc", number: 3 }],
    };
    saveLocal(privateKey("team", "roster"), side);
    saveLocal(privateKey("sheet", "abc"), {
      home: side,
      away: side,
      id: "abc",
      sheetId: "s",
      revision: 4,
      url: "/friendly/pairings/abc/sheet",
      date: Date.now(),
      form: { kinds: [{ value: "touchdown", label: "Touchdown" }] },
    });
    const cleanup: (() => void)[] = [];
    const scope = {
      addEventListener: (name: string, handler: EventListener) => {
        window.addEventListener(name, handler);
        cleanup.push(() => window.removeEventListener(name, handler));
      },
    };
    const start = new Function(
      "window",
      "confirm",
      "crypto",
      script("offline-kit.js"),
    );
    try {
      start(scope, () => true, { randomUUID: () => "request-1" });
      expect(document.querySelectorAll("#private details")).toHaveLength(2);
      document.querySelector<HTMLButtonElement>("#private button")!.click();
      expect(pendingEvents("abc")[0].item.body).toMatchObject({
        kind: "touchdown",
        offlineBase: { revision: 4, userId: "a", sheetId: "s" },
      });
      document.body.innerHTML = html;
      start(scope, () => true, { randomUUID: () => "request-2" });
      expect(document.querySelector("#private")?.textContent).toContain(
        "En attente",
      );
      localStorage.setItem("language", "en");
      window.dispatchEvent(new Event("storage"));
      expect(document.querySelector("#private")?.textContent).toContain("Pending");
      expect(document.querySelector("#private button")?.textContent).toBe("Add to local log");
      localStorage.removeItem("language");
      clearAuthTokens();
      window.dispatchEvent(new Event("storage"));
      expect(document.querySelector("#private")?.textContent).toBe("");
    } finally {
      cleanup.forEach((fn) => fn());
      document.body.innerHTML = "";
      localStorage.clear();
    }
  });
  it("limite le secours aux navigations et ne sert jamais une API depuis le cache", async () => {
    const handlers = new Map();
    const match = vi.fn().mockResolvedValue("kit");
    const scope = {
      location: { origin: "https://example.test" },
      addEventListener: (k: string, f: unknown) => handlers.set(k, f),
    };
    new Function("self", "caches", "fetch", script("sw.js"))(
      scope,
      { open: async () => ({ match }) },
      async () => {
        throw new TypeError("offline");
      },
    );
    const request = {
      url: scope.location.origin + "/friendly/pairings/abc/sheet",
      mode: "navigate",
      method: "GET",
    };
    const respondWith = vi.fn();
    const handle = handlers.get("fetch");
    handle({ request: { ...request, method: "POST" }, respondWith });
    handle({ request: { ...request, mode: "cors" }, respondWith });
    handle({
      request: { ...request, url: scope.location.origin + "/api/me" },
      respondWith,
    });
    expect(respondWith).not.toHaveBeenCalled();
    handle({ request, respondWith });
    await expect(respondWith.mock.calls[0][0]).resolves.toBe("kit");
    expect(match).toHaveBeenCalledWith("/offline-kit");
  });
});
