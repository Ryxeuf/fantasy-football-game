import { it, expect } from "vitest";
import { timeline, ROLL_MS } from "./match-timeline";

const step = {
  id: "s",
  commandRevision: 4,
  title: "Armure",
  actor: "A",
  skin: "nuffle",
  dice: [
    { value: 3, sides: 6 },
    { value: 4, sides: 6 },
  ],
  result: "7",
};
const frame = {
  label: "Blocage",
  commandRevision: 4,
  players: [],
  notes: ["Plaqué"],
};

it("keeps a simultaneous pool intact and hides outcomes until all throws have settled", () => {
  const track = timeline(frame, [
    { ...step, commandRevision: 3 },
    step,
    { ...step, id: "b" },
  ]);
  expect(track.cues.filter((c) => c.sound === "dice-roll")).toHaveLength(2);
  expect(track.sample(0).roll?.dice).toHaveLength(2);
  expect(track.sample(ROLL_MS - 1).settled).toBe(false);
  expect(track.sample(ROLL_MS).settled).toBe(true);
  expect(track.sample(1700).roll?.id).toBe("b");
  expect(track.sample(1700).reveal).toBe(false);
  expect(track.sample(track.duration)).toMatchObject({
    progress: 1,
    reveal: true,
  });
});

it("reaches the square before the check and keeps the outcome pending", () => {
  const track = timeline({ ...frame, label: "Déplacement" }, [step]);
  expect(track.sample(100).roll).toBeUndefined();
  expect(track.sample(410)).toMatchObject({
    arrived: 1,
    progress: 0,
    roll: step,
    reveal: false,
  });
  expect(
    timeline({ ...frame, commandRevision: undefined }, [step]).sample(0).roll,
  ).toBeUndefined();
});

it("shows the impact before armour and waits for injury before announcing the outcome", () => {
  const track = timeline(frame, [
    { ...step, consequence: true },
    { ...step, id: "injury", consequence: true },
  ]);
  expect(track.sample(500).roll).toBeUndefined();
  expect(track.sample(1500).roll?.id).toBe("s");
  expect(track.sample(3300).roll?.id).toBe("injury");
  expect(track.sample(3300).reveal).toBe(false);
  expect(track.sample(track.duration).reveal).toBe(true);
});
