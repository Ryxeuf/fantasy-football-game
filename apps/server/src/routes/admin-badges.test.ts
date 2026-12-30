import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import http from "node:http";
import type { AddressInfo } from "node:net";

vi.mock("../middleware/authUser", () => ({
  authUser: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) return res.sendStatus(401);
    req.user = { id: "admin-1" }; next();
  },
}));
vi.mock("../middleware/adminOnly", () => ({
  adminOnly: (req: any, res: any, next: any) => req.headers.authorization === "Bearer admin" ? next() : res.sendStatus(403),
}));
vi.mock("../prisma", () => ({ prisma: {
  $transaction: vi.fn(),
  user: { findFirst: vi.fn() },
  badge: { findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  userBadge: { findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
} }));
vi.mock("../services/badge-rules", () => ({ parseBadgeRule: vi.fn(), processBadgeRulePage: vi.fn() }));
vi.mock("../services/badge-notifications", () => ({ notifyCoachBadgeAward: vi.fn() }));
import { notifyCoachBadgeAward } from "../services/badge-notifications";
vi.mock("../services/audit-log", () => ({ safeRecordAdminActionFromRequest: vi.fn() }));
vi.mock("../utils/server-log", () => ({ serverLog: { error: vi.fn() } }));
import { prisma } from "../prisma";
import { safeRecordAdminActionFromRequest } from "../services/audit-log";
import router from "./admin-badges";

let server: http.Server;
let base: string;
beforeEach(async () => {
  vi.resetAllMocks();
  prisma.$transaction.mockImplementation((fn: any) => fn(prisma));
  prisma.userBadge.updateMany.mockResolvedValue({ count: 0 });
  const app = express(); app.use(express.json()); app.use("/admin/badges", router);
  server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/admin/badges";
});
afterEach(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
function call(path: string, method = "GET", data?: unknown, auth = "Bearer admin") {
  return fetch(base + path, { method, headers: { Authorization: auth, "Content-Type": "application/json" }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
}

describe("admin badges", () => {
  it("blocks unauthorized users", async () => {
    expect((await call("/", "GET", undefined, "")).status).toBe(401);
    expect((await call("/", "GET", undefined, "Bearer coach")).status).toBe(403);
    expect(prisma.badge.findMany).not.toHaveBeenCalled();
  });
  it("validates and audits creation", async () => {
    expect((await call("/", "POST", { title: "A", slug: "bad slug" })).status).toBe(400);
    prisma.badge.create.mockResolvedValue({ id: "badge-1", title: "Founder" });
    expect((await call("/", "POST", { title: "Founder", slug: "founder" })).status).toBe(201);
    expect(safeRecordAdminActionFromRequest).toHaveBeenCalledWith(prisma, expect.anything(), expect.objectContaining({ action: "badge.create" }));
  });
  it("grants once and rejects duplicates", async () => {
    prisma.user.findFirst.mockResolvedValue({ id: "coach-1" });
    prisma.badge.findUnique.mockResolvedValue({ id: "badge-1", archived: false, title: "Founder", isPublic: true });
    prisma.userBadge.create.mockResolvedValue({ id: "award-1" });
    expect((await call("/coaches/coach-1/badge-1", "POST", { reason: "Merci" })).status).toBe(201);
    expect(prisma.userBadge.create).toHaveBeenCalledWith({ data: {
      userId: "coach-1", badgeId: "badge-1", awardedById: "admin-1", source: "manual", reason: "Merci", expiresAt: null, awardedAt: expect.any(Date), revokedAt: null,
    } });
    expect(notifyCoachBadgeAward).toHaveBeenCalledWith("coach-1", expect.objectContaining({ title: "Founder", isPublic: true }));
    prisma.userBadge.create.mockRejectedValue({ code: "P2002" });
    expect((await call("/coaches/coach-1/badge-1", "POST", {})).status).toBe(409);
    expect(notifyCoachBadgeAward).toHaveBeenCalledTimes(1);
  });
  it("validates and stores a rule only for admins", async () => {
    const rule = { mode: "all", conditions: [{ metric: "wins", operator: "gte", value: 10 }] };
    expect((await call("/badge-1/rule", "PUT", { enabled: true, rule }, "Bearer coach")).status).toBe(403);
    expect((await call("/badge-1/rule", "PUT", { enabled: true, rule: null })).status).toBe(400);
    prisma.badge.findUnique.mockResolvedValue({ id: "badge-1", archived: false });
    prisma.badge.update.mockResolvedValue({ id: "badge-1" });
    expect((await call("/badge-1/rule", "PUT", { enabled: true, rule })).status).toBe(200);
    expect(prisma.badge.update).toHaveBeenCalledWith({ where: { id: "badge-1" }, data: { ruleDefinition: JSON.stringify(rule), ruleEnabled: true } });
  });
  it("blocks archived badges and missing coaches", async () => {
    prisma.user.findFirst.mockResolvedValue(null);
    prisma.badge.findUnique.mockResolvedValue({ id: "badge-1", archived: true });
    expect((await call("/coaches/coach-1/badge-1", "POST", {})).status).toBe(404);
    prisma.user.findFirst.mockResolvedValue({ id: "coach-1" });
    expect((await call("/coaches/coach-1/badge-1", "POST", {})).status).toBe(409);
    expect(prisma.userBadge.create).not.toHaveBeenCalled();
  });
  it("revokes and audits a grant", async () => {
    prisma.userBadge.findUnique.mockResolvedValue({ id: "award-1" });
    prisma.userBadge.updateMany.mockResolvedValue({ count: 1 });
    expect((await call("/coaches/coach-1/badge-1", "DELETE")).status).toBe(200);
    expect(prisma.userBadge.updateMany).toHaveBeenCalledWith({ where: { id: "award-1", revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    expect(safeRecordAdminActionFromRequest).toHaveBeenCalledWith(prisma, expect.anything(), expect.objectContaining({ action: "badge.revoke" }));
  });
});
