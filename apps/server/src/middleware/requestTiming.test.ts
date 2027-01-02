import { EventEmitter } from "node:events";
import type { Request, Response } from "express";
import { expect, it, vi } from "vitest";
import { requestTiming } from "./requestTiming";
import { appMetrics } from "../utils/metrics";
import { serverLog } from "../utils/server-log";
vi.mock("../utils/server-log", () => ({ serverLog: { warn: vi.fn(), log: vi.fn() } }));
import { operationFor, outcomeFor } from "../utils/operations";

it.each([
  ["POST", "/team/build", "team_create"],
  ["POST", "/match/create", "match_create"],
  ["GET", "/match/123/state?since=4", "match_resume"],
  ["POST", "/match/a/move", "match_save"],
  ["GET", "/cup/pairings/123/sheet", "sheet_resume"],
  ["POST", "/leagues/pairings/123/sheet/", "sheet_create"],
  ["DELETE", "/cup/pairings/x/sheet/events/y", "sheet_save"],
  ["PATCH", "/leagues/pairings/x/sheet/pre-match", "sheet_save"],
  ["POST", "/cup/pairings/x/sheet/validate", "sheet_validate"],
  ["GET", "/cup/pairings/x/sheet/validate", undefined],
  ["GET", "/match/123/state/extra", undefined],
  ["GET", "/metrics", undefined],
])("classifies %s %s", (method, path, expected) =>
  expect(operationFor(method!, path!)).toBe(expected),
);

it.each([
  [201, "success"],
  [304, "success"],
  [302, "redirect"],
  [403, "rejected"],
  [409, "conflict"],
  [503, "server_error"],
] as const)("classifies HTTP %i", (status, outcome) =>
  expect(outcomeFor(status)).toBe(outcome),
);

it("counts a response once, separates aborted writes and never logs raw identifiers", async () => {
  const warn = vi.mocked(serverLog.warn);
  const req = {
    method: "POST",
    originalUrl: "/cup/pairings/private-id/sheet/validate?token=private-token",
  } as Request;
  try {
    for (const finish of [true, false]) {
      const res = Object.assign(new EventEmitter(), { statusCode: 503 });
      requestTiming(0)(req, res as unknown as Response, vi.fn());
      if (finish) res.emit("finish");
      res.emit("close");
    }
    const report = await appMetrics.registry.metrics();
    for (const outcome of ["server_error", "aborted"])
      expect(report).toContain(
        'nuffle_operations_total{operation="sheet_validate",outcome="' +
          outcome +
          '"} 1',
      );
    expect(warn).toHaveBeenCalledOnce();
    expect(report + JSON.stringify(warn.mock.calls)).not.toContain("private-");
  } finally {
    warn.mockClear();
    appMetrics.registry.resetMetrics();
  }
});
