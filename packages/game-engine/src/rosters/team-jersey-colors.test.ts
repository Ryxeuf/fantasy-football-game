import { describe, expect, it } from "vitest";
import { parseTeamJerseyColors, snapshotTeamJerseyColors } from "./team-colors";

describe("jersey palette snapshot", () => {
  it("converts validated hex colors to Pixi tints", () => {
    expect(parseTeamJerseyColors("#AA0044", "#12fe00")).toEqual({ primary: 0xaa0044, secondary: 0x12fe00 });
  });
  it("rejects incomplete or invalid legacy data", () => {
    expect(parseTeamJerseyColors("#000000", null)).toBeUndefined();
    expect(parseTeamJerseyColors("#gggggg", "#ffffff")).toBeUndefined();
    expect(parseTeamJerseyColors("#fff", "#000000")).toBeUndefined();
  });
  it("freezes only equipped palettes, keeping default colors for the other coach", () => {
    const team = { jerseyPrimary: "#ff0000", jerseySecondary: "#000000" };
    const snapshot = snapshotTeamJerseyColors(team, {});
    team.jerseyPrimary = "#0000ff";
    expect(snapshot).toEqual({ teamA: { primary: 0xff0000, secondary: 0 } });
    expect(snapshotTeamJerseyColors({}, {})).toBeUndefined();
    expect(snapshotTeamJerseyColors({}, team)).toEqual({ teamB: { primary: 0x0000ff, secondary: 0 } });
  });
});
