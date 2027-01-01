import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setAuthTokens } from "../lib/auth-storage";
import { pendingEvents } from "../lib/offline-events";
import { useOfflineSheet } from "./useOfflineSheet";
const post = vi.hoisted(() => vi.fn());
vi.mock("../lib/api-client", () => ({
  apiRequest: post,
  ApiClientError: class extends Error {},
}));
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  post.mockReset();
});
it("FDM-06 bloque les signatures et reprend à la reconnexion après remontage", async () => {
  const online = vi
    .spyOn(window.navigator, "onLine", "get")
    .mockReturnValue(false);
  setAuthTokens({
    token: "x." + btoa(JSON.stringify({ sub: "coach" })) + ".x",
  });
  const refresh = vi.fn().mockResolvedValue(undefined);
  const hook = () =>
    useOfflineSheet(
      "abc",
      { id: "s1", status: "draft", contentRevision: 3 },
      null,
      null,
      true,
      refresh,
      {},
    );
  const first = renderHook(hook);
  await act(async () => {
    await first.result.current.send(
      { kind: "touchdown", team: "home", mutationId: "request-1" },
      "TD",
    );
  });
  expect(first.result.current.blocked).toBe(true);
  expect(post).not.toHaveBeenCalled();
  first.unmount();
  const second = renderHook(hook);
  online.mockReturnValue(true);
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(second.result.current.blocked).toBe(false));
  expect(refresh).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledOnce();
  expect(JSON.parse(post.mock.calls[0][1].body)).toMatchObject({
    mutationId: "request-1",
    offlineBase: { userId: "coach", sheetId: "s1", revision: 3 },
  });
  expect(pendingEvents("abc")).toHaveLength(0);
  second.unmount();
});
