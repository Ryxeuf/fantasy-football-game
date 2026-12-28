import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { applyMove, setup, type ExtendedGameState } from "@bb/game-engine";
import { useMovementPlanner } from "./useMovementPlanner";

vi.mock("../../../hooks/useFeatureFlag", () => ({ useFeatureFlagOrOff: () => true }));
vi.mock("../../../auth-client", () => ({ API_BASE: "/api" }));

it.each(["safe", "short", "manual"] as const)("keeps all five squares when targeting a receiver in %s", async mode => {
  const state = setup() as ExtendedGameState;
  const [rat, , receiver] = state.players;
  state.players = [
    { ...rat, skills: ["frenzy"], pm: 6, pos: { x: 5, y: 7 } },
    { ...receiver, number: 8, pos: { x: 11, y: 7 } },
  ];
  state.selectedPlayerId = rat.id;
  state.declaredBlitzId = rat.id;
  state.playerActions = { [rat.id]: "MOVE" };
  const path = [6, 7, 8, 9, 10].map((x, i) => ({ x, y: [6, 5, 5, 6, 6][i] }));
  const legal = [path[0], { x: 6, y: 7 }, { x: 6, y: 8 }];
  const accept = vi.fn();
  const { result } = renderHook(() => useMovementPlanner("m", state, legal, true, accept));
  act(() => result.current.setMode(mode));
  for (const pos of path) act(() => { result.current.pick(pos); });
  expect(result.current.route?.steps.map(({ x, y }) => ({ x, y }))).toEqual(path);
  const planned = result.current.route;
  act(() => { result.current.approach(receiver.id); });
  expect(result.current.route).toBe(planned);
  expect(result.current.opponent).toContain("#8");
  expect(result.current.frenzyHint).toContain("sprint 2+");
  const post = vi.fn(async (_url: string, _init: RequestInit) => ({
    ok: true, json: async () => ({ success: true, data: {
      gameState: { ...state, commandRevision: 5 }, isMyTurn: true,
    } }),
  }));
  localStorage.setItem("auth_token", "fixture");
  vi.stubGlobal("fetch", post);
  vi.stubGlobal("crypto", { randomUUID: () => "test-route" });
  try {
    await act(async () => { await result.current.confirm(); });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe("/api/match/m/route");
    expect(JSON.parse(String(post.mock.calls[0][1].body))).toMatchObject({
      playerId: rat.id, steps: path, expectedRevision: 0,
    });
    expect(accept).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    localStorage.removeItem("auth_token");
  }
});

it.each(["success", "failure", "decline", "stale", "turn", "blocked"])(
  "resumes only the exact unseen suffix after pickup reroll (%s)", async scenario => {
    const state = setup() as ExtendedGameState;
    const id = state.players[0].id;
    const path = [{ x: 6, y: 7 }, { x: 7, y: 6 }, { x: 8, y: 7 }];
    state.players = [{ ...state.players[0], skills: [], pm: 6, pos: { x: 5, y: 7 } }];
    state.selectedPlayerId = id;
    state.currentPlayer = state.players[0].team;
    state.playerActions = { [id]: "MOVE" };
    state.ball = path[0];
    state.teamRerolls = { teamA: 2, teamB: 2 };
    const paused = { ...applyMove(state, { type: "MOVE", playerId: id, to: path[0] }, () => 0), commandRevision: 1 };
    expect(paused.pendingReroll?.playerId).toBe(id);
    const resolved = {
      ...applyMove(paused, { type: "REROLL_CHOOSE", useReroll: scenario !== "decline" },
        () => scenario === "failure" ? 0 : 0.9),
      commandRevision: scenario === "stale" ? 3 : 2,
    };
    if (scenario === "turn") resolved.turn++;
    const post = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true, json: async () => ({ success: true, gameState: paused, isMyTurn: true }),
    }));
    localStorage.setItem("auth_token", "fixture");
    vi.stubGlobal("fetch", post);
    vi.stubGlobal("crypto", { randomUUID: () => "route" });
    const accept = vi.fn();
    const view = renderHook(({ snapshot, answered, seen, first }) =>
      useMovementPlanner("m", snapshot, [first], true, accept, undefined, answered, seen),
      { initialProps: { snapshot: state, answered: 0, seen: 0, first: path[0] } });
    try {
      act(() => view.result.current.setMode("manual"));
      for (const pos of path) act(() => { view.result.current.pick(pos); });
      await act(async () => { await view.result.current.confirm(); });
      expect(post).toHaveBeenCalledTimes(1);
      const props = { snapshot: resolved as ExtendedGameState, answered: scenario === "decline" ? 0 : resolved.commandRevision,
        first: scenario === "blocked" ? path[2] : path[1], seen: 1 };
      view.rerender(props);
      expect(post).toHaveBeenCalledTimes(1);
      await act(async () => { view.rerender({ ...props, seen: resolved.commandRevision }); });
      view.rerender({ ...props, seen: resolved.commandRevision });
      expect(post).toHaveBeenCalledTimes(scenario === "success" ? 2 : 1);
      if (scenario === "success") expect(JSON.parse(String(post.mock.calls[1][1].body)))
        .toMatchObject({ playerId: id, expectedRevision: 2, steps: path.slice(1) });
    } finally {
      view.unmount();
      vi.unstubAllGlobals();
      localStorage.removeItem("auth_token");
    }
  },
);
