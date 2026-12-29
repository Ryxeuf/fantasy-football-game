import { BLOCK_DIE_FACES } from "@bb/game-engine";
import {
  getDiceSkin,
  OUTCOME_BY_BLOCK_RESULT,
  SkinnedBlockFace,
  SkinnedNumberFace,
  SkinnedPipFace,
} from "@bb/ui";
import type { Step } from "./RollTheatre";

export function TimelineDie({
  step,
  index,
  tick,
  settled,
  size,
}: {
  step: Step;
  index: number;
  tick: number;
  settled: boolean;
  size: number;
}) {
  const { value, sides } = step.dice[index];
  const shown = settled ? value : ((tick + index * 2) % Math.max(1, sides)) + 1;
  const face = step.block ? BLOCK_DIE_FACES[shown - 1] : undefined;
  const props = {
    skin: getDiceSkin(step.skin),
    label: settled ? `D${sides} · ${value}` : `D${sides} en mouvement`,
    style: { width: size, height: size },
  };
  if (face)
    return (
      <SkinnedBlockFace {...props} outcome={OUTCOME_BY_BLOCK_RESULT[face]} />
    );
  return sides === 6 ? (
    <SkinnedPipFace {...props} value={shown} />
  ) : (
    <SkinnedNumberFace {...props} value={shown} sides={sides} />
  );
}
