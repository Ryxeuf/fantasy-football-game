import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../prisma", () => ({
  prisma: { skill: { updateMany: vi.fn() } },
}));

import { prisma } from "../prisma";
import { syncSkillPrerequisites } from "./sync-skill-prerequisites";

const updateMany = prisma.skill.updateMany as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetAllMocks();
  updateMany.mockResolvedValue({ count: 1 });
});

describe("syncSkillPrerequisites", () => {
  it("n'écrit que les lignes jamais renseignées", async () => {
    await syncSkillPrerequisites();
    expect(updateMany).toHaveBeenCalledWith({
      where: { slug: "strong-arm", ruleset: "season_2", requiredSkills: null },
      data: { requiredSkills: "throw-team-mate" },
    });
    for (const slug of ["strong-arm", "bullseye"]) {
      expect(updateMany).toHaveBeenCalledWith({
        where: { slug, ruleset: "season_3", requiredSkills: null },
        data: { requiredSkills: "throw-team-mate,kick-team-mate" },
      });
    }
  });

  it("ignore les compétences sans prérequis", async () => {
    const total = await syncSkillPrerequisites();
    expect(total).toBe(5);
    expect(updateMany).toHaveBeenCalledTimes(5);
  });
});
