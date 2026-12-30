import {
  standardPushDirections,
  pushSkillOptions,
  hasFrenzy,
  isFendActiveForFollowUp,
  type GameState,
  type Position,
  type Player,
} from "@bb/game-engine";

export type Arrow = {
  from: Position;
  to: Position;
  kind: "push" | "out" | "follow" | "choice" | "stay";
};
export type Projection = { arrows: Arrow[]; notes: string[] };
type Option = { id: string; position?: Position };
const at = (p: Position) => "(" + (p.x + 1) + ", " + (p.y + 1) + ")";
const add = (p: Position, d: Position) => ({ x: p.x + d.x, y: p.y + d.y });

export function projectPush(
  state: GameState,
  rule: string,
  option: Option,
): Projection | undefined {
  const arrows: Arrow[] = [];
  const notes: string[] = [];
  const outside = (p: Position) =>
    p.x < 0 || p.y < 0 || p.x >= state.width || p.y >= state.height;
  const find = (id: string) => state.players.find((p) => p.id === id);
  const follow = state.pendingFollowUpChoice;
  if (rule === "follow-up" && follow) {
    const a = find(follow.attackerId);
    if (!a || !["follow", "stay"].includes(option.id)) return;
    const stay = option.id === "stay";
    const to = stay ? a.pos : follow.targetOldPosition;
    arrows.push({ from: a.pos, to, kind: stay ? "stay" : "follow" });
    if (outside(follow.targetNewPosition)) {
      arrows.push({
        from: follow.targetOldPosition,
        to: follow.targetNewPosition,
        kind: "out",
      });
      notes.push("Cible dans le public");
    }
    notes.push(a.name + (stay ? " reste en " : " poursuit en ") + at(to));
    return { arrows, notes };
  }
  const first = state.pendingPushChoice;
  const ids =
    rule === "push-direction" && first
      ? [first.attackerId, first.targetId]
      : state.pushPreviewIds;
  if (
    !ids ||
    ids.length < 2 ||
    !option.position ||
    !["push-direction", "chain-push-direction", "push-skill"].includes(rule)
  )
    return;
  const [attacker, ...victims] = ids.map(find);
  const initial = victims[0];
  if (!attacker || !initial) return;
  const seen = new Set(ids);
  function move(player: Player, to: Position) {
    const out = outside(to);
    arrows.push({ from: player.pos, to, kind: out ? "out" : "push" });
    notes.push(player.name + " → " + (out ? "public" : at(to)));
  }
  for (let i = 0; i < victims.length; i++) {
    const player = victims[i];
    if (!player) return;
    move(player, victims[i + 1]?.pos ?? option.position);
  }
  let pusher = victims[victims.length - 1]!;
  let dest = option.position;
  while (!outside(dest)) {
    const next = state.players.find(
      (p) => p.pos.x === dest.x && p.pos.y === dest.y,
    );
    if (!next) break;
    if (seen.has(next.id)) return;
    const { standFirm, sidestepSquares } = pushSkillOptions(state, next);
    const options = standardPushDirections(state, pusher, next, seen).map((d) =>
      add(next.pos, d),
    );
    if (standFirm || sidestepSquares.length || options.length !== 1) {
      notes.push(
        next.name +
          " · " +
          (standFirm
            ? "Stabilité possible"
            : sidestepSquares.length
              ? "Glissade contrôlée possible"
              : options.length
                ? "recul à choisir"
                : "chaîne bloquée"),
      );
      if (!standFirm && !sidestepSquares.length)
        for (const to of options)
          arrows.push({ from: next.pos, to, kind: "choice" });
      if (!options.length && !sidestepSquares.length)
        return { arrows: [], notes: ["Chaîne bloquée"] };
      break;
    }
    dest = options[0];
    move(next, dest);
    seen.add(next.id);
    pusher = next;
  }
  arrows.push({ from: attacker.pos, to: initial.pos, kind: "follow" });
  const fend =
    !state.hypnotizedPlayers?.includes(initial.id) &&
    isFendActiveForFollowUp(state, attacker, initial);
  notes.push(
    (hasFrenzy(attacker) ? "Frénésie · poursuite" : "Si poursuite") +
      " → " +
      at(initial.pos) +
      (fend ? " (Parade possible)" : ""),
  );
  return { arrows, notes };
}
