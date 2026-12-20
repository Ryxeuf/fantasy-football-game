// Lecture seule. Depuis apps/server : pnpm exec tsx src/scripts/audit-bretonnian-receivers.ts
import type { PrismaClient } from "@prisma/client";
import { prisma } from "../prisma";
import { parseRosterSnapshot } from "../services/cup-roster-snapshot";
import { computeTeamValueBreakdownFor } from "../utils/team-values";

const db: PrismaClient = prisma;
const position = "bretonnian_receveur_chevalier";
const roster = "bretonnian";
const ruleset = "season_3";

async function audit() {
  const catalogue = await db.position.findFirst({
    where: { slug: position, roster: { slug: roster, ruleset } },
    select: { cost: true },
  });
  console.info(
    JSON.stringify({
      expectedBase: 90000,
      catalogueBase: catalogue ? catalogue.cost * 1000 : null,
    }),
  );
  const teams = await db.team.findMany({
    where: { roster, ruleset, deletedAt: null },
    include: {
      players: { where: { dead: false, firedAt: null } },
      cupParticipants: { select: { cupId: true, rosterSnapshot: true } },
    },
  });
  for (const team of teams) {
    const entries = [
      { cupId: null, source: team },
      ...team.cupParticipants.map((c) => ({
        cupId: c.cupId,
        source: parseRosterSnapshot(c.rosterSnapshot),
      })),
    ];
    for (const { cupId, source } of entries) {
      if (!source) {
        console.info(
          JSON.stringify({
            teamId: team.id,
            cupId,
            warning: "Inscription sans copie lisible",
          }),
        );
        continue;
      }
      const receivers = source.players.filter((p) => p.position === position);
      if (!receivers.length) continue;
      const values = await computeTeamValueBreakdownFor(
        db,
        source,
        source.players,
      );
      // Une différence de VE peut aussi provenir d'autres tarifs historiques.
      console.info(
        JSON.stringify({
          teamId: team.id,
          cupId,
          stored: source.teamValue,
          recomputed: values.teamValue,
          receivers: receivers.map((p) => ({
            number: p.number,
            override: p.valueOverride ?? null,
            advancements: p.advancements,
          })),
        }),
      );
    }
  }
}
audit()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
