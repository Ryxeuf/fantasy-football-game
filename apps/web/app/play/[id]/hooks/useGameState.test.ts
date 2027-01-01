import { normalizeState } from "../utils/normalize-state";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { setup } from "@bb/game-engine";
import { useGameState } from "./useGameState";
import { useGameMoves } from "./useGameMoves";
import type { useGameSocket } from "./useGameSocket";

const mock = vi.hoisted(() => ({ request: vi.fn(), socket: vi.fn() }));
vi.mock("../../../lib/api-client", () => ({
  apiRequest: mock.request,
  ApiClientError: class extends Error {},
}));
vi.mock("./useGameSocket", () => ({ useGameSocket: mock.socket }));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("conserve la session hors ligne et reprend la réaction adverse sans revenir en arrière", async () => {
  localStorage.setItem("auth_token", "token");
  localStorage.setItem("match_token", "match");
  const fetch = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetch);
  let options!: Parameters<typeof useGameSocket>[1];
  mock.socket.mockImplementation((_, handlers) => {
    options = handlers;
    return { connected: false };
  });
  const old = { ...setup(), commandRevision: 3, currentPlayer: "A" as const };
  const reaction = {
    ...old,
    commandRevision: 4,
    asyncDecision: { coach: "B", id: "react" },
  };
  let online = false;
  mock.request.mockImplementation(async (path: string) => {
    if (!online) throw new Error("offline");
    if (path.endsWith("/state"))
      return {
        gameState: old,
        matchMode: "async",
        myTeamSide: "B",
        matchStatus: "active",
        isMyTurn: false,
      };
  });
  const { result } = renderHook(() => useGameState("m"));
  await act(async () => {});
  expect(localStorage.getItem("match_token")).toBe("match");
  expect(fetch.mock.calls.some(([url]) => url.endsWith("/leave"))).toBe(false);
  expect(result.current.state).toBeNull();
  online = true;
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(result.current.myTeamSide).toBe("B"));
  await act(async () => {
    options?.onResyncState?.({
      matchId: "m",
      success: true,
      gameState: normalizeState(reaction),
    });
  });
  expect(result.current.isMyTurn).toBe(true);
  expect(result.current.state).toMatchObject({ commandRevision: 4 });
  act(() =>
    options?.onStateUpdate?.({ matchId: "m", gameState: old } as Parameters<
      NonNullable<NonNullable<typeof options>["onStateUpdate"]>
    >[0]),
  );
  expect(result.current.state).toMatchObject({ commandRevision: 4 });
  expect(result.current.isMyTurn).toBe(true);
});

it("ne bascule pas sur une commande sans révision après perte des transports", async () => {
  localStorage.setItem("auth_token", "token");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() =>
    useGameMoves("m", { wsSubmitMove: async () => null }),
  );
  await act(async () => {
    await result.current.submitMove({ type: "END_TURN" });
  });
  expect(fetch).not.toHaveBeenCalled();
  expect(result.current.submitting).toBe(false);
  expect(result.current.error).toMatch(/incertain/);
});
