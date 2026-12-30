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
  const budget = player.pm + Math.max(0, getGfiCap(state, player) - (player.gfiUsed ?? 0));
  const cap = Math.max(0, budget - (reserveBlock ? 1 : 0));
  const manual = mode === "manual";
  const rush = 2 - getWeatherModifiers(state.weatherCondition).gfiModifier;
  const ball = !state.players.some((p) => p.hasBall) ? state.ball : undefined;
  const pickup = (p: Position) => !!ball && samePos(ball, p);
  // Only extend past a pickup explicitly plotted by the coach. Securing
  // the ball ends the activation, and scoring always ends the route.
  const carrying = player.hasBall || (!state.secureBallPlayerId && prefix?.steps.some(pickup));
  // Within a single board snapshot, leaving a marked square has the same
  // skill modifiers in all eight directions. Arrival penalties depend on
  // the destination only. Never share these caches across game revisions.
  const leaving = new Map<string, number | null>();
  const arriving = new Map<string, number>();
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
      const fromKey = squareKey(from);
      let skill = leaving.get(fromKey);
      if (skill === undefined) {
        skill = requiresDodgeRoll(state, from, to, player.team)
          ? getDodgeSkillModifiers(state, player, from)
          : null;
        leaving.set(fromKey, skill);
      }
      if (skill !== null) {
        const toKey = squareKey(to);
        let penalty = arriving.get(toKey);
        if (penalty === undefined) {
          penalty = calculateDodgeModifiers(state, from, to, player.team);
          arriving.set(toKey, penalty);
        }
        const mod = penalty + skill;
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
          target: state.secureBallPlayerId === player.id ? 2 : calculatePickupTarget(player, mod),
        });
      }
      return rolls;
    },
    (pos) =>
      (!carrying && pickup(pos)) ||
      (!!carrying && isInOpponentEndzone(state, { ...player, hasBall: true, pos })),
    prefix,
  );
}
