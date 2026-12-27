import type { GameState, Player, Position } from "../core/types";
import { getGfiCap } from "../core/game-state";
import { calculateDodgeTarget, calculatePickupTarget } from "../utils/dice";
import {
  getDodgeSkillModifiers,
  getPickupSkillModifiers,
} from "../skills/skill-bridge";
import {
  calculateDodgeModifiers,
  calculatePickupModifiers,
  requiresDodgeRoll,
  inBounds,
  samePos,
} from "./movement";
import { isInOpponentEndzone } from "./ball";
import { getWeatherModifiers } from "./weather-effects";
import {
  searchRoutes,
  squareKey,
  type Route,
  type RouteRoll,
} from "./route-search";

export function movementRoutes(
  state: GameState,
  player: Player,
  legal: Position[],
  mode: "safe" | "short" | "manual",
  prefix?: Route,
  reserveBlock = false,
) {
  const occupied = new Set(state.players.map((p) => squareKey(p.pos)));
  const first = new Set(legal.map(squareKey));
  const cap = reserveBlock
    ? Math.max(0, player.pm - 1)
    : player.pm + Math.max(0, getGfiCap(state, player) - (player.gfiUsed ?? 0));
  const manual = mode === "manual";
  const rush = 2 - getWeatherModifiers(state.weatherCondition).gfiModifier;
  const ball = !state.players.some((p) => p.hasBall) ? state.ball : undefined;
  const pickup = (p: Position) => !!ball && samePos(ball, p);
  return searchRoutes(
    player.pos,
    manual ? Math.min(cap, (prefix?.steps.length ?? 0) + 1) : cap,
    mode === "short",
    (from, to, d) => {
      if (
        !inBounds(state, to) ||
        occupied.has(squareKey(to)) ||
        (d === 1 && !first.has(squareKey(to)))
      )
        return null;
      const rolls: RouteRoll[] = [];
      if (requiresDodgeRoll(state, from, to, player.team)) {
        const mod =
          calculateDodgeModifiers(state, from, to, player.team) +
          getDodgeSkillModifiers(state, player, from);
        rolls.push({
          kind: "Esquive",
          target: calculateDodgeTarget(player, mod),
        });
      }
      if (d > player.pm) rolls.push({ kind: "Sprint", target: rush });
      if (pickup(to)) {
        const mod =
          calculatePickupModifiers(state, to, player.team) +
          getPickupSkillModifiers(state, player);
        rolls.push({
          kind: "Ramassage",
          target: calculatePickupTarget(player, mod),
        });
      }
      return rolls;
    },
    (pos) =>
      pickup(pos) ||
      (!!player.hasBall && isInOpponentEndzone(state, { ...player, pos })),
    manual ? prefix : undefined,
  );
}
