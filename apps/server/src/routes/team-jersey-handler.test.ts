import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";
import { updateTeamJerseySchema } from "../schemas/team.schemas";

vi.mock("../prisma", () => ({ prisma: { team: { findFirst: vi.fn(), updateMany: vi.fn() } } }));
vi.mock("../services/team-audit", () => ({ captureTeamState: vi.fn(), safeRecordTeamAudit: vi.fn() }));
import { prisma } from "../prisma";
import { captureTeamState, safeRecordTeamAudit } from "../services/team-audit";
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
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(prisma.team.findFirst).mockResolvedValue(null);
    vi.mocked(captureTeamState).mockResolvedValue(null);
  });
  it("validates and canonicalizes colors and accepts a full reset only", () => {
    expect(updateTeamJerseySchema.parse({ primary: "#AABBCC", secondary: "#000000" })).toEqual({ primary: "#aabbcc", secondary: "#000000" });
    expect(updateTeamJerseySchema.safeParse({ primary: null, secondary: null }).success).toBe(true);
    expect(updateTeamJerseySchema.safeParse({ primary: null, secondary: "#ffffff" }).success).toBe(false);
    expect(updateTeamJerseySchema.safeParse({ primary: "red", secondary: "#ffffff" }).success).toBe(false);
    expect(updateTeamJerseySchema.safeParse({ primary: "#ffffff", secondary: "#000000", ownerId: "other" }).success).toBe(false);
  });
  it("updates only an active supported team owned by the authenticated coach", async () => {
    vi.mocked(prisma.team.findFirst).mockResolvedValue({ jerseyPrimary: null, jerseySecondary: null } as never);
    vi.mocked(prisma.team.updateMany).mockResolvedValue({ count: 1 });
    const res = response();
    await handleUpdateTeamJersey(request("#112233", "#aabbcc"), res as unknown as Response);
    expect(prisma.team.updateMany).toHaveBeenCalledWith({
      where: { id: "team-1", ownerId: "coach-1", deletedAt: null, roster: { in: ["human", "skaven", "goblin", "orc", "dwarf", "lizardmen", "undead", "wood_elf", "dark_elf", "chaos_chosen", "amazon", "necromantic_horror", "halfling", "tomb_kings", "vampire", "nurgle", "black_orc", "high_elf", "ogre", "chaos_dwarf", "imperial_nobility", "bretonnian", "old_world_alliance", "underworld", "gnome", "khorne", "norse", "chaos_renegade", "slann", "snotling", "elven_union", "night_goblin"] }, jerseyPrimary: null, jerseySecondary: null },
      data: { jerseyPrimary: "#112233", jerseySecondary: "#aabbcc" },
    });
    expect(safeRecordTeamAudit).toHaveBeenCalledWith(prisma, expect.objectContaining({
      teamId: "team-1",
      action: "team.jersey.update",
      entity: "Team",
      entityId: "team-1",
      before: null,
      details: {
        from: { jerseyPrimary: null, jerseySecondary: null },
        to: { jerseyPrimary: "#112233", jerseySecondary: "#aabbcc" },
      },
    }));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: { team: { id: "team-1", jerseyPrimary: "#112233", jerseySecondary: "#aabbcc" } } }));
  });
  it("rejects nonexistent, deleted, unsupported and other coaches' teams", async () => {
    vi.mocked(prisma.team.updateMany).mockResolvedValue({ count: 0 });
    const res = response();
    await handleUpdateTeamJersey(request(null, null), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(prisma.team.updateMany).not.toHaveBeenCalled();
    expect(safeRecordTeamAudit).not.toHaveBeenCalled();
  });
  it("can clear both colors atomically", async () => {
    vi.mocked(prisma.team.findFirst).mockResolvedValue({ jerseyPrimary: "#112233", jerseySecondary: "#aabbcc" } as never);
    vi.mocked(prisma.team.updateMany).mockResolvedValue({ count: 1 });
    await handleUpdateTeamJersey(request(null, null), response() as unknown as Response);
    expect(prisma.team.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { jerseyPrimary: null, jerseySecondary: null } }));
    expect(safeRecordTeamAudit).toHaveBeenCalledWith(prisma, expect.objectContaining({ details: { from: { jerseyPrimary: "#112233", jerseySecondary: "#aabbcc" }, to: { jerseyPrimary: null, jerseySecondary: null } } }));
  });
  it("does not write or audit an unchanged palette", async () => {
    vi.mocked(prisma.team.findFirst).mockResolvedValue({ jerseyPrimary: null, jerseySecondary: null } as never);
    const res = response();
    await handleUpdateTeamJersey(request(null, null), res as unknown as Response);
    expect(prisma.team.updateMany).not.toHaveBeenCalled();
    expect(safeRecordTeamAudit).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });
  it("does not overwrite or audit a concurrent palette change", async () => {
    vi.mocked(prisma.team.findFirst)
      .mockResolvedValueOnce({ jerseyPrimary: null, jerseySecondary: null } as never)
      .mockResolvedValueOnce({ id: "team-1" } as never);
    vi.mocked(prisma.team.updateMany).mockResolvedValue({ count: 0 });
    const res = response();
    await handleUpdateTeamJersey(request("#112233", "#aabbcc"), res as unknown as Response);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(safeRecordTeamAudit).not.toHaveBeenCalled();
  });
});
