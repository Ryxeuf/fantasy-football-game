import { parseArgs } from "node:util";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { TEAM_ROSTERS } from "@bb/game-engine";
import { ENGINE_VER } from "@bb/sim-engine";
import { engineVersion } from "../services/engine-journal";
import { fixture, simulate, type Catalogue } from "../services/s3-campaign";

const { values } = parseArgs({
  options: {
    offline: { type: "boolean" },
    strict: { type: "boolean" },
    seed: { type: "string", default: "42" },
    out: { type: "string", default: "s3-results" },
    replay: { type: "string" },
    compare: { type: "boolean" },
  },
});
async function run() {
  if (values.replay) {
    const data = JSON.parse(readFileSync(values.replay, "utf8"));
    if (
      data.engineVersion !== engineVersion ||
      (!values.compare && data.version !== ENGINE_VER)
    )
      throw new Error("Version incompatible");
    if (data.version !== ENGINE_VER)
      console.warn("Nouvelle simulation", data.version, "→", ENGINE_VER);
    const result = simulate(data.input);
    console.log(result);
    if (values.strict && result.incidents.length) process.exitCode = 1;
    return;
  }
  const seed = Number(values.seed);
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147480000)
    throw new Error("Seed invalide");
  const catalogue: Catalogue = values.offline
    ? TEAM_ROSTERS
    : await (
        await import("../utils/roster-helpers")
      ).getAllRostersFromDb("fr", "season_3");
  const names = Object.keys(catalogue).sort();
  if (names.length < 2) throw new Error("Catalogue S3 insuffisant");
  const dir = values.out!;
  mkdirSync(dir, { recursive: true });
  const rows = [
    "# Saison 3 — IA contre IA",
    "",
    "Catalogue " +
      (values.offline ? "du dépôt (hors ligne)" : "de la base") +
      " · simulateur " +
      ENGINE_VER +
      " · moteur " +
      engineVersion +
      " · graine initiale " +
      seed +
      ".",
    "",
    "Chaque race reçoit la suivante par ordre alphabétique, puis joue à l’extérieur. Les signaux comptent les mentions explicites du journal et les nouvelles relances marquées. Ces canaux peuvent se recouper. Une absence ne prouve aucune absence d’effet. Les durées incluent la relecture. Les incidents indiquent les tentatives rejetées ou les anomalies de simulation et de relecture.",
    "",
    "| Domicile | Extérieur | Graine | Score | Fin | Actions | Blocks/Blitz | Turnovers | ms | Signaux | Incidents |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  for (const [i, home] of names.entries()) {
    const input = fixture(
      catalogue,
      home,
      names[(i + 1) % names.length],
      seed + i,
    );
    const r = simulate(input);
    const file = "case-" + r.seed + ".json";
    if (r.incidents.length) {
      writeFileSync(
        join(dir, file),
        JSON.stringify({
          input,
          version: ENGINE_VER,
          engineVersion,
          incidents: r.incidents,
        }),
      );
      if (values.strict) process.exitCode = 1;
    }
    const signals = Object.entries(r.skills)
      .map(([skill, count]) => skill + " ×" + count)
      .join(", ");
    rows.push(
      "| " +
        [
          home,
          r.away,
          r.seed,
          r.score,
          r.ended ? "oui" : "non",
          r.steps,
          r.blocks,
          r.turnovers,
          r.elapsedMs,
          signals || "—",
          r.incidents.length
            ? file + " · " + r.incidents.length + " · " + r.incidents[0]
            : "—",
        ]
          .map((v) => String(v).replaceAll("|", "\\|").replaceAll("\n", " "))
          .join(" | ") +
        " |",
    );
    console.log(home, r.steps, r.incidents.length);
  }
  writeFileSync(join(dir, "s3-simulations.md"), rows.join("\n") + "\n");
}
try {
  await run();
} finally {
  if (!values.offline && !values.replay)
    await (await import("../prisma")).prisma.$disconnect();
}
