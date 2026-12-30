import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import http from "node:http";
import type { AddressInfo } from "node:net";
vi.mock("../prisma", () => ({ prisma: { badge: { findMany: vi.fn(), count: vi.fn() } } }));
import { prisma } from "../prisma";
import router from "./badges";
let server: http.Server;
let base: string;
beforeEach(async () => {
  vi.resetAllMocks();
  const app = express(); app.use("/badges", router);
  server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/badges";
});
afterEach(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
describe("public badge gallery", () => {
  it("returns only discoverable public badges and counts active consenting public holders", async () => {
    prisma.badge.findMany.mockResolvedValue([{ slug: "founder", title: "Founder", rarity: "rare", _count: { awards: 2 } }]);
    prisma.badge.count.mockResolvedValue(1);
    const res = await fetch(base + "?rarity=rare");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ badges: [{ slug: "founder", rarity: "rare", visibleHolders: 2 }], total: 1 });
    const query = prisma.badge.findMany.mock.calls[0][0];
    expect(query.where).toEqual({ isPublic: true, archived: false, discoverable: true, rarity: "rare" });
    expect(query.select._count.select.awards.where).toEqual({
      revokedAt: null, user: { valid: true, privateProfile: false, deletedAt: null },
      OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
      AND: [{ OR: [{ source: { not: "kofi" } }, { user: { publicSupporterBadges: true } }] }],
    });
  });
  it("rejects unbounded pagination and unknown rarity", async () => {
    expect((await fetch(base + "?limit=1000")).status).toBe(400);
    expect((await fetch(base + "?rarity=unknown")).status).toBe(400);
    expect(prisma.badge.findMany).not.toHaveBeenCalled();
  });
});
