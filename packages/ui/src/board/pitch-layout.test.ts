import { describe, expect, it } from "vitest";
import { isPitchTap, pitchCellAt, pitchEndzoneLabel, pitchWideZoneColumns } from "./pitch-layout";

describe("tabletop pitch geometry", () => {
  it("maps the actual viewport rectangle regardless of zoom, scroll or CSS scale", () => {
    expect(pitchCellAt({ left: 30, top: -200, width: 300, height: 520 }, 180, 70, 26, 15)).toEqual({ x: 13, y: 7 });
    expect(pitchCellAt({ left: -180, top: 20, width: 900, height: 1560 }, 270, 830, 26, 15)).toEqual({ x: 13, y: 7 });
  });
  it("excludes the surrounding stadium frame and far edges", () => {
    const rect = { left: 10, top: 20, width: 300, height: 520 };
    expect(pitchCellAt(rect, 9, 20, 26, 15)).toBeNull();
    expect(pitchCellAt(rect, 310, 540, 26, 15)).toBeNull();
    expect(pitchCellAt(rect, 309, 539, 26, 15)).toEqual({ x: 25, y: 14 });
    expect(pitchCellAt({ ...rect, width: 0 }, 10, 20, 26, 15)).toBeNull();
  });
  it("accepts taps but rejects gestures intended to pan or scroll", () => {
    const start = { clientX: 100, clientY: 100 };
    expect(isPitchTap(start, { clientX: 104, clientY: 105 })).toBe(true);
    expect(isPitchTap(start, { clientX: 110, clientY: 100 })).toBe(false);
    expect(isPitchTap(start, { clientX: 100, clientY: 125 })).toBe(false);
  });
  it("keeps paint in bounds for standard and compact fields", () => {
    expect(pitchWideZoneColumns(15)).toEqual([4, 11]);
    expect(pitchWideZoneColumns(7)).toEqual([3, 4]);
    expect(pitchWideZoneColumns(2)).toEqual([]);
  });
  it("uses the team name and bounds its length", () => {
    expect(pitchEndzoneLabel(" Les Béliers ", 15)).toBe("LES BÉLIERS");
    expect(pitchEndzoneLabel(undefined, 15)).toBe("EN-BUT");
    expect(pitchEndzoneLabel("Un nom beaucoup trop long pour un terrain compact", 7)).toMatch(/…$/);
  });
});
