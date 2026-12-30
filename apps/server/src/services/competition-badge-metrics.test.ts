import { describe, expect, it, vi } from "vitest";
vi.mock("../prisma", () => ({ prisma: {} }));
import { finalWinnerOwner } from "./competition-badge-metrics";
describe("competition champion", () => {
  const final = {
    status: "played",
    homeTeam: { id: "home", ownerId: "h" }, awayTeam: { id: "away", ownerId: "a" },
    localMatch: { status: "completed", teamAId: "away", teamBId: "home", scoreTeamA: 2, scoreTeamB: 1 },
  };
  it("recognizes the result even when team A is the away team", () => {
    expect(finalWinnerOwner(final)).toBe("a");
  });
  it("never awards a final with a missing score", () => {
    expect(finalWinnerOwner({ ...final, localMatch: { ...final.localMatch, scoreTeamA: null } })).toBeUndefined();
    expect(finalWinnerOwner({ ...final, localMatch: { ...final.localMatch, scoreTeamB: null } })).toBeUndefined();
  });
  it("never awards an unfinished or drawn final", () => {
    expect(finalWinnerOwner(undefined)).toBeUndefined();
    expect(finalWinnerOwner({ ...final, status: "scheduled" })).toBeUndefined();
    expect(finalWinnerOwner({ ...final, localMatch: { ...final.localMatch, scoreTeamB: 2 } })).toBeUndefined();
  });
});
