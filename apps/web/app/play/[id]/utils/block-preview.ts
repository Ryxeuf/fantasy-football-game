import { blockRerolls } from "./reroll-forecast";
import {
  standardPushDirections,
  calculateOffensiveAssists,
  calculateDefensiveAssists,
  calculateBlockDiceCount,
  getBlockDiceChooser,
  type ExtendedGameState,
  type Move,
  type Player,
  type Position,
  BLOCK_DIE_FACES,
  collectModifiers,
  hasSkill,
  checkBlockNegatesBothDown,
  checkDodgeNegatesStumble,
  checkWrestleOnBothDown,
  shouldConvertBothDownToPushBack,
  isJuggernautActiveForBlock,
} from "@bb/game-engine";

export function blockPreview(state: ExtendedGameState, move?: Move) {
  return blockForecast(state, move)?.summary;
}

export function blockForecast(
  state: ExtendedGameState,
  move?: Move,
  approach?: Position,
) {
  if (move?.type !== "BLOCK" && move?.type !== "BLITZ") return;
  const blitz =
    !!approach ||
    move.type === "BLITZ" ||
    state.declaredBlitzId === move.playerId ||
    state.playerActions?.[move.playerId] === "MOVE";
  const end = approach ?? (move.type === "BLITZ" ? move.to : undefined);
  if (blitz)
    state = {
      ...state,
      playerActions: { ...state.playerActions, [move.playerId]: "BLITZ" },
      players: end
        ? state.players.map((p) =>
            p.id === move.playerId ? { ...p, pos: end } : p,
          )
        : state.players,
    };
  const attacker = state.players.find((p) => p.id === move.playerId);
  const target = state.players.find((p) => p.id === move.targetId);
  if (!attacker || !target || attacker.team === target.team) return;
  if (
    attacker.pos.x < 0 ||
    target.pos.x < 0 ||
    Math.max(
      Math.abs(attacker.pos.x - target.pos.x),
      Math.abs(attacker.pos.y - target.pos.y),
    ) !== 1
  )
    return;

  const marked: Player[] = [];
  const offensive: Player[] = [],
    defensive: Player[] = [];
  const fans =
    !blitz &&
    state.cheeringFansAssist?.[attacker.team === "A" ? "teamA" : "teamB"]
      ? 1
      : 0;
  const offense =
    calculateOffensiveAssists(
      state,
      attacker,
      target,
      (p) => offensive.push(p),
      (p) => marked.push(p),
    ) + fans;
  const defense = calculateDefensiveAssists(
    state,
    attacker,
    target,
    (p) => defensive.push(p),
    (p) => marked.push(p),
  );
  const bonus =
    move.type === "BLITZ"
      ? 0
      : (collectModifiers(attacker, "on-block-attacker", {
          state,
          opponent: target,
          isBlitz: blitz,
        }).strengthModifier ?? 0);
  const attack = attacker.st + offense + bonus;
  const defend = target.st + defense;
  const jug = isJuggernautActiveForBlock(state, attacker);
  const push = shouldConvertBothDownToPushBack(state, attacker);
  const wrestle =
    checkWrestleOnBothDown(attacker, state) ||
    (!jug && checkWrestleOnBothDown(target, state));
  const falls =
    !push && (wrestle || !checkBlockNegatesBothDown(attacker, state));
  const drops = !push && (wrestle || !checkBlockNegatesBothDown(target, state));
  const dodge = checkDodgeNegatesStumble(target, attacker, state);
  // A clean knockdown leaves the attacker standing. The chooser favours
  // a clean knockdown, then safety (the defender reverses both priorities).
  function outcome(face: (typeof BLOCK_DIE_FACES)[number]) {
    if (face === "PLAYER_DOWN" || (face === "BOTH_DOWN" && falls)) return -1;
    if (
      face === "POW" ||
      (face === "STUMBLE" && !dodge) ||
      (face === "BOTH_DOWN" && drops)
    )
      return 1;
    return 0;
  }
  const good = BLOCK_DIE_FACES.filter((face) => outcome(face) === 1).length / 6;
  const bad = BLOCK_DIE_FACES.filter((face) => outcome(face) === -1).length / 6;
  const distribution = (strength: number) => {
    const dice = calculateBlockDiceCount(strength, defend);
    const own = getBlockDiceChooser(strength, defend) === "attacker";
    return {
      retry:
        state.ruleset === "season_2" || move?.type === "BLITZ"
          ? undefined
          : blockRerolls(attacker, blitz, dice, own, outcome),
      label:
        dice === 1
          ? "1 dé"
          : dice + " dés · " + (own ? "Tu choisis" : "L’adversaire choisit"),
      success: own ? 1 - (1 - good) ** dice : good ** dice,
      risk: own ? bad ** dice : 1 - (1 - bad) ** dice,
    };
  };
  const base = distribution(attack);
  const test =
    attack < defend && move.type !== "BLITZ" && hasSkill(attacker, "dauntless");
  const chance = test
    ? Math.min(6, Math.max(0, 7 + attacker.st - target.st)) / 6
    : 0;
  const boosted = test ? distribution(target.st + attack - attacker.st) : base;
  const summary = `Force ${attacker.st} (+${offense}${bonus ? " " + (bonus > 0 ? "+" : "") + bonus : ""}) contre ${target.st} (+${defense}) · ${base.label}`;
  return {
    summary,
    retry:
      base.retry && boosted.retry
        ? {
            names: base.retry.names,
            success:
              base.retry.success * (1 - chance) +
              boosted.retry.success * chance,
            risk: base.retry.risk * (1 - chance) + boosted.retry.risk * chance,
          }
        : undefined,
    marked,
    pushes: standardPushDirections(state, attacker, target).map((dir) => {
      const x = target.pos.x + dir.x,
        y = target.pos.y + dir.y;
      return {
        x,
        y,
        crowd: x < 0 || y < 0 || x >= state.width || y >= state.height,
        chain: state.players.some(
          (p) => p.pos.x === x && p.pos.y === y && x >= 0 && y >= 0,
        ),
      };
    }),
    attacker,
    target,
    blitz,
    offensive,
    defensive,
    fans,
    attack,
    defend,
    success: base.success * (1 - chance) + boosted.success * chance,
    risk: base.risk * (1 - chance) + boosted.risk * chance,
    dauntless: test ? { chance, label: boosted.label } : undefined,
    tackle: hasSkill(target, "dodge") && hasSkill(attacker, "tackle") && !dodge,
  };
}
