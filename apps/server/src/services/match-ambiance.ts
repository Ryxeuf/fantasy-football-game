import { z } from "zod";

export const ambianceSchema = z
  .object({
    terrainSkin: z.enum(["grass", "snow", "ruins", "goat"]),
    soundPack: z.enum(["classic", "stadium", "off"]),
    musicEnabled: z.boolean(),
  })
  .strict();

type Row = { number: number; payload: unknown; createdAt: Date };

export function matchAmbiance(rows: Pick<Row, "payload">[]) {
  const options = rows
    .map((row) => row.payload as any)
    .find((p) => p?.type === "match-options");
  if (!options) return {};
  return {
    terrainSkin: options.terrainSkin ?? "grass",
    soundPack: options.soundPack ?? "classic",
    musicEnabled: options.musicEnabled ?? true,
    ambianceVersion: options.ambianceVersion,
  };
}

// Snapshots contain overlapping, capped histories. Keep repeated identical dice.
export function matchHistory(rows: Row[]) {
  let previous: any[] = [];
  return rows.map(({ number, createdAt, payload }) => {
    const data = payload as any;
    let state = data?.gameState;
    if (typeof state === "string") {
      try {
        state = JSON.parse(state);
      } catch {
        state = undefined;
      }
    }
    const log = Array.isArray(state?.gameLog) ? state.gameLog : previous;
    let overlap = Math.min(previous.length, log.length);
    while (
      overlap &&
      !previous
        .slice(-overlap)
        .every(
          (entry, i) =>
            entry.id === log[i]?.id && entry.message === log[i]?.message,
        )
    )
      overlap--;
    previous = log;
    return {
      number,
      createdAt,
      type: data?.type,
      move: data?.move,
      dice: data?.recordedDice,
      journal: data?.resolutionJournal,
      entries: log.slice(overlap),
    };
  });
}
