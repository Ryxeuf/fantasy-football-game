import express, { type Request, type Response } from "express";
import http from "node:http";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../prisma", () => ({ prisma: { team: { findUnique: vi.fn(async () => ({ deletedAt: null })) } } }));
vi.mock("../services/featureFlags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/featureFlags")>()),
  isEnabled: vi.fn(),
}));
vi.mock("./team-jersey-handler", () => ({
  handleUpdateTeamJersey: vi.fn((_req: Request, res: Response) => res.status(200).json({ success: true })),
}));

import { JWT_SECRET } from "../config";
import { isEnabled } from "../services/featureFlags";
import { handleUpdateTeamJersey } from "./team-jersey-handler";
import teamRoutes from "./team";

const token = jwt.sign({ sub: "coach-1", roles: ["user"] }, JWT_SECRET);

async function patchJersey(authToken: string | null, body: unknown) {
  const app = express();
  app.use(express.json());
  app.use("/team", teamRoutes);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  try {
    const response = await fetch(`http://127.0.0.1:${port}/team/team-1/jersey`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  } finally {
    server.close();
  }
}

describe("PATCH /team/:id/jersey — online_play access", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([{ primary: "#112233", secondary: "#445566" }, { primary: null, secondary: null }])(
    "blocks writes and resets when online play is disabled: %j",
    async (body) => {
      vi.mocked(isEnabled).mockResolvedValue(false);
      const response = await patchJersey(token, body);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: "feature_flag_disabled", flag: "online_play" });
      expect(isEnabled).toHaveBeenCalledWith("online_play", "coach-1", { roles: ["user"] });
      expect(handleUpdateTeamJersey).not.toHaveBeenCalled();
    },
  );

  it("lets enabled coaches reach the existing mutation", async () => {
    vi.mocked(isEnabled).mockResolvedValue(true);
    const response = await patchJersey(token, { primary: "#112233", secondary: "#445566" });
    expect(response.status).toBe(200);
    expect(isEnabled).toHaveBeenCalledWith("online_play", "coach-1", { roles: ["user"] });
    expect(handleUpdateTeamJersey).toHaveBeenCalledOnce();
  });

  it("still requires authentication", async () => {
    vi.mocked(isEnabled).mockResolvedValue(true);
    expect((await patchJersey(null, { primary: null, secondary: null })).status).toBe(401);
    expect(isEnabled).not.toHaveBeenCalled();
    expect(handleUpdateTeamJersey).not.toHaveBeenCalled();
  });
});
