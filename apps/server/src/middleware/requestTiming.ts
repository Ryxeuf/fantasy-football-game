import { operationFor, outcomeFor } from "../utils/operations";
import type { Request, Response, NextFunction } from "express";
import { serverLog } from "../utils/server-log";
import { appMetrics } from "../utils/metrics";

/**
 * Logs `method path status duration_ms` for every HTTP request. Slow calls
 * (>= `warnThresholdMs`) are emitted at warn level so they stand out in logs.
 * Keeps the implementation in-process to avoid a full observability stack,
 * but is enough to pinpoint where an occasional >1s response comes from.
 *
 * `REQUEST_LOG=1` enables per-request info logging (useful when Loki is the
 * only view into what the API is doing). Healthcheck probes are silenced
 * unless they fail or run slow, since they fire every ~30s and would
 * otherwise dominate the stream.
 *
 * S25.3 — Observe aussi `http_request_duration_ms` sur le registre
 * Prometheus pour pouvoir tracer p50/p95/p99 dans Grafana.
 */
export function requestTiming(warnThresholdMs = 500) {
  return (req: Request, res: Response, next: NextFunction) => {
    const startedAt = process.hrtime.bigint();
    const operation = operationFor(req.method, req.originalUrl || req.url);
    const aborted = () => {
      if (operation) appMetrics.recordOperation(operation, "aborted");
    };
    if (operation) res.once("close", aborted);
    res.once("finish", () => {
      res.off("close", aborted);
      if (operation) appMetrics.recordOperation(operation, outcomeFor(res.statusCode));
      const durationMs =
        Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      // Express route templates only. Never log query strings or concrete IDs.
      const route = typeof req.route?.path === "string" ? req.route.path : "unknown";
      const line = `${req.method} ${operation ?? route} ${res.statusCode} ${durationMs.toFixed(1)}ms`;
      if (route !== "/metrics") {
        appMetrics.observeHttpDuration(
          { method: req.method, route, statusCode: res.statusCode },
          durationMs,
        );
      }
      if (durationMs >= warnThresholdMs) {
        serverLog.warn(`[slow] ${line}`);
        return;
      }
      if (process.env.REQUEST_LOG !== "1") return;
      const isHealth = req.path === "/health" && res.statusCode < 400;
      if (isHealth) return;
      serverLog.log(line);
    });
    next();
  };
}
