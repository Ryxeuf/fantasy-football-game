/** Coordinates use the engine's vertical field orientation: x=row, y=column. */
export interface PitchRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function pitchCellAt(rect: PitchRect, clientX: number, clientY: number, rows: number, columns: number) {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY) ||
      rect.width <= 0 || rect.height <= 0 || rows <= 0 || columns <= 0) return null;
  const x = Math.floor((clientY - rect.top) / rect.height * rows);
  const y = Math.floor((clientX - rect.left) / rect.width * columns);
  return x >= 0 && x < rows && y >= 0 && y < columns ? { x, y } : null;
}

export const PITCH_TAP_SLOP = 8;
export function isPitchTap(start: { clientX: number; clientY: number }, end: { clientX: number; clientY: number }) {
  return Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) <= PITCH_TAP_SLOP;
}

/** Never paint wide-zone lines outside (or crossed inside) smaller fields. */
export function pitchWideZoneColumns(columns: number): number[] {
  const edge = Math.min(4, Math.floor((columns - 1) / 2));
  return edge > 0 ? [edge, columns - edge] : [];
}

export function pitchEndzoneLabel(name: string | undefined, columns: number): string {
  const label = (name?.trim() || "EN-BUT").toUpperCase();
  const max = Math.max(6, Math.floor(columns * 2.4));
  const chars = Array.from(label);
  return chars.length <= max ? label : chars.slice(0, max - 1).join("") + "…";
}
