import { parseArgs } from "node:util";
import { audit, seedSkills } from "../services/s3-audit";
const { values } = parseArgs({ options: { offline: { type: "boolean" } } });
if (values.offline) process.stdout.write(await audit(seedSkills, true));
else {
  const { prisma } = await import("../prisma");
  try {
    const rows = await prisma.skill.findMany({
      where: { ruleset: "season_3" },
      select: {
        slug: true,
        nameFr: true,
        description: true,
        requiredSkills: true,
      },
    });
    process.stdout.write(await audit(rows, false));
  } finally {
    await prisma.$disconnect();
  }
}
