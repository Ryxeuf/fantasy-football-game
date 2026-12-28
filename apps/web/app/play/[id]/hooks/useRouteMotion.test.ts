import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setup, type ExtendedGameState } from "@bb/game-engine";
import { useRouteMotion } from "./useRouteMotion";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("respects reduced motion without scheduling a predicted frame", () => {
  const request = vi.fn();
  vi.stubGlobal("requestAnimationFrame", request);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const state = setup() as ExtendedGameState;
  const { result } = renderHook(() => useRouteMotion("match", state));
  act(() => {
    result.current.start(state, state.players[0].id, [{ x: 4, y: 1 }]);
  });
  expect(request).not.toHaveBeenCalled();
  expect(result.current.motion).toBeUndefined();
});

it("keeps a newer socket position if HTTP fails, then cancels on match change", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", () => 99);
  const cancel = vi.fn();
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const state = setup() as ExtendedGameState;
  const player = state.players[0];
  const steps = [
    { x: 4, y: 1 },
    { x: 5, y: 1 },
  ];
  const { result, rerender } = renderHook(
    ({ id, snapshot }) => useRouteMotion(id, snapshot),
    { initialProps: { id: "m", snapshot: state } },
  );
  let finish: ReturnType<typeof result.current.start>;
  act(() => {
    finish = result.current.start(state, player.id, steps);
  });
  const settle = vi.spyOn(result.current.motion!, "finish");
  rerender({
    id: "m",
    snapshot: {
      ...state,
      commandRevision: 1,
      players: [{ ...player, pos: steps[0] }],
    },
  });
  act(() => finish?.());
  expect(settle).toHaveBeenCalledWith(steps[0], 1);
  rerender({ id: "another", snapshot: state });
  expect(cancel).toHaveBeenCalledWith(99);
  expect(result.current.motion).toBeUndefined();
});
