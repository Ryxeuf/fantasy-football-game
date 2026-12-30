import { readFileSync, writeFileSync } from "node:fs";
import { verifyJournal } from "../services/engine-journal";
import { exportScenario, segment } from "../services/engine-scenario";
import { matchAmbiance } from "../services/match-ambiance";

async function main() {
  const [action, id, start, end, path] = process.argv.slice(2);
  if (action === "test" && id) {
    const fixture = JSON.parse(readFileSync(id, "utf8"));
    if (!fixture.steps?.length) throw new Error("Scénario vide");
    verifyJournal(fixture.initial, fixture.steps);
    return;
  }
  const from = Number(start),
    to = Number(end);
  if (
    !id ||
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to <= from ||
    !(action === "verify" || (action === "export" && path))
  )
    throw new Error(
      "verify MATCH FROM TO | export MATCH FROM TO FILE | test FILE",
    );
  const { prisma } = await import("../prisma");
  try {
    const rows = await prisma.turn.findMany({
      where: { matchId: id },
      orderBy: { number: "asc" },
      select: { payload: true },
    });
    const { initial, entries } = segment(rows, from, to);
    const ambiance = matchAmbiance(rows);
    if (action === "verify") verifyJournal(initial, entries, ambiance);
    else {
      const fixture = exportScenario(initial, entries, ambiance);
      verifyJournal(fixture.initial, fixture.steps);
      writeFileSync(path, JSON.stringify(fixture, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
    }
  } finally {
    await prisma.$disconnect();
  }
}
main()
  .then(() => console.log("Journal vérifié"))
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
