import type { MovementRoute, Position } from "@bb/game-engine";

// A declared blitz needs a point for the block. The safest route to
// a square can be too long, so search with that point already reserved.
export function blitzApproach(
  routes: Iterable<MovementRoute>,
  target: Position,
  shortest: boolean,
) {
  let best: MovementRoute | undefined;
  for (const route of routes) {
    const end = route.steps[route.steps.length - 1];
    if (
      !end ||
      Math.max(Math.abs(end.x - target.x), Math.abs(end.y - target.y)) !== 1
    )
      continue;
    if (end.rolls.some((r) => r.kind === "Ramassage")) continue;
    if (!best) {
      best = route;
      continue;
    }
    const distance = best.steps.length - route.steps.length;
    const safety = route.chance - best.chance;
    if ((shortest ? distance || safety : safety || distance) > 0) best = route;
  }
  return best;
}
