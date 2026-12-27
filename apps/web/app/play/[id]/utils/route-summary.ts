import type { MovementRoute } from "@bb/game-engine";

export function routeSummary(route: MovementRoute) {
  const tests = route.steps.flatMap((step, index) =>
    step.rolls.map((roll) => ({
      step: index + 1,
      label: roll.kind + " " + roll.target + "+",
      square: step.x + 1 + ", " + (step.y + 1),
    })),
  );
  const percentage = route.chance * 100;
  const chance =
    percentage > 0 && percentage < 1 ? "< 1" : String(Math.round(percentage));
  return { tests, chance };
}
