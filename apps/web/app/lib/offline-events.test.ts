import { beforeEach, describe, it, expect, vi } from "vitest";
import { clearAuthTokens, setAuthTokens } from "./auth-storage";
import { drain, pendingEvents, enqueue } from "./offline-events";
import { privateKey, saveLocal } from "./offline-storage";
const login = (sub: string) =>
  setAuthTokens({ token: "x." + btoa(JSON.stringify({ sub })) + ".x" });
const add = (mutationId: string) =>
  enqueue(
    "match",
    "sheet",
    3,
    { kind: "touchdown", team: "home", mutationId },
    "TD",
  );
describe("MOBILE-02 / FDM-06", () => {
  beforeEach(() => {
    localStorage.clear();
    login("a");
  });
  it("persiste et rejoue dans l'ordre avec les mêmes identifiants", async () => {
    add("request-1");
    add("request-1");
    add("request-2");
    const send = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValue({});
    await expect(drain("match", send)).rejects.toThrow();
    expect(pendingEvents("match")).toHaveLength(2);
    await drain("match", send);
    expect(
      send.mock.calls.map(([e]) => [e.mutationId, e.offlineBase.revision]),
    ).toEqual([
      ["request-1", 3],
      ["request-1", 3],
      ["request-2", 4],
    ]);
    expect(pendingEvents("match")).toHaveLength(0);
  });
  it("arrête la file au premier conflit sans confirmer de doublon", async () => {
    add("request-1");
    add("request-2");
    const send = vi
      .fn()
      .mockRejectedValue({
        status: 409,
        message: "doublon",
        details: { event: { id: "other" } },
      });
    await drain("match", send);
    await drain("match", send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(pendingEvents("match")[0].item).toMatchObject({
      duplicate: "other",
      conflict: "doublon",
    });
    expect(pendingEvents("match")).toHaveLength(2);
  });
  it("survit au renouvellement puis purge au changement de coach et à la déconnexion", () => {
    localStorage.setItem("na:kit-date", "42");
    add("request-1");
    login("a");
    expect(pendingEvents("match")).toHaveLength(1);
    login("b");
    expect(pendingEvents("match")).toHaveLength(0);
    saveLocal(privateKey("team", "team"), { name: "Lions" });
    add("request-2");
    clearAuthTokens();
    expect(Object.keys(localStorage)).toEqual(["na:kit-date"]);
  });
});
