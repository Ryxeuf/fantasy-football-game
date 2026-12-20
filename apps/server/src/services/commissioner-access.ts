import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import {
  captureRosterSnapshot,
  parseRosterSnapshot,
  type RosterSnapshot,
} from "./cup-roster-snapshot";
export class CorrectionError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Target {
  kind: "league" | "cup";
  competitionId: string;
  teamId: string;
  playerId: string;
  userId: string;
}

export function conflict(): never {
  throw new CorrectionError(
    409,
    "Roster modifié entre-temps. Rechargez la fiche.",
  );
}

export type TeamTarget = Omit<Target, "playerId">;

export async function rosterAccess(
  { kind, competitionId, teamId, userId }: TeamTarget,
  writing: boolean,
) {
  const cup = kind === "cup";
  const competition = await prisma[kind].findUnique({
    where: { id: competitionId },
    select: { creatorId: true },
  });
  if (!competition || competition.creatorId !== userId)
    throw new CorrectionError(403, "Accès réservé au commissaire");

  const participant = cup
    ? await prisma.cupParticipant.findFirst({
        where: { cupId: competitionId, teamId, team: { deletedAt: null } },
        select: { id: true, rosterSnapshot: true },
      })
    : await prisma.leagueParticipant.findFirst({
        where: {
          season: { leagueId: competitionId },
          teamId,
          status: "active",
          team: { deletedAt: null },
        },
        select: { id: true },
      });
  if (!participant)
    throw new CorrectionError(404, "Équipe non inscrite ou supprimée");

  // Sérialise les corrections de ligue avant de relire la révision.
  if (!cup && writing && process.env.TEST_SQLITE !== "1") {
    await prisma.$queryRaw`SELECT id FROM "Team" WHERE id = ${teamId} FOR UPDATE`;
  }
  // Une ancienne inscription sans copie est figée au premier enregistrement.
  const raw = participant.rosterSnapshot;
  const snapshot = !cup
    ? null
    : raw == null
      ? await captureRosterSnapshot(teamId)
      : parseRosterSnapshot(raw);
  if (cup && !snapshot) throw new CorrectionError(409, "Inscription illisible");

  async function saveSnapshot(updated: RosterSnapshot) {
    const result = await prisma.cupParticipant.updateMany({
      where: {
        id: participant.id,
        cupId: competitionId,
        teamId,
        rosterSnapshot:
          process.env.TEST_SQLITE === "1"
            ? raw
            : {
                equals: raw ?? Prisma.DbNull,
              },
      },
      data: { rosterSnapshot: JSON.stringify(updated) },
    });
    if (!result.count) conflict();
  }
  return { participant, snapshot, saveSnapshot };
}
