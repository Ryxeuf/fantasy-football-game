import type { Position } from "@bb/game-engine";

type Piece = Position & { id: string; n: number; team: string; down: boolean; carrier: boolean; stunned?: boolean; pm?: number };
type Frame = {
  commandRevision?: number;
  noteTypes?: import("@bb/game-engine").GameLogEntry["type"][];
  label: string;
  notes: string[];
  players: Piece[];
  ball?: Position;
  contact?: { attacker: string; target: string };
};
export type Recap = { revision: number; frames: Frame[] };

function ease(value: number) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
function blend(a: Position, b: Position, t: number) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// Sample absolute time so pause, seek and speed changes never apply a move twice.
export function replayPose(from: Frame, to: Frame, t: number, arrival?: number) {
  const old = new Map(from.players.map(p => [p.id, p]));
  const attacker = old.get(to.contact?.attacker ?? "");
  const target = old.get(to.contact?.target ?? "");
  const impact = attacker && target && Math.max(Math.abs(attacker.x-target.x), Math.abs(attacker.y-target.y)) === 1
    ? target : undefined;
  const pulse = impact && t > .18 && t < .55 ? Math.sin(Math.PI * (t - .18) / .37) : 0;
  const progress = impact ? ease((t - .29) / .5) : ease(arrival ?? t / .78);
  const fall: Record<string, number> = {};
  const before = from.players.find(p => p.carrier);
  const after = to.players.find(p => p.carrier);
  const source = before ?? from.ball;
  const destination = after ?? to.ball;
  const flight = (source && destination && before?.id !== after?.id) ||
    (source && destination && !before && !after && (source.x !== destination.x || source.y !== destination.y));
  const arc = ease((t - .12) / .76);
  let ball = to.ball;
  if (flight && source && destination && arc < 1) {
    ball = blend(source, destination, arc);
    const distance = Math.hypot(source.x - destination.x, source.y - destination.y);
    ball.x = Math.max(0, ball.x - Math.min(1.7, distance * .18) * 4 * arc * (1 - arc));
  }
  // Keep a removed victim visible until the knockdown finishes.
  const exiting = t < .9 ? from.players.filter(p => !to.players.some(q => q.id === p.id))
    .map(p => ({ ...p, down: true, carrier: false })) : [];
  const players = [...to.players, ...exiting].map(p => {
    const start = old.get(p.id) ?? p;
    let pos = blend(start, p, progress);
    if (impact && start === attacker && t < .55) {
      const lunge = .38 * Math.sin(Math.PI * ease(t / .55));
      pos = blend(pos, impact, lunge);
    }
    if (p.down && !start.down) fall[p.id] = ease((t - .43) / .47);
    return { ...p, ...pos, carrier: p.carrier && (!flight || arc === 1), down: p.down && fall[p.id] !== 0 };
  });
  return { players, ball, fall, impact, pulse };
}
