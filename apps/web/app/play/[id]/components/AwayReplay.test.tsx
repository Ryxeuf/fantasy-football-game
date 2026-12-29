import { replayPose } from "./replay-pose";
import { expect, it, vi } from "vitest";
import { act, fireEvent, render, within } from "@testing-library/react";
import { AwayReplay } from "./AwayReplay";

it("replays outcomes locally, pauses, accelerates and closes", () => {
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(Date.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  const dismiss = vi.fn();
  const frames = ["Avant", "Blocage", "Fin"].map(label => ({ label, notes: [label], players: [] }));
  const view = render(<AwayReplay recap={{ revision: 3, frames }} dismiss={dismiss} />);
  const ui = within(view.container);
  try {
    expect(ui.queryByRole("dialog")).toBeNull();
    fireEvent.click(ui.getByText("Revoir les actions adverses"));
    fireEvent.click(ui.getByText("Pause"));
    act(() => vi.advanceTimersByTime(5000));
    expect(ui.getByText("Avant")).toBeTruthy();
    fireEvent.click(ui.getByText("×4"));
    fireEvent.click(ui.getByText("Lecture"));
    act(() => vi.advanceTimersByTime(420));
    expect(ui.getByText("Blocage")).toBeTruthy();
    fireEvent.change(ui.getByRole("slider"), { target: { value: "2" } });
    expect(ui.getByText("Fin")).toBeTruthy();
    fireEvent.click(ui.getByText("Fermer"));
    expect(dismiss).toHaveBeenCalledOnce();
  } finally { view.unmount(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); }
});


const a = { id: "a", n: 1, team: "A", x: 4, y: 3, down: false, carrier: false };
const b = { ...a, id: "b", team: "B", x: 5 };
const before = { players: [a,b], label: "", notes: [] };

it("animates contact before the push and fall, including chain displacement", () => {
  const c = { ...b, id: "c", x: 6 };
  const start = { ...before, players: [a,b,c] };
  const end = { ...before, players: [a,{ ...b, x: 6, down: true },{ ...c, x: 7 }],
    contact: { attacker: "a", target: "b" } };
  const hit = replayPose(start, end, .26);
  expect(hit.pulse).toBeGreaterThan(0);
  expect(hit.players[0].x).toBeGreaterThan(4);
  expect(hit.players[1].x).toBe(5);
  const mid = replayPose(start, end, .6);
  expect(mid.fall.b).toBeGreaterThan(0);
  expect(mid.fall.b).toBeLessThan(1);
  expect(mid.players[2].x).toBeGreaterThan(6);
  expect(replayPose(start, end, 1).players).toEqual(end.players);
  expect(b.down).toBe(false);
});

it("shows only one ball through a pass and follows its carrier on a run", () => {
  const start = { ...before, players: [{ ...a, carrier: true },b] };
  const end = { ...before, players: [a,{ ...b, y: 10, carrier: true }] };
  const mid = replayPose(start, end, .5);
  expect(mid.ball?.y).toBeCloseTo(6.5);
  expect(mid.players.some(p => p.carrier)).toBe(false);
  expect(replayPose(start, end, 1).players[1].carrier).toBe(true);
  expect(replayPose(start, { ...start, players: [{ ...a, carrier: true, x: 3 }] }, .5).ball).toBeUndefined();
});

it("keeps a removed player on the pitch long enough to show the impact", () => {
  const end = { ...before, players: [a], contact: { attacker: "a", target: "b" } };
  expect(replayPose(before, end, .6).players[1].down).toBe(true);
  expect(replayPose(before, end, 1).players).toEqual([a]);
});

const playSound = vi.hoisted(() => vi.fn());
vi.mock("../hooks/sound-manager", () => ({ getSoundManager: () => ({ play: playSound }) }));

it("synchronise le son, les deux dés et le commentaire sans rejouer le son à la reprise", () => {
  playSound.mockClear();
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(Date.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  const frames = [
    { label: "Avant", notes: [], players: [] },
    { label: "Test", commandRevision: 7, notes: ["Résultat confirmé"], players: [] },
  ];
  const dice = [{ sides: 6, value: 3 }, { sides: 6, value: 5 }];
  const steps = [{ id: "pair", commandRevision: 7, title: "Test", actor: "Coach", skin: "nuffle", result: "3 + 5 = 8", dice }];
  const view = render(<AwayReplay recap={{ revision: 7, frames }} steps={steps} dismiss={vi.fn()} />);
  const ui = within(view.container);
  try {
    fireEvent.click(ui.getByText("Revoir les actions adverses"));
    act(() => vi.advanceTimersByTime(1700));
    act(() => vi.advanceTimersByTime(160));
    expect(playSound.mock.calls).toEqual([["dice-roll", "classic"]]);
    fireEvent.click(ui.getByText("Pause"));
    act(() => vi.advanceTimersByTime(5000));
    expect(ui.queryByText("Résultat confirmé")).toBeNull();
    fireEvent.click(ui.getByText("×2"));
    fireEvent.click(ui.getByText("Lecture"));
    act(() => vi.advanceTimersByTime(460));
    expect(ui.getByText(/3 \+ 5 = 8/)).toBeTruthy();
    act(() => vi.advanceTimersByTime(750));
    expect(ui.getByText("Résultat confirmé")).toBeTruthy();
    expect(playSound).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});
