import { describe, expect, it } from "vitest";
import { getBoardCellSize, getHumanMiniatureFrame, getMiniatureNameplate, getMiniaturePose } from "./miniature-layout";

describe("tabletop miniature layout", () => {
  it("uses only container width, not viewport height (mobile chrome scroll)", () => {
    expect(getBoardCellSize(360, 15, 40)).toBe(24);
    expect(getBoardCellSize(360, 15, 40)).toBe(24);
    expect(getBoardCellSize(375, 15, 40)).toBe(25);
    expect(getBoardCellSize(900, 15, 40)).toBe(40);
    expect(getBoardCellSize(10, 15, 40)).toBe(1);
  });
  it.each([["human_trois_quart","lineman"],["Human Lineman","lineman"],["Lanceur","thrower"],["Receveur","catcher"],["Blitzer","blitzer"],["Ogre","ogre"],["human_halfling_hopeful","halfling_hopeful"],["human_aspirant_halfling","halfling_hopeful"],["Aspirant Halfling","halfling_hopeful"],["Halfling Hopeful","halfling_hopeful"]])("maps %s to %s", (position, frame) => {
    expect(getHumanMiniatureFrame(position)).toBe(frame);
  });
  it("keeps unavailable positions on the fallback path", () => {
    expect(getHumanMiniatureFrame("Halfling Star Player")).toBeUndefined();
    expect(getHumanMiniatureFrame("unknown")).toBeUndefined();
  });
  it("distinguishes standing, legacy prone and actually stunned players", () => {
    expect(getMiniaturePose({})).toBe("standing");
    expect(getMiniaturePose({ stunned: true, state: "active" })).toBe("prone");
    expect(getMiniaturePose({ stunned: true })).toBe("prone");
    expect(getMiniaturePose({ stunned: true, state: "stunned" })).toBe("stunned");
    expect(getMiniaturePose({ stunned: false, state: "active" })).toBe("standing");
  });
  it("keeps short names and limits long names to the cell", () => {
    expect(getMiniatureNameplate("Bob", 32)).toBe("Bob");
    expect(getMiniatureNameplate("Robert de Longchamp", 24)).toMatch(/…$/);
    expect(getMiniatureNameplate("Robert de Longchamp", 24).length).toBeLessThan(8);
  });
});
