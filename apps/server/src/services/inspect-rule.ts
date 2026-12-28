import { readdir, readFile } from "node:fs/promises";

const root = new URL("../../../../packages/game-engine/src/", import.meta.url);
const registry = "skills/skill-registry.ts";

async function loadSources() {
  const sources = new Map<string, string>();
  for (const dir of ["skills", "actions", "mechanics", "resolution", "core"]) {
    const names = await readdir(new URL(dir + "/", root));
    for (const name of names.sort()) {
      if (!/^[\w-]+\.ts$/.test(name) || ["index.ts", "random-skill-table-2025.ts", "types.ts"].includes(name)) continue;
      const path = dir + "/" + name;
      sources.set(path, await readFile(new URL(path, root), "utf8"));
    }
  }
  return sources;
}

let cache: ReturnType<typeof loadSources> | undefined;

// Only engine files from fixed directories. A DB slug never becomes a path.
export async function inspectRule(slug: string, ruleset: string) {
  if (ruleset !== "season_3" || !/^[a-z0-9_-]+$/i.test(slug)) return null;
  try {
    const sources = await (cache ??= loadSources());
    const key = slug.toLowerCase().replaceAll("_", "-");
    const snippets: { file: string; line: number; code: string }[] = [];
    const source = sources.get(registry);
    if (!source) return null;
    for (const match of source.matchAll(/^registerSkill\(\{[\s\S]*?^\}\);/gm)) {
      const id = match[0].match(/\bslug:\s*['"]([^'"]+)['"]/);
      if (id?.[1].replaceAll("_", "-") === key) {
        snippets.push({ file: registry, line: source.slice(0, match.index).split("\n").length, code: match[0] });
      }
    }
    const literal = new RegExp("['\"]" + key.replaceAll("-", "[-_]") + "['\"]");
    for (const [file, text] of sources) {
      if (file === registry) continue;
      const lines = text.split("\n");
      let end = 0;
      lines.forEach((line, i) => {
        if (i < end || /^\s*(?:\/|\*)/.test(line)) return;
        const dodge = key === "dodge" && /canSkillReroll\(player, ['"]on-dodge|checkDodgeNegatesStumble\(/.test(line);
        if (!dodge && !(literal.test(line) && /hasSkill|getSkillEffect|skills\??\.includes|\.skills\.some/.test(line))) return;
        const start = Math.max(0, i - 3);
        end = i + 12;
        snippets.push({ file, line: start + 1, code: lines.slice(start, end).join("\n") });
      });
    }
    return snippets;
  } catch {
    cache = undefined;
    return null;
  }
}
