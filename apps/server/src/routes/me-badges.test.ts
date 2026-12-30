import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import http from "node:http";
import type { AddressInfo } from "node:net";

vi.mock("../middleware/authUser", () => ({
  authUser: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.sendStatus(401);
    req.user = { id: "me" }; next();
  },
}));
vi.mock("../services/coach-badges", () => ({ getOwnCoachBadges: vi.fn(), updateFeaturedCoachBadges: vi.fn() }));
import { getOwnCoachBadges, updateFeaturedCoachBadges } from "../services/coach-badges";
import router from "./me-badges";

let server: http.Server;
let base: string;
beforeEach(async () => {
  vi.resetAllMocks();
  const app = express(); app.use(express.json()); app.use("/me/badges", router);
  server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/me/badges";
});
afterEach(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
function send(path: string, method = "GET", data?: unknown, auth = true) {
  return fetch(base + path, { method, headers: { ...(auth ? { Authorization: "Bearer token" } : {}), "Content-Type": "application/json" }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
}
describe("my badges", () => {
  it("requires authentication and scopes reading to the caller", async () => {
    expect((await send("/", "GET", undefined, false)).status).toBe(401);
    vi.mocked(getOwnCoachBadges).mockResolvedValue({ badges: [], featuredSlugs: [], maxFeatured: 3, privateProfile: false });
    expect((await send("/")).status).toBe(200);
    expect(getOwnCoachBadges).toHaveBeenCalledWith("me");
  });
  it("rejects foreign user IDs, duplicates and more than three entries", async () => {
    for (const body of [{ slugs: ["a"], userId: "other" }, { slugs: ["a", "a"] }, { slugs: ["a", "b", "c", "d"] }]) {
      expect((await send("/featured", "PUT", body)).status).toBe(400);
    }
    expect(updateFeaturedCoachBadges).not.toHaveBeenCalled();
  });
  it("persists only the authenticated coach's validated selection", async () => {
    vi.mocked(updateFeaturedCoachBadges).mockResolvedValue("ok");
    expect((await send("/featured", "PUT", { slugs: ["b", "a"] })).status).toBe(200);
    expect(updateFeaturedCoachBadges).toHaveBeenCalledWith("me", ["b", "a"]);
    vi.mocked(updateFeaturedCoachBadges).mockResolvedValue("invalid");
    expect((await send("/featured", "PUT", { slugs: ["foreign"] })).status).toBe(400);
  });
});
