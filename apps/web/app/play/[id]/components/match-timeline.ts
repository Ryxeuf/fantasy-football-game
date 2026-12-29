import type { ExtendedGameState } from "@bb/game-engine";
import { getSoundManager, type SoundEffect } from "../hooks/sound-manager";
import { mapLogEntryToSound } from "../hooks/useSoundEffects";
import type { Step } from "./RollTheatre";
import type { Recap } from "./replay-pose";

export const ROLL_MS = 850;
const SCENE_MS = ROLL_MS + 800;
type Frame = Recap["frames"][number];

export function playCue(
  sound: SoundEffect,
  pack?: ExtendedGameState["soundPack"],
) {
  if (pack !== "off" && !document.hidden)
    getSoundManager().play(sound, pack ?? "classic");
}

// One scene per recorded pool, not per face. The opening snapshot has no command.
export function timeline(frame: Frame, steps: Step[]) {
  const rolls =
    frame.commandRevision === undefined
      ? []
      : steps.filter(
          (s) => s.commandRevision === frame.commandRevision && s.dice.length,
        );
  const move = frame.label === "Déplacement";
  const lead = move && rolls.length ? 400 : 0;
  // Armour and injury rolls follow the impact. Keep the final pose
  // on screen while the consequences are revealed.
  const firstDamage = rolls.findIndex((r) => r.consequence);
  const split = firstDamage < 0 ? rolls.length : firstDamage;
  const resolve = lead + split * SCENE_MS;
  const aftermath = (rolls.length - split) * SCENE_MS;
  const action = move && frame.notes.length <= 1 && !rolls.length ? 590 : 1650;
  const duration = resolve + action + aftermath + (aftermath ? 1000 : 0);
  const impactEnd = resolve + action * 0.9;
  const cues: { at: number; sound: SoundEffect }[] = [];
  function cue(at: number, sound: SoundEffect) {
    if (!cues.some((c) => c.sound === sound && Math.abs(c.at - at) < 300))
      cues.push({ at, sound });
  }
  if (move) cue(lead || action * 0.72, "step");
  rolls.forEach((_, i) =>
    cue(lead + i * SCENE_MS + (i >= split ? action * 0.9 : 0), "dice-roll"),
  );
  if (frame.contact) cue(resolve + action * 0.3, "block-push");
  frame.notes.forEach((message, i) => {
    const sound = mapLogEntryToSound({
      type: frame.noteTypes?.[i] ?? "action",
      message,
    });
    if (sound && sound !== "step" && sound !== "dice-roll")
      cue(
        sound === "pass"
          ? resolve + action * 0.12
          : sound === "block-pow"
            ? resolve + action * 0.72
            : aftermath
              ? impactEnd + aftermath
              : resolve + action * 0.8,
        sound,
      );
  });
  return {
    duration,
    cues,
    sample(ms: number) {
      const time = ms - lead - (ms >= impactEnd ? action * 0.9 : 0);
      const roll =
        ms >= resolve && ms < impactEnd
          ? undefined
          : rolls[Math.floor(time / SCENE_MS)];
      return {
        roll,
        tick: Math.floor((time % SCENE_MS) / 90),
        settled: time % SCENE_MS >= ROLL_MS,
        arrived: lead > 0 ? Math.min(1, ms / lead) : undefined,
        progress: Math.max(0, Math.min(1, (ms - resolve) / action)),
        reveal:
          frame.commandRevision === undefined ||
          ms >= (aftermath ? impactEnd + aftermath : resolve + action * 0.3),
      };
    },
  };
}
