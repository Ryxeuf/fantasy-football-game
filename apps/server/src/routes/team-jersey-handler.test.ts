import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";
import { updateTeamJerseySchema } from "../schemas/team.schemas";

vi.mock("../prisma", () => ({ prisma: { team: { updateMany: vi.fn() } } }));
import { prisma } from "../prisma";
import { handleUpdateTeamJersey } from "./team-jersey-handler";

function response() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}
function request(primary: string | null, secondary: string | null) {
  return { params: { id: "team-1" }, user: { id: "coach-1" }, body: { primary, secondary } } as unknown as AuthenticatedRequest;
}

describe("team jersey customization", () => {
  beforeEach(() => vi.resetAllMocks());
  it("validates and canonicalizes colors and accepts a full reset only", () => {
    expect(updateTeamJerseySchema.parse({ primary: "#AABBCC", secondary: "#000000" })).toEqual({ primary: "#aabbcc", secondary: "#000000" });
    expect(updateTeamJerseySchema.safeParse({ primary: null, secondary: null }).success).toBe(true);
    expect(updateTeamJerseySchema.safeParse({ primary: null, secondary: "#ffffff" }).success).toBe(false);
    expect(updateTeamJerseySchema.safeParse({ primary: "red", secondary: "#ffffff" }).success).toBe(false);
    expect(updateTeamJerseySchema.safeParse({ primary: "#ffffff", secondary: "#000000", ownerId: "other" }).success).toBe(false);
  });
  it("updates only an active human team owned by the authenticated coach", async () => {
    vi.mocked(prisma.team.updateMany).mockResolvedValue({ count: 1 });
    const res = response();
    await handleUpdateTeamJersey(request("#112233", "#aabbcc"), res as unknown as Response);
    expect(prisma.team.updateMany).toHaveBeenCalledWith({
      where: { id: "team-1", ownerId: "coach-1", deletedAt: null, roster: "human" },
      data: { jerseyPrimary: "#112233", jerseySecondary: "#aabbcc" },
    });
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: { team: { id: "team-1", jerseyPrimary: "#112233", jerseySecondary: "#aabbcc" } } }));
  });
  it("rejects nonexistent, deleted, unsupported and other coaches' teams", async () => {
    vi.mocked(prisma.team.updateMany).mockResolvedValue({ count: 0 });
    const res = response();
    await handleUpdateTeamJersey(request(null, null), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(404);
  });
  it("can clear both colors atomically", async () => {
    vi.mocked(prisma.team.updateMany).mockResolvedValue({ count: 1 });
    await handleUpdateTeamJersey(request(null, null), response() as unknown as Response);
    expect(prisma.team.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { jerseyPrimary: null, jerseySecondary: null } }));
  });
});
