import type { ReplayFrame } from "@bb/game-engine";

export function highlights(frames: ReplayFrame[]) {
  return frames.flatMap(({ gameState: state }, index) => {
    const prev = frames[index - 1]?.gameState;
    const labels: string[] = [];
    if (!prev || state.half !== prev.half || state.turn !== prev.turn ||
        state.currentPlayer !== prev.currentPlayer) {
      labels.push(state.half > 0
        ? `MT${state.half} · Tour ${state.turn} · ${state.currentPlayer ?? "?"}`
        : "Avant-match");
    }
    if (prev && (state.score.teamA !== prev.score.teamA ||
        state.score.teamB !== prev.score.teamB)) {
      labels.push(`Score ${state.score.teamA}–${state.score.teamB}`);
    }
    if (state.isTurnover && !prev?.isTurnover) labels.push("Turnover");
    return labels.length ? [{ index, label: labels.join(" · ") }] : [];
  });
}
