/** Recalcule les VE/VEC actives dont le coût de poste a changé.
 * Les feuilles de match figées, les stats acquises, la trésorerie et les
 * surcharges individuelles ne sont pas modifiées. Reprise sans double effet
 * si le déploiement s'interrompt avant la pose du marqueur.
 */
import { prisma } from "../prisma";
import { updateTeamValues } from "../utils/team-values";

const migrationId = "20261209_season3_errata_team_values";

async function main() {
  if (await prisma.dataMigration.findUnique({ where: { id: migrationId } })) return;
  const teams: { id: string }[] = await prisma.team.findMany({
    where: {
      ruleset: "season_3",
      deletedAt: null,
      players: { some: {
        dead: false, firedAt: null,
        position: { in: [
          "dwarf_roule_mort",
          "bretonnian_receveur_chevalier",
          "bretonnian_chevalier_du_graal",
        ] },
      } },
    },
    select: { id: true },
  });
  for (const { id } of teams) await updateTeamValues(prisma, id);
  await prisma.dataMigration.upsert({
    where: { id: migrationId }, create: { id: migrationId }, update: {},
  });
  console.log(`[errata] ${teams.length} équipes Saison 3 réévaluées`);
}

main().catch((error: unknown) => {
  console.error("[errata] échec de réévaluation", error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
