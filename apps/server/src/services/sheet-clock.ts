import { z } from "zod";
import {
  clockLeft,
  type SheetClock,
  type ClockCounts,
  type ClockSide,
} from "@bb/shared-types";

const side = z.enum(["home", "away"]);
const revision = z.number().int().nonnegative();
export const clockCommand = z.discriminatedUnion("action", [
  z.object({
    revision,
    action: z.literal("start"),
    mode: z.enum(["off", "turn", "bank"]),
    seconds: z.number().int().min(1).max(14400),
    first: side,
  }),
  z.object({ revision, action: z.literal("pause") }),
  z.object({ revision, action: z.literal("resume") }),
  z.object({ revision, action: z.literal("next") }),
  z.object({ revision, action: z.literal("use"), side }),
  z.object({
    revision,
    action: z.literal("correct"),
    side,
    field: z.enum(["rerolls", "seconds", "turn", "active"]),
    value: z.number().int().min(0).max(14400),
  }),
]);
export type ClockCommand = z.infer<typeof clockCommand>;
export class ClockConflict extends Error {}
const opposite = (s: ClockSide) => (s === "home" ? "away" : "home");
function requireState(ok: unknown): asserts ok {
  if (!ok)
    throw new ClockConflict(
      "Action impossible ou horloge déjà modifiée. Vérifiez la feuille synchronisée.",
    );
}
export function advanceClock(
  previous: SheetClock | null,
  cmd: ClockCommand,
  now: number,
  actor: ClockSide | "commissioner",
  defaults?: { limit: number; initial: ClockCounts },
): SheetClock {
  requireState((previous?.revision ?? 0) === cmd.revision);
  if (cmd.action === "start") {
    requireState(!previous && defaults);
    const duration = cmd.seconds * 1000;
    return {
      ...defaults,
      revision: 1,
      mode: cmd.mode,
      duration,
      half: 1,
      turn: 1,
      first: cmd.first,
      active: cmd.first,
      remaining: { home: duration, away: duration },
      startedAt: cmd.mode === "off" ? null : now,
      rerolls: { ...defaults.initial },
      finished: false,
      corrections: [],
    };
  }
  requireState(previous);
  const c = structuredClone(previous);
  c.revision++;
  const running = c.startedAt !== null;
  if (running) {
    c.remaining[c.active] = clockLeft(c, c.active, now);
    c.startedAt = now;
  }
  if (cmd.action === "correct") {
    const { side, field, value } = cmd;
    const before =
      field === "seconds"
        ? c.remaining[side] / 1000
        : field === "rerolls"
          ? c.rerolls[side]
          : c[field];
    if (field === "seconds") {
      requireState(c.mode !== "off" && value * 1000 <= c.duration);
      c.remaining[side] = value * 1000;
    }
    if (field === "rerolls") {
      requireState(value <= 16);
      c.rerolls[side] = value;
    }
    if (field === "turn") {
      requireState(value >= 1 && value <= c.limit);
      c.turn = value;
      c.finished = false;
    }
    if (field === "active") {
      c.active = side;
      c.finished = false;
    }
    c.corrections.push({
      at: now,
      by: actor,
      before: field + " " + side + " " + before,
      after: String(field === "active" ? side : value),
    });
    return c;
  }
  requireState(!c.finished);
  switch (cmd.action) {
    case "pause":
      requireState(running);
      c.startedAt = null;
      break;
    case "resume":
      requireState(!running && c.mode !== "off");
      c.startedAt = now;
      break;
    case "use":
      requireState(c.rerolls[cmd.side] > 0);
      c.rerolls[cmd.side]--;
      break;
    case "next": {
      if (c.active !== c.first && c.turn === c.limit) {
        c.startedAt = null;
        if (c.half === 2) {
          c.finished = true;
          break;
        }
        c.half = 2;
        c.turn = 1;
        c.first = opposite(c.first);
        c.active = c.first;
        c.rerolls = { ...c.initial };
      } else {
        if (c.active !== c.first) c.turn++;
        c.active = opposite(c.active);
      }
      if (c.mode === "turn") c.remaining[c.active] = c.duration;
    }
  }
  return c;
}
