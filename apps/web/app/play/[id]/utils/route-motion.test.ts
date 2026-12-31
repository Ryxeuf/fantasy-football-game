import { afterEach, expect, it, vi } from "vitest";
import { routeMotion } from "./route-motion";

const origin = { x: 1, y: 2 };
const steps = [
  { x: 2, y: 2 },
  { x: 2, y: 3 },
  { x: 3, y: 4 },
];
function play(
  path: Parameters<typeof routeMotion>[2] = steps,
  initialRevision?: number,
  before?: Parameters<typeof routeMotion>[5],
) {
  let now = 0;
  let callback: FrameRequestCallback | undefined;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    callback = fn;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    callback = undefined;
  });
  const done = vi.fn();
  const motion = routeMotion("A", origin, path, done, initialRevision, before);
  const advance = (duration: number) => {
    for (let delay = duration; delay > 0; delay -= 5) {
      now += Math.min(delay, 5);
      const frame = callback;
      callback = undefined;
      frame?.(now);
    }
    return motion.getSnapshot();
  };
  return { advance, done, motion };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("part avant la réponse et ne coupe pas le virage même si la confirmation arrive tôt", () => {
  const { motion, advance, done } = play();
  const first = advance(80);
  expect(first.x).toBeGreaterThan(1);
  expect(first.x).toBeLessThan(2);
  expect(first.y).toBe(2);
  motion.finish(steps[2], 3);
  expect(advance(105)).toMatchObject(steps[0]);
  expect(advance(95).x).toBe(2);
  expect(advance(90)).toMatchObject(steps[1]);
  expect(advance(300)).toMatchObject(steps[2]);
  expect(done).toHaveBeenCalledOnce();
});

it("attend le résultat sur la première case risquée puis reprend sans rejouer le départ", () => {
  const { motion, advance, done } = play([
    { ...steps[0], rolls: [{ kind: "Esquive", target: 3 }] },
    ...steps.slice(1),
  ]);
  expect(advance(1200)).toMatchObject(steps[0]);
  expect(done).not.toHaveBeenCalled();
  motion.finish(steps[2]);
  expect(advance(60).y).toBeGreaterThan(2);
  expect(advance(600)).toMatchObject(steps[2]);
});
it("revient par le tracé au dernier pas validé après une interruption", () => {
  const { motion, advance } = play();
  advance(900);
  motion.finish(steps[0], 1);
  expect(advance(125).x).toBe(2);
  expect(advance(200)).toMatchObject(steps[0]);
});
it("annule une anticipation refusée même à mi-chemin", () => {
  const { motion, advance, done } = play();
  const p = advance(90);
  motion.finish();
  expect(advance(20).x).toBeLessThan(p.x);
  expect(advance(200)).toMatchObject(origin);
  expect(done).toHaveBeenCalledOnce();
});
it("corrige depuis la position visible et arrête les mises à jour au démontage", () => {
  const { motion, advance, done } = play();
  const p = advance(70);
  motion.finish({ x: 1, y: 1 });
  expect(motion.getSnapshot()).toEqual(p);
  expect(advance(300)).toMatchObject({ x: 1, y: 1 });
  expect(done).toHaveBeenCalledOnce();
  const other = play();
  other.motion.cancel();
  expect(other.advance(200)).toMatchObject(origin);
  expect(other.done).not.toHaveBeenCalled();
});

const risky = steps.map((step, i) => ({
  ...step,
  rolls: i < 2 ? [{ kind: "Esquive" as const, target: 3 }] : [],
}));
it("attend le serveur et chaque présentation de dé avant de poursuivre", () => {
  const { motion, advance, done } = play(risky, 12);
  expect(advance(800)).toMatchObject(steps[0]);
  expect(motion.atRoll()).toBeUndefined();
  motion.finish(steps[2], 3);
  expect(advance(500)).toMatchObject(steps[0]);
  motion.syncRolls(15, 13);
  expect(motion.atRoll()).toBe(13);
  expect(advance(500)).toMatchObject(steps[0]);
  motion.syncRolls(15, 14);
  expect(motion.atRoll()).toBeUndefined();
  expect(advance(500)).toMatchObject(steps[1]);
  expect(motion.atRoll()).toBe(14);
  expect(done).not.toHaveBeenCalled();
  motion.syncRolls(15);
  expect(advance(500)).toMatchObject(steps[2]);
  expect(done).toHaveBeenCalledOnce();
});
it("n'affiche pas un échec reçu tôt avant l'arrivée et ne dépasse jamais la case du jet", () => {
  const { motion, advance, done } = play(risky, 42);
  motion.finish(steps[0], 1);
  motion.syncRolls(43, 43);
  advance(50);
  expect(motion.atRoll()).toBeUndefined();
  expect(advance(500)).toMatchObject(steps[0]);
  expect(motion.atRoll()).toBe(43);
  motion.syncRolls(43);
  expect(advance(500)).toMatchObject(steps[0]);
  expect(done).toHaveBeenCalledOnce();
});

it.each([1, 3])("ne dévoile pas le ramassage avant le jet (trajet confirmé sur %i cases)", count => {
  const before = {
    players: [{ id: "A", pos: origin, hasBall: false }],
    ball: steps[0],
  } as unknown as import("@bb/game-engine").ExtendedGameState;
  const { motion, advance, done } = play([
    { ...steps[0], rolls: [{ kind: "Ramassage", target: 3 }] },
    ...steps.slice(1),
  ], 10, before);
  motion.finish(steps[count - 1], count);
  motion.syncRolls(10 + count, 11);
  advance(500);
  expect(motion.atRoll()).toBe(11);
  expect(motion.board()).toBe(before);
  motion.syncRolls(10 + count);
  advance(80);
  if (count === 1) {
    expect(done).toHaveBeenCalledOnce();
    expect(motion.board()).toBe(before);
  } else {
    expect(motion.board()?.players[0].hasBall).toBe(true);
    expect(motion.board()?.ball).toBeUndefined();
    expect(done).not.toHaveBeenCalled();
  }
  expect(before.players[0].hasBall).toBe(false);
});

it("réduit les animations sans franchir une décision en attente", () => {
  vi.stubGlobal("matchMedia", () => ({ matches:true }));
  const { motion, advance, done } = play(risky,12);
  expect(advance(5)).toMatchObject(steps[0]);
  motion.finish(steps[2],3);
  motion.syncRolls(15,13);
  expect(advance(30)).toMatchObject(steps[0]);
  expect(done).not.toHaveBeenCalled();
  motion.syncRolls(15);
  expect(advance(30)).toMatchObject(steps[2]);
  expect(done).toHaveBeenCalledOnce();
});
