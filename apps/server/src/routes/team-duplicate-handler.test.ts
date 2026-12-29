import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/authUser";

vi.mock("../services/team-duplicate", () => ({
  duplicateTeam: vi.fn(),
  TeamDuplicateError: class TeamDuplicateError extends Error {},
}));
import { duplicateTeam, TeamDuplicateError } from "../services/team-duplicate";
import { handleDuplicateTeam } from "./team-duplicate-handler";

describe("POST /team/:id/duplicate", () => {
  const request = {
    params: { id: "original" },
    user: { id: "coach" },
    body: { name: "Les Rats (Copie)" },
  } as unknown as AuthenticatedRequest;
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const response = { status } as unknown as Response;

  beforeEach(() => vi.clearAllMocks());

  it("utilise le coach authentifié et retourne la nouvelle équipe", async () => {
    vi.mocked(duplicateTeam).mockResolvedValue({
      id: "copy",
      name: request.body.name,
    });
    await handleDuplicateTeam(request, response);
    expect(duplicateTeam).toHaveBeenCalledWith({
      teamId: "original",
      ownerId: "coach",
      name: request.body.name,
    });
    expect(status).toHaveBeenCalledWith(201);
    expect(json).toHaveBeenCalledWith({
      success: true,
      data: { team: { id: "copy", name: request.body.name } },
    });
  });

  it("répond 404 quand la source n'appartient pas au coach", async () => {
    vi.mocked(duplicateTeam).mockRejectedValue(new TeamDuplicateError());
    await handleDuplicateTeam(request, response);
    expect(status).toHaveBeenCalledWith(404);
  });

  it("ne divulgue pas une erreur interne", async () => {
    vi.mocked(duplicateTeam).mockRejectedValue(new Error("DB error"));
    await handleDuplicateTeam(request, response);
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      success: false,
      error: "Erreur serveur",
    });
  });
});
