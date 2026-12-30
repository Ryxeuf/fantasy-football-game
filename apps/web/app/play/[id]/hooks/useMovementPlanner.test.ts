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
  expect(result.current.forecast?.attacker.pos).toMatchObject(path[path.length - 1]);
  expect(result.current.forecast?.target.id).toBe(receiver.id);
  act(() => result.current.compare());
  expect(result.current.alternatives).toHaveLength(1);
  expect(result.current.route).toBe(planned);
  expect(result.current.forecast?.target.id).toBe(receiver.id);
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

it.each(["success", "pro", "team", "failure", "decline", "stale", "turn", "blocked"])(
  "resumes only the exact unseen suffix after pickup reroll (%s)", async scenario => {
    const state = setup() as ExtendedGameState;
    const id = state.players[0].id;
    const path = [{ x: 6, y: 7 }, { x: 7, y: 6 }, { x: 8, y: 7 }];
    const fallback = scenario === "pro" || scenario === "team";
    state.players = [{ ...state.players[0], skills: fallback ? ["sure-hands", "pro"] : [], pm: 6, pos: { x: 5, y: 7 } }];
    state.selectedPlayerId = id;
    state.currentPlayer = state.players[0].team;
    state.playerActions = { [id]: "MOVE" };
    state.ball = path[0];
    state.teamRerolls = { teamA: 2, teamB: 2 };
    const paused = { ...applyMove(state, { type: "MOVE", playerId: id, to: path[0] }, () => 0), commandRevision: 1 };
    expect(paused.pendingReroll?.playerId).toBe(id);
    const decisions = [];
    let current = paused;
    if (fallback) {
      for (const skill of scenario === "team" ? ["pro", undefined] : ["pro"]) {
        current = {
          ...applyMove(current, { type: "REROLL_CHOOSE", useReroll: false }, () => { throw Error("unexpected roll"); }),
          commandRevision: current.commandRevision + 1,
        };
        expect(current.pendingReroll?.skill).toBe(skill);
        decisions.push(current);
      }
    }
    const resolved = {
      ...applyMove(current, { type: "REROLL_CHOOSE", useReroll: scenario !== "decline" },
        () => scenario === "failure" ? 0 : 0.9),
      commandRevision: scenario === "stale" ? 3 : current.commandRevision + 1,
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
      for (const decision of decisions) {
        view.rerender({ snapshot: decision as ExtendedGameState, answered: 0, seen: decision.commandRevision, first: path[1] });
        expect(post).toHaveBeenCalledTimes(1);
      }
      const props = { snapshot: resolved as ExtendedGameState, answered: scenario === "decline" ? 0 : resolved.commandRevision,
        first: scenario === "blocked" ? path[2] : path[1], seen: 1 };
      view.rerender(props);
      expect(post).toHaveBeenCalledTimes(1);
      await act(async () => { view.rerender({ ...props, seen: resolved.commandRevision }); });
      view.rerender({ ...props, seen: resolved.commandRevision });
      expect(post).toHaveBeenCalledTimes(scenario === "success" || fallback ? 2 : 1);
      if (scenario === "success" || fallback) expect(JSON.parse(String(post.mock.calls[1][1].body)))
        .toMatchObject({ playerId: id, expectedRevision: resolved.commandRevision, steps: path.slice(1) });
    } finally {
      view.unmount();
      vi.unstubAllGlobals();
      localStorage.removeItem("auth_token");
    }
  },
);

it.each([true, false])("restores an exact route once on a fresh planner (local answer %s)", async local => {
  const snapshot = { ...setup(), commandRevision: 8 } as ExtendedGameState;
  const player = snapshot.players[0];
  snapshot.players = [{ ...player, pos: { x: 4, y: 3 }, pm: 5 }];
  snapshot.playerActions = { [player.id]: "MOVE" };
  snapshot.selectedPlayerId = player.id;
  snapshot.ball = undefined;
  const steps = [{ x: 5, y: 2 }, { x: 6, y: 3 }];
  const restored = { matchId: "m", revision: 8, playerId: player.id, steps };
  const post = vi.fn(async (_url: string, _init: RequestInit) => ({
    ok: true, json: async () => ({ success: true, gameState: { ...snapshot, commandRevision: 10 }, isMyTurn: true }),
  }));
  localStorage.setItem("auth_token", "fixture");
  vi.stubGlobal("fetch", post);
  vi.stubGlobal("crypto", { randomUUID: () => "resume" });
  const view = renderHook(({seen, rev}) => useMovementPlanner("m", snapshot, [steps[0]], true,
    vi.fn(), undefined, local ? 8 : undefined, seen, { ...restored, revision: rev }),
    { initialProps: { seen: 7, rev: 8 } });
  try {
    expect(view.result.current.route).toBeUndefined();
    view.rerender({ seen: 8, rev: 7 });
    expect(view.result.current.route).toBeUndefined();
    expect(post).not.toHaveBeenCalled();
    await act(async () => { view.rerender({ seen: 8, rev: 8 }); });
    if (!local) {
      expect(view.result.current.recovered).toBe(true);
      expect(post).not.toHaveBeenCalled();
      await act(async () => { await view.result.current.confirm(); });
    }
    view.rerender({ seen: 8, rev: 8 });
    expect(post).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(post.mock.calls[0][1].body))).toMatchObject({ steps, expectedRevision: 8 });
    expect(view.result.current.route).toBeUndefined();
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
    localStorage.removeItem("auth_token");
  }
});


it("keeps the selected rush approach and shows the extra sprint for the block", () => {
  const state = setup() as ExtendedGameState;
  const [rat, , receiver] = state.players;
  state.players = [
    { ...rat, pm: 1, gfiUsed: 0, pos: { x: 5, y: 7 } },
    { ...receiver, number: 8, pos: { x: 8, y: 7 } },
  ];
  state.selectedPlayerId = rat.id;
  state.declaredBlitzId = rat.id;
  state.playerActions = { [rat.id]: "MOVE" };
  const { result } = renderHook(() => useMovementPlanner("m", state, [{ x: 6, y: 7 }], true, vi.fn()));
  act(() => result.current.setMode("short"));
  act(() => { result.current.pick({ x: 6, y: 7 }); });
  act(() => { result.current.pick({ x: 7, y: 7 }); });
  const planned = result.current.route;
  act(() => { result.current.approach(receiver.id); });
  expect(result.current.route).toBe(planned);
  expect(result.current.route?.steps[1].rolls).toContainEqual({ kind: "Sprint", target: 2 });
  expect(result.current.opponent).toContain("sprint 2+ avant le blocage");
  expect(result.current.forecast?.target.id).toBe(receiver.id);
  act(() => result.current.compare());
  expect(result.current.alternatives).toHaveLength(1);
  expect(result.current.route).toBe(planned);
  expect(result.current.forecast?.target.id).toBe(receiver.id);
});


it("changes the blitz target from the coach's original waypoint, not the old approach", () => {
  const state = setup() as ExtendedGameState;
  const [rat, , receiver] = state.players;
  const other = { ...receiver, id: "other", pos: { x: 5, y: 3 } };
  state.players = [
    { ...rat, pm: 3, pos: { x: 5, y: 7 } },
    { ...receiver, pos: { x: 9, y: 7 } }, other,
  ];
  state.selectedPlayerId = rat.id;
  state.declaredBlitzId = rat.id;
  state.playerActions = { [rat.id]: "MOVE" };
  const waypoint = { x: 6, y: 6 };
  const { result } = renderHook(() => useMovementPlanner("m", state, [waypoint], true, vi.fn()));
  act(() => result.current.setMode("short"));
  act(() => { result.current.pick(waypoint); });
  act(() => { result.current.approach(receiver.id); });
  expect(result.current.forecast?.target.id).toBe(receiver.id);
  act(() => result.current.compare());
  expect(result.current.alternatives).toHaveLength(1);
  expect(result.current.route?.steps[0]).toMatchObject(waypoint);
  expect(result.current.forecast?.target.id).toBe(receiver.id);
  act(() => { result.current.approach(other.id); });
  expect(result.current.route?.steps[0]).toMatchObject(waypoint);
  expect(result.current.forecast?.target.id).toBe(other.id);
});

it("compares the final leg without discarding waypoints or sending a command", () => {
  const state = setup() as ExtendedGameState;
  const [runner, , marker] = state.players;
  state.players = [
    { ...runner, pm: 8, pos: { x: 4, y: 7 } },
    { ...marker, pos: { x: 7, y: 7 } },
  ];
  state.selectedPlayerId = runner.id;
  const accept = vi.fn();
  const first = { x: 5, y: 7 };
  const {result} = renderHook(() => useMovementPlanner("m",state,[first],true,accept));
  act(() => { result.current.pick(first); });
  act(() => { result.current.pick({x:9,y:7}); });
  const original = result.current.route;
  act(() => result.current.compare());
  expect(result.current.route).toBe(original);
  const [safe, short] = result.current.alternatives!;
  expect(safe.path.steps.length).toBeGreaterThan(short.path.steps.length);
  expect(safe.path.chance).toBeGreaterThan(short.path.chance);
  act(() => result.current.preview(short.path));
  expect(result.current.route?.steps[0]).toMatchObject(first);
  expect(result.current.route).toBe(short.path);
  expect(accept).not.toHaveBeenCalled();
  act(() => result.current.undo());
  expect(result.current.alternatives).toBeUndefined();
});
