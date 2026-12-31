import type { ExtendedGameState, Position, MovementRoute } from "@bb/game-engine";

export type MovingPiece = Position & { id: string };
type Step = Position & Partial<Pick<MovementRoute["steps"][number], "rolls">>;
const same = (a: Position, b: Position) => a.x === b.x && a.y === b.y;

// A visual cursor only. No predicted game state, dice, PM or possession.
export function routeMotion(
  id: string,
  origin: Position,
  steps: readonly Step[],
  done: () => void,
  initialRevision?: number,
  before?: ExtendedGameState,
  footfall?: () => void,
) {
  // Continuing past a loose ball proves pickup succeeded, even if a later
  // failed dodge drops it again. Keep the ball on the turf during the roll.
  const pickup = before?.ball && !before.players.some(p => p.hasBall)
    ? steps.findIndex(step => same(step, before.ball!)) : -1;
  const carrying = before && pickup >= 0 ? {
    ...before,
    ball: undefined,
    players: before.players.map(p => p.id === id ? { ...p, hasBall: true } : p),
  } : undefined;
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const path = [origin, ...steps];
  const risk = steps.findIndex((step) => step.rolls?.length);
  let goal = risk < 0 ? steps.length : risk + 1;
  let progress = 0;
  let settled = false;
  let destination = 0;
  let confirmedRevision = 0;
  let loaded = -1;
  let pending: number | undefined;
  let waiting = false;
  let frame = 0;
  let disposed = false;
  let last = performance.now();
  let point: MovingPiece = { id, x: origin.x, y: origin.y };
  const listeners = new Set<() => void>();

  function wake() {
    if (!frame && !disposed) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  // The server commits one revision per cell, even for one batched request.
  // Never advance beyond a pending scene, including multiple dice on one cell.
  function reconcile() {
    if (!settled || disposed) return;
    goal = destination;
    waiting = false;
    if (
      initialRevision !== undefined &&
      confirmedRevision > initialRevision &&
      risk >= 0
    ) {
      if (loaded < confirmedRevision) {
        goal = Math.min(destination, risk + 1);
        waiting = true;
      } else if (
        pending !== undefined &&
        pending > initialRevision &&
        pending <= confirmedRevision
      ) {
        goal = Math.min(destination, pending - initialRevision);
        waiting = true;
      }
    }
    wake();
    listeners.forEach((fn) => fn());
  }

  function tick(now: number) {
    frame = 0;
    if (disposed) return;
    if (progress === goal) {
      if (settled && !waiting) done();
      return;
    }
    // Clamp late frames so a suspended tab never jumps across a corner.
    const dt = Math.min(64, Math.max(0, now - last));
    last = now;
    const back = goal < progress;
    const index = back ? Math.ceil(progress) - 1 : Math.floor(progress);
    const a = path[index],
      b = path[index + 1];
    const duration =
      (back ? 100 : 185) * (a.x !== b.x && a.y !== b.y ? 1.22 : 1);
    progress = reduced ? goal : back
      ? Math.max(goal, progress - dt / duration)
      : Math.min(goal, progress + dt / duration);
    // Land exactly on a vertex despite floating-point accumulation.
    if (Math.abs(progress - Math.round(progress)) < 1e-9)
      progress = Math.round(progress);
    const i = Math.floor(progress);
    if (!reduced && !back && i > index) footfall?.();
    const from = path[i],
      to = path[i + 1] ?? from;
    const t = progress - i;
    // A little deceleration at each footfall, without stopping between tiles.
    const k = t - (0.35 * Math.sin(2 * Math.PI * t)) / (2 * Math.PI);
    point = {
      id,
      x: from.x + (to.x - from.x) * k,
      y: from.y + (to.y - from.y) * k,
    };
    listeners.forEach((fn) => fn());
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return {
    id,
    before,
    board: () => carrying && settled && destination > pickup + 1 && progress > pickup + 1
      ? carrying : before,
    getSnapshot: () => point,
    atRoll: () =>
      settled && waiting && loaded >= confirmedRevision && progress === goal
        ? pending
        : undefined,
    syncRolls(revision: number, next?: number) {
      loaded = revision;
      pending = next;
      reconcile();
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    finish(actual: Position = origin, count = steps.length) {
      if (disposed) return;
      settled = true;
      // The revision disambiguates a path visiting the same square twice.
      const end = Math.min(count, steps.length);
      goal = -1;
      for (let i = end; i >= 0; i--) {
        if (same(path[i], actual)) {
          goal = i;
          break;
        }
      }
      if (goal < 0) {
        // A displacement outside the route starts at the current visual point.
        path.splice(0, path.length, point, actual);
        progress = 0;
        goal = 1;
      }
      destination = goal;
      confirmedRevision = (initialRevision ?? 0) + count;
      reconcile();
    },
    cancel() {
      disposed = true;
      cancelAnimationFrame(frame);
      listeners.clear();
    },
  };
}
export type RouteMotion = ReturnType<typeof routeMotion>;
