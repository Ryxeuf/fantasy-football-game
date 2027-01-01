import { readFileSync, readdirSync } from "node:fs";
import { getAllRegisteredSkills, getSkillEffect } from "@bb/game-engine";
import { SKILLS_DEFINITIONS } from "../../../../packages/game-engine/src/skills/index";
import { STATIC_SKILLS_DATA } from "../static-skills-data";
import {
  SEASON_3_RENAMED_SKILLS,
  SEASON_3_SKILL_DESCRIPTIONS,
} from "../static-skills-data-s3";
import { inspectRule } from "./inspect-rule";

const root = new URL("../../../../", import.meta.url);
const engine = "packages/game-engine/src/";
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
export const seedSkills = SKILLS_DEFINITIONS.map((d) => ({
  slug: d.slug,
  nameFr:
    SEASON_3_RENAMED_SKILLS[d.slug]?.nameFr ??
    STATIC_SKILLS_DATA[d.nameEn]?.nameFr ??
    d.nameFr,
  description:
    SEASON_3_SKILL_DESCRIPTIONS[d.slug]?.description ||
    STATIC_SKILLS_DATA[d.nameEn]?.description ||
    d.description ||
    "",
  requiredSkills: d.requiredSkills?.join(",") ?? null,
}));
type Row = (typeof seedSkills)[number];
const errata = new Map<string, string>();
const sql = read("prisma/data-migrations/20261209_season3_errata.sql");
for (const match of sql.matchAll(
  /UPDATE "Skill" SET "description" = '((?:''|[^'])*)',[^;]*?"slug" = '([^']+)';/g,
)) {
  errata.set(match[2], match[1].replaceAll("''", "'"));
}
const cases = new Map([
  ["bullseye", "Deux dispersions sur superbe et relance facultative"],
  ["strong-arm", "+1 au lancer de coéquipier"],
  ["surefoot", "6 pendant sa propre activation uniquement"],
]);
for (const slug of cases.keys())
  if (!errata.has(slug)) throw new Error("Erratum introuvable " + slug);
export function compare(row: Row | undefined, ref: Row | undefined) {
  if (!row) return "absente";
  if (!ref) return "hors seed";
  const delta = [];
  if (row.nameFr !== ref.nameFr) delta.push("nom");
  if (
    !row.description ||
    row.description !== (errata.get(row.slug) ?? ref.description)
  )
    delta.push("texte");
  if ((row.requiredSkills || "") !== (ref.requiredSkills || ""))
    delta.push("prérequis");
  return delta.join(", ") || "alignée";
}
function testsBySkill() {
  const tests = new Map<string, string>();
  for (const dir of ["actions", "mechanics", "resolution", "skills", "core"]) {
    for (const file of readdirSync(new URL(engine + dir + "/", root)).sort()) {
      if (!file.endsWith(".test.ts") || /registry|v3\.test/.test(file))
        continue;
      const path = dir + "/" + file;
      const src = read(engine + path);
      if (!src.includes("expect(")) continue;
      for (const m of src.matchAll(/['"]([a-z0-9_-]+)['"]/g)) {
        const slug = m[1].replaceAll("_", "-");
        if (!tests.has(slug))
          tests.set(
            slug,
            link(path, src.slice(0, m.index).split("\n").length, "test"),
          );
      }
    }
  }
  return tests;
}
function link(path: string, line: number, label: string) {
  return "[" + label + "](../../" + engine + path + "#L" + line + ")";
}
export async function audit(rows: Row[], offline: boolean) {
  if (!rows.length) throw new Error("Aucune compétence Saison 3");
  const old = new Map<string, string[]>();
  for (const line of read(engine + "skills/v3.md").split("\n")) {
    if (/^\| [AGKMSP] \|/.test(line)) {
      const cols = line.split("|").map((x) => x.trim());
      old.set(cols[2], cols);
    }
  }
  const tests = testsBySkill();
  const refs = new Map(seedSkills.map((r) => [r.slug, r]));
  const data = new Map(rows.map((r) => [r.slug, r]));
  const slugs = new Set([
    ...refs.keys(),
    ...data.keys(),
    ...old.keys(),
    ...getAllRegisteredSkills().map((s) => s.slug),
  ]);
  const lines = [
    "# RULES-01 — Qualification Saison 3",
    "",
    "Source du compendium — " +
      (offline ? "seed hors ligne, base non vérifiée" : "base Saison 3") +
      ". Comparaison du nom français, du texte et des prérequis au seed corrigé par la [migration](../../prisma/data-migrations/20261209_season3_errata.sql) des [errata](../errata-2026-12-09.md). Les écarts textuels demandent une vérification métier.",
    "",
    "Le [registre historique](../../packages/game-engine/src/skills/v3.md) fournit le cas à contrôler. Un appel direct ou un callback est un indice d’implémentation. Une simple déclaration ne suffit pas. Le premier test citant le slug est un candidat, aucune ligne ne certifie la conformité. Les alias et appels indirects peuvent échapper au relevé.",
    "",
    "| Règle | Donnée | Ancien état | Code | Test | Qualification | Cas à vérifier |",
    "|---|---|---|---|---|---|---|",
  ];
  for (const slug of [...slugs].sort()) {
    const hits = await inspectRule(slug, "season_3");
    if (!hits) throw new Error("Inspection impossible " + slug);
    const effect = getSkillEffect(slug);
    const direct = hits.find((h) => h.file !== "skills/skill-registry.ts");
    const callback =
      effect?.getModifiers ||
      effect?.modifyBlockResult ||
      effect?.canReroll ||
      effect?.specialEffect;
    const evidence = direct ?? hits[0];
    const active = direct || callback;
    const test = tests.get(slug);
    const previous = old.get(slug);
    const row = data.get(slug);
    lines.push(
      "| " +
        [
          slug + " · " + (row?.nameFr ?? "—"),
          compare(row, refs.get(slug)),
          previous?.[4] ?? "—",
          evidence
            ? link(
                evidence.file,
                evidence.line,
                direct ? "appel" : callback ? "callback" : "registre",
              )
            : "—",
          test ?? "—",
          !active ? "effet à localiser" : !test ? "test à chercher" : "partiel",
          cases.get(slug) ?? previous?.[5] ?? "Déclenchement et refus",
        ]
          .map((x) => x.replaceAll("|", "\\|").replaceAll("\n", " "))
          .join(" | ") +
        " |",
    );
  }
  return lines.join("\n") + "\n";
}
