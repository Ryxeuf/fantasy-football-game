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

export function routeRisks(route: MovementRoute) {
  let cumulative = 1;
  return route.steps.flatMap((step, index) => {
    if (!step.rolls.length) return [];
    const success = step.rolls.reduce(
      (p, roll) => (p * (7 - roll.target)) / 6,
      1,
    );
    cumulative *= success;
    return [
      {
        step: index + 1,
        square: [step.x + 1, step.y + 1].join(", "),
        rolls: step.rolls.map((r) => r.kind + " " + r.target + "+").join(" · "),
        risk: percent(1 - success),
        cumulative: percent(cumulative),
      },
    ];
  });
}

function percent(p: number) {
  if (p > 0 && p < 0.01) return "< 1";
  if (p < 1 && p > 0.99) return "> 99";
  return String(Math.round(p * 100));
}
