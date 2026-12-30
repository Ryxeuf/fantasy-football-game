import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "../prisma";
import { FRIENDLY_FLAG, isEnabled } from "./featureFlags";

export class FriendlyError extends Error {}
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

async function ownedTeam(ownerId: string, id: string) {
  const team = await prisma.team.findFirst({
    where: { id, ownerId, deletedAt: null },
    select: { id: true, format: true, ruleset: true },
  });
  if (!team) throw new FriendlyError("Équipe indisponible.");
  return team;
}

export async function invite(ownerId: string, teamId: string) {
  await ownedTeam(ownerId, teamId);
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 24 * 3600_000);
  const id = "fr_" + randomUUID();
  await prisma.friendlyFixture.create({
    data: { id, homeTeamId: teamId, invitationHash: hash(token), expiresAt },
  });
  return { id, token, expiresAt };
}

export async function join(ownerId: string, teamId: string, token: string) {
  const away = await ownedTeam(ownerId, teamId);
  const invitationHash = hash(token);
  const fixture = await prisma.friendlyFixture.findUnique({
    where: { invitationHash },
    include: { homeTeam: true },
  });
  if (
    !fixture ||
    fixture.homeTeam.deletedAt ||
    fixture.homeTeam.ownerId === ownerId ||
    !(await isEnabled(FRIENDLY_FLAG, fixture.homeTeam.ownerId))
  )
    throw new FriendlyError("Invitation indisponible.");
  if (
    fixture.homeTeam.ruleset !== away.ruleset ||
    fixture.homeTeam.format !== away.format
  )
    throw new FriendlyError(
      "Choisis une équipe de même saison et de même format.",
    );
  // La condition est rejouée par la base sous verrou, même en cas de scans simultanés.
  const result = await prisma.friendlyFixture.updateMany({
    where: {
      id: fixture.id,
      invitationHash,
      awayTeamId: null,
      expiresAt: { gt: new Date() },
    },
    data: { invitationHash: null, awayTeamId: away.id },
  });
  if (result.count !== 1)
    throw new FriendlyError("Invitation expirée ou déjà utilisée.");
  return { id: fixture.id };
}

export async function history(ownerId: string) {
  return prisma.friendlyFixture.findMany({
    where: {
      OR: [{ homeTeam: { ownerId } }, { awayTeam: { ownerId } }],
      AND: [
        {
          OR: [
            { awayTeamId: { not: null } },
            { expiresAt: { gt: new Date() } },
          ],
        },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      expiresAt: true,
      homeTeam: { select: { name: true } },
      awayTeam: { select: { name: true } },
      sheet: { select: { status: true, scoreHome: true, scoreAway: true } },
    },
  });
}
