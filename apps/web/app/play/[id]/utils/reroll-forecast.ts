import {
  BLOCK_DIE_FACES,
  canUseTeamReroll,
  getLonerThreshold,
  hasSkill,
  movementRerollOffer,
  type GameState,
  type MovementRoute,
  type Player,
} from "@bb/game-engine";

const sources = {
  dodge: 1,
  "sure-feet": 2,
  "sure-hands": 0,
  pro: 4,
  team: 8,
};
const labels = {
  dodge: "Esquive",
  "sure-feet": "Équilibre",
  "sure-hands": "Prise sûre",
  pro: "Pro 3+",
  team: "Équipe",
};

export function routeRerolls(
  state: GameState,
  player: Player,
  route: MovementRoute,
) {
  if (state.ruleset === "season_2") return;
  const team = canUseTeamReroll(state, player.team);
  const loner = getLonerThreshold(player);
  const names = new Set<string>();
  const rolls = route.steps.flatMap((step, i) =>
    step.rolls.map((roll) => {
      const native =
        roll.kind === "Sprint"
          ? "sure-feet"
          : roll.kind === "Esquive"
            ? "dodge"
            : "sure-hands";
      const secure =
        native === "sure-hands" && state.secureBallPlayerId === player.id;
      const offer = secure
        ? undefined
        : movementRerollOffer(
            state,
            player,
            {},
            native,
            route.steps[i - 1] ?? player.pos,
          );
      const options: (keyof typeof sources)[] = [];
      if (offer?.skill) options.push(offer.skill);
      if (offer?.proFallback) options.push("pro");
      if (team) options.push("team");
      for (const source of options)
        names.add(
          source === "team" && loner
            ? "Équipe (Solitaire " + loner + "+)"
            : labels[source],
        );
      return { p: (7 - roll.target) / 6, options };
    }),
  );
  if (!names.size) return;
  // On failure pick exactly one remaining source, maximizing the chance
  // of finishing the whole route. A failed gate ends this branch too.
  function solve(allowTeam: boolean) {
    const memo = new Map<number, number>();
    function visit(i: number, spent: number): number {
      if (i === rolls.length) return 1;
      const key = i * 16 + spent;
      const cached = memo.get(key);
      if (cached !== undefined) return cached;
      const { p, options } = rolls[i];
      let retry = 0;
      for (const source of options) {
        const bit = sources[source];
        if (bit & spent || (!allowTeam && source === "team")) continue;
        const gate =
          source === "pro"
            ? 4 / 6
            : source === "team" && loner
              ? (7 - loner) / 6
              : 1;
        retry = Math.max(retry, gate * p * visit(i + 1, spent | bit));
      }
      const result = p * visit(i + 1, spent) + (1 - p) * retry;
      memo.set(key, result);
      return result;
    }
    return visit(0, 0);
  }
  return {
    hasSkillOption: rolls.some((r) => r.options.some((o) => o !== "team")),
    skills: solve(false),
    all: solve(true),
    team,
    names: [...names],
  };
}

type Face = (typeof BLOCK_DIE_FACES)[number];
type Outcome = { success: number; risk: number };

// Enumerate at most 216 equally likely hands. Prioritize staying upright,
// then knocking down the opponent. Keep a safe push over a risky retry.
export function blockRerolls(
  player: Player,
  blitz: boolean,
  dice: number,
  own: boolean,
  outcome: (face: Face) => number,
) {
  const pro =
    hasSkill(player, "pro") && !player.usedRerollSkills?.includes("pro");
  const brawler = !blitz && hasSkill(player, "brawler");
  if (!pro && !brawler) return;
  const faces = BLOCK_DIE_FACES;
  const score = (hand: Face[]): Outcome => {
    const rank = (own ? Math.max : Math.min)(...hand.map(outcome));
    return { success: Number(rank === 1), risk: Number(rank === -1) };
  };
  let success = 0,
    risk = 0;
  function enumerate(hand: Face[]) {
    if (hand.length < dice) {
      for (const face of faces) enumerate([...hand, face]);
      return;
    }
    const original = score(hand);
    let best = original;
    if (!original.success)
      hand.forEach((face, i) => {
        const gate = brawler && face === "BOTH_DOWN" ? 1 : pro ? 4 / 6 : 0;
        if (!gate) return;
        const next = { success: 0, risk: original.risk * (1 - gate) };
        for (const replacement of faces) {
          const result = score(hand.map((f, j) => (i === j ? replacement : f)));
          next.risk += (gate * result.risk) / 6;
          next.success += (gate * result.success) / 6;
        }
        if (
          next.risk < best.risk ||
          (next.risk === best.risk && next.success > best.success)
        )
          best = next;
      });
    success += best.success;
    risk += best.risk;
  }
  enumerate([]);
  return {
    success: success / 6 ** dice,
    risk: risk / 6 ** dice,
    names: [...(brawler ? ["Bagarreur"] : []), ...(pro ? ["Pro 3+"] : [])],
  };
}
