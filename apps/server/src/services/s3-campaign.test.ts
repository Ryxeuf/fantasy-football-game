import { describe, it, expect } from "vitest";
import { TEAM_ROSTERS } from "@bb/game-engine";
import { fixture, simulate } from "./s3-campaign";
describe("ENGINE-04", () => {
  it("refuse les effectifs incomplets", () => {
    expect(() => fixture({ a: { positions: [] } }, "a", "a", 1)).toThrow();
  });
  it("termine et rejoue un match entier sans divergence", () => {
    const result = simulate(fixture(TEAM_ROSTERS, "human", "orc", 42));
    expect(result.incidents).toEqual([]);
    expect(result.ended).toBe(true);
    expect(result.blocks).toBeGreaterThan(0);
    expect(result.turnovers).toBeGreaterThan(0);
  }, 60000);
});
