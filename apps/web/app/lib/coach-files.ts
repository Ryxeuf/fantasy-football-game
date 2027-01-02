export function downloadCoachFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

type Position = { slug: string; min: number; max: number };
type Template = {
  roster: string;
  ruleset: string;
  format: string;
  counts: Record<string, number>;
  rerolls: number;
  cheerleaders: number;
  assistants: number;
  dedicatedFans: number;
  apothecary: boolean;
};

export function previewTemplate(
  json: string,
  context: Pick<Template, "roster" | "ruleset" | "format">,
  positions: Position[],
  limits: {
    maxPlayers: number;
    maxRerolls: number;
    maxCheerleaders: number;
    maxAssistants: number;
    maxDedicatedFans: number;
    apothecaryAllowed: boolean;
  },
) {
  const data = JSON.parse(json);
  if (
    data?.version !== 1 ||
    data.roster !== context.roster ||
    data.ruleset !== context.ruleset ||
    data.format !== context.format ||
    typeof data.apothecary !== "boolean" ||
    !data.counts ||
    typeof data.counts !== "object" ||
    Array.isArray(data.counts) ||
    !positions.length ||
    Object.keys(data.counts).length !== positions.length
  )
    throw Error("Invalid roster");
  function integer(value: unknown, min: number, max: number) {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < min ||
      value > max
    )
      throw Error("Invalid quantity");
    return value;
  }
  const counts = Object.fromEntries(
    positions.map((p) => [
      p.slug,
      integer(data.counts[p.slug], p.min ?? 0, p.max ?? 16),
    ]),
  );
  if (
    Object.values(counts).reduce((a, b) => a + b, 0) > limits.maxPlayers ||
    (data.apothecary && !limits.apothecaryAllowed)
  )
    throw Error("Too many players");
  const draft: Template = {
    roster: context.roster,
    format: context.format,
    ruleset: context.ruleset,
    counts,
    apothecary: data.apothecary,
    rerolls: integer(data.rerolls, 0, limits.maxRerolls),
    assistants: integer(data.assistants, 0, limits.maxAssistants),
    cheerleaders: integer(data.cheerleaders, 0, limits.maxCheerleaders),
    dedicatedFans: integer(data.dedicatedFans, 0, limits.maxDedicatedFans),
  };
  const ignored = Object.keys(data).filter(
    (key) => key !== "version" && !Object.hasOwn(draft, key),
  );
  return { draft, ignored };
}

export function readTemplate(
  ...args: Parameters<typeof previewTemplate>
): Template {
  return previewTemplate(...args).draft;
}
