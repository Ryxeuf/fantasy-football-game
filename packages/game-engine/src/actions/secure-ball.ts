import type { GameState, Player, Position } from '../core/types';
import { getGfiCap } from '../core/game-state';
import { hasSkill } from '../skills/skill-effects';

const distance = (a: Position, b: Position) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// A declaration is committed with the first step, never by opening the picker.
export function canSecureBall(state: GameState, player: Player, first?: Position): boolean {
  const ball = state.ball;
  if (
    !ball ||
    state.ruleset === 'season_2' ||
    state.secureBallUsed ||
    state.secureBallPlayerId ||
    player.team !== state.currentPlayer ||
    state.playerActions?.[player.id] ||
    player.state === 'stunned' ||
    hasSkill(player, 'no-hands') ||
    /(?:^|[_-])(ogre|troll|treeman|homme_arbre|minotaure?|rat_ogre|yhetee|yeti|kroxigor|bloodspawn|rejeton_sanglant|big_guy|giant)(?:$|[_-])/i.test(
      (player.position ?? '').replace(/^ogre_/, '')
    ) ||
    (Array.isArray(player.skills) &&
      player.skills.some(s =>
        /^(bone-head|really-stupid|unchannelled-fury|take-root|big-guy)$/.test(s)
      )) ||
    state.players.some(
      p =>
        p.hasBall ||
        (p.team !== player.team &&
          p.pos.x >= 0 &&
          p.pos.y >= 0 &&
          !p.stunned &&
          (!p.state || p.state === 'active') &&
          !state.hypnotizedPlayers?.includes(p.id) &&
          distance(p.pos, ball) <= 2)
    )
  )
    return false;

  const budget =
    (player.stunned && !hasSkill(player, 'jump-up') ? Math.max(0, player.pm - 3) : player.pm) +
    getGfiCap(state, player) -
    (player.gfiUsed ?? 0);
  const start = first ?? player.pos;
  const cost = first ? 1 : 0;
  if (distance(start, ball) + cost > budget) return false;
  const seen = new Set(state.players.map(p => p.pos.x + ',' + p.pos.y));
  const queue = [{ ...start, cost }];
  for (const pos of queue) {
    if (!distance(pos, ball)) return true;
    if (pos.cost >= budget) continue;
    for (let x = pos.x - 1; x <= pos.x + 1; x++) {
      for (let y = pos.y - 1; y <= pos.y + 1; y++) {
        const key = x + ',' + y;
        if (x < 0 || y < 0 || x >= state.width || y >= state.height || seen.has(key)) continue;
        seen.add(key);
        queue.push({ x, y, cost: pos.cost + 1 });
      }
    }
  }
  return false;
}
