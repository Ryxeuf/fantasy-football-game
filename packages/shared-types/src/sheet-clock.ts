export type ClockSide = "home" | "away";
export type ClockCounts = Record<ClockSide, number>;
export type SheetClock = {
  revision: number;
  mode: "off" | "turn" | "bank";
  duration: number;
  limit: number;
  half: 1 | 2;
  turn: number;
  first: ClockSide;
  active: ClockSide;
  startedAt: number | null;
  remaining: ClockCounts;
  initial: ClockCounts;
  rerolls: ClockCounts;
  finished: boolean;
  corrections: {
    at: number;
    by: ClockSide | "commissioner";
    before: string;
    after: string;
  }[];
};
export type SheetClockView = {
  clock: SheetClock | null;
  now: number;
  editable: boolean;
};
export function clockLeft(c: SheetClock, side: ClockSide, now: number) {
  const elapsed =
    c.startedAt !== null && c.active === side
      ? Math.max(0, now - c.startedAt)
      : 0;
  return Math.max(0, c.remaining[side] - elapsed);
}
