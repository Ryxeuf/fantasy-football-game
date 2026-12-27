import type { Position } from "../core/types";

export type RouteRoll = {
  kind: "Esquive" | "Sprint" | "Ramassage";
  target: number;
};
export type RouteStep = Position & { rolls: RouteRoll[] };
export type Route = { steps: RouteStep[]; chance: number };
export const squareKey = (p: Position) => p.x + "," + p.y;

// Keep a separate frontier per distance. A safer detour may consume the
// last available step before another destination can be reached.
export function searchRoutes(
  start: Position,
  limit: number,
  shortest: boolean,
  evaluate: (
    from: Position,
    to: Position,
    distance: number,
  ) => RouteRoll[] | null,
  stop: (at: Position) => boolean,
  prefix: Route = { steps: [], chance: 1 },
) {
  const best = new Map<string, Route>();
  const origin = prefix.steps[prefix.steps.length - 1] ?? start;
  let frontier = new Map([[squareKey(origin), prefix]]);
  for (let d = prefix.steps.length + 1; d <= limit && frontier.size; d++) {
    const next = new Map<string, Route>();
    for (const route of frontier.values()) {
      const from = route.steps[route.steps.length - 1] ?? start;
      if (stop(from)) continue;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          if (!dx && !dy) continue;
          const to = { x: from.x + dx, y: from.y + dy };
          const key = squareKey(to);
          if (
            key === squareKey(start) ||
            prefix.steps.some((p) => squareKey(p) === key)
          )
            continue;
          const prev = best.get(key);
          if (
            prev &&
            prev.steps.length < d &&
            (shortest || prev.chance >= route.chance)
          )
            continue;
          const rolls = evaluate(from, to, d);
          if (!rolls) continue;
          const chance = rolls.reduce(
            (v, roll) => (v * (7 - roll.target)) / 6,
            route.chance,
          );
          if (prev && prev.chance >= chance) continue;
          const result = { steps: [...route.steps, { ...to, rolls }], chance };
          next.set(key, result);
          best.set(key, result);
        }
    }
    frontier = next;
  }
  return best;
}
