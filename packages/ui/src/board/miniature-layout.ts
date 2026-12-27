import { resolveTabletopMiniatureFrame } from "@bb/game-engine";

/** Width-only sizing: mobile browser chrome must never change pitch scale. */
export function getBoardCellSize(containerWidth: number, columns: number, preferred: number): number {
  return Math.max(1, Math.min(Math.floor(containerWidth / Math.max(1, columns)), preferred));
}

/** Human roster positions are stored as French/English display names or slugs. */
export function getHumanMiniatureFrame(position: string): string | undefined {
  const exact = resolveTabletopMiniatureFrame("human", position);
  if (exact) return exact;
  const role = position.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[_-]/g, " ");
  if (/halfling|star player|champion/.test(role)) return undefined;
  if (/\bogre\b/.test(role)) return "ogre";
  if (/\b(lanceur|thrower)\b/.test(role)) return "thrower";
  if (/\b(receveur|catcher)\b/.test(role)) return "catcher";
  if (/\bblitzer\b/.test(role)) return "blitzer";
  if (/trois\s*quarts?|lineman|line man/.test(role)) return "lineman";
  return undefined;
}

/** Fit a dynamic name into a cell without covering adjacent miniatures. */
export function getMiniatureNameplate(name: string, cellSize: number): string {
  const normalized = name.trim().replace(/\s+/g, " ");
  const limit = Math.max(2, Math.floor(cellSize * 0.88 / (Math.max(6, Math.min(9, cellSize * 0.16)) * 0.72)));
  const chars = Array.from(normalized);
  return chars.length <= limit ? normalized : chars.slice(0, limit - 1).join("") + "…";
}

/** The engine's legacy stunned flag means prone, except an actual stunned injury. */
export function getMiniaturePose(player: { stunned?: boolean; state?: string }): "standing" | "prone" | "stunned" {
  if (player.state === "stunned") return "stunned";
  return player.stunned ? "prone" : "standing";
}
