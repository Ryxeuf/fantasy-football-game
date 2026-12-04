import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSheetDraft } from "./use-sheet-draft";

describe("useSheetDraft", () => {
  it("keeps the original base for a local edit while merging untouched remote values", () => {
    const { result, rerender } = renderHook(
      ({ server }) => useSheetDraft(server),
      {
        initialProps: { server: { home: 0, away: 0 } },
      },
    );
    act(() => result.current.set("home", 40_000));
    rerender({ server: { home: 30_000, away: 50_000 } });

    expect(result.current.values).toEqual({ home: 40_000, away: 50_000 });
    expect(result.current.patch()).toEqual({ home: 40_000, base: { home: 0 } });
  });

  it("includes the original peer value in an atomic group", () => {
    const groups = [["table", "weather"]] as const;
    const { result, rerender } = renderHook(
      ({ server }) => useSheetDraft(server, groups),
      {
        initialProps: { server: { table: "classic", weather: "sun" } },
      },
    );
    act(() => result.current.set("weather", "snow"));
    rerender({ server: { table: "winter", weather: "rain" } });

    expect(result.current.patch()).toEqual({
      table: "classic",
      weather: "snow",
      base: { table: "classic", weather: "sun" },
    });
    act(() =>
      result.current.resolve({ table: "winter", weather: "rain" }, false),
    );
    expect(result.current.values).toEqual({ table: "winter", weather: "rain" });
    expect(result.current.dirty).toBe(false);
  });
});
