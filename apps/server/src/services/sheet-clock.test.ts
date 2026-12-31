import { it, expect } from "vitest";
import { advanceClock, clockCommand } from "./sheet-clock";
import { clockLeft } from "@bb/shared-types";
const start = (mode: "turn" | "bank" | "off" = "turn") =>
  advanceClock(
    null,
    { action: "start", first: "home", mode, seconds: 60, revision: 0 },
    1000,
    "home",
    { limit: 6, initial: { home: 2, away: 1 } },
  );
it("conserve la réserve après pause, rechargement et passage de main", () => {
  const paused = advanceClock(
    start("bank"),
    { revision: 1, action: "pause" },
    11000,
    "away",
  );
  expect(clockLeft(paused, "home", 50000)).toBe(50000);
  const running = advanceClock(
    JSON.parse(JSON.stringify(paused)),
    { revision: 2, action: "resume" },
    51000,
    "home",
  );
  const away = advanceClock(
    running,
    { revision: 3, action: "next" },
    52000,
    "home",
  );
  expect(away.remaining.home).toBe(49000);
  expect(clockLeft(away, "away", 120000)).toBe(0);
  expect(away.finished).toBe(false);
  const back = advanceClock(
    away,
    { revision: 4, action: "next" },
    120000,
    "away",
  );
  expect(back.remaining.home).toBe(49000);
  expect(back.turn).toBe(2);
});
it("refuse les doublons et les relances épuisées", () => {
  const cmd = { action: "use", side: "away", revision: 1 } as const;
  const used = advanceClock(start(), cmd, 2000, "home");
  expect(() => advanceClock(used, cmd, 3000, "away")).toThrow();
  expect(() =>
    advanceClock(used, { ...cmd, revision: 2 }, 3000, "away"),
  ).toThrow();
  const corrected = advanceClock(
    used,
    {
      action: "correct",
      revision: 2,
      side: "away",
      field: "rerolls",
      value: 1,
    },
    3000,
    "commissioner",
  );
  expect(corrected.corrections[0]).toMatchObject({
    at: 3000,
    by: "commissioner",
  });
  expect(() =>
    advanceClock(
      corrected,
      { action: "correct", revision: 3, side: "away", field: "turn", value: 7 },
      4000,
      "home",
    ),
  ).toThrow();
});
it("réinitialise le chrono par tour et les relances à la mi-temps Sevens", () => {
  let c = advanceClock(
    start(),
    { revision: 1, action: "use", side: "home" },
    2000,
    "home",
  );
  for (let i = 1; i <= 24; i++) {
    c = advanceClock(
      c,
      { revision: c.revision, action: "next" },
      2000 + i * 1000,
      "away",
    );
    if (i === 2) expect(c.remaining.home).toBe(60000);
    if (i === 12)
      expect(c).toMatchObject({
        half: 2,
        turn: 1,
        active: "away",
        startedAt: null,
        rerolls: { home: 2, away: 1 },
      });
  }
  expect(c.finished).toBe(true);
  expect(() =>
    advanceClock(c, { revision: c.revision, action: "next" }, 50000, "home"),
  ).toThrow();
});
it("autorise les compteurs seuls et borne les durées", () => {
  expect(start("off").startedAt).toBeNull();
  expect(
    clockCommand.safeParse({
      revision: 0,
      action: "start",
      mode: "bank",
      first: "away",
      seconds: -1,
    }).success,
  ).toBe(false);
});
