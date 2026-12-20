import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { prisma } from "../prisma";
import { commissionerRoster } from "./commissioner-roster";
import {
  captureRosterSnapshot,
  parseRosterSnapshot,
} from "./cup-roster-snapshot";
import { updateTeamValues } from "../utils/team-values";

// À exécuter avec le client SQLite généré et une base de test initialisée.
// Les données du scénario sont annulées après chaque test.
import { inPrismaTransaction } from "../lib/prisma-transaction-context";

describe.runIf(
  process.env.TEST_SQLITE === "1" && !!process.env.TEST_DATABASE_URL,
)("corrections de roster sur SQLite", () => {
  it.each(["league", "cup"] as const)(
    "isole les corrections et les valeurs en %s",
    async (kind) => {
      const rollback = new Error("rollback fixture");
      try {
        await inPrismaTransaction(prisma, async () => {
          const uid = randomUUID();
          const user = await prisma.user.create({
            data: {
              email: uid + "@example.org",
              passwordHash: "test",
              coachName: uid,
            },
          });
          const creatorId = user.id;
          const team = await prisma.team.create({
            data: {
              name: uid,
              ownerId: user.id,
              roster: "skaven",
              ruleset: "season_3",
            },
          });
          const teamId = team.id;
          const player = await prisma.teamPlayer.create({
            data: {
              teamId,
              name: "Rat",
              position: "skaven_rat_des_clans_skaven",
              number: 1,
              ma: 7,
              st: 3,
              ag: 3,
              pa: 4,
              av: 11,
              skills: "block",
              advancements: JSON.stringify([
                { type: "primary", skillSlug: "block" },
              ]),
            },
          });
          await prisma.skill.create({
            data: {
              slug: uid,
              ruleset: "season_3",
              nameFr: uid,
              nameEn: uid,
              description: "test",
              category: "General",
            },
          });
          await updateTeamValues(prisma, teamId);
          const snapshot = await captureRosterSnapshot(teamId);
          if (!snapshot) throw new Error("snapshot absent");
          const league = await prisma.league.create({
            data: { name: uid, creatorId },
          });
          const season = await prisma.leagueSeason.create({
            data: { leagueId: league.id, seasonNumber: 1, name: uid },
          });
          await prisma.leagueParticipant.create({
            data: { seasonId: season.id, teamId },
          });
          const cup = await prisma.cup.create({
            data: { name: uid, creatorId },
          });
          const participant = await prisma.cupParticipant.create({
            data: {
              cupId: cup.id,
              teamId,
              rosterSnapshot: JSON.stringify(snapshot),
            },
          });
          const target = {
            kind,
            competitionId: kind === "league" ? league.id : cup.id,
            teamId,
            playerId: player.id,
            userId: creatorId,
          };
          await expect(
            commissionerRoster({ ...target, userId: "other" }, {}),
          ).rejects.toMatchObject({ status: 403 });
          await expect(
            commissionerRoster({ ...target, teamId: "other" }, {}),
          ).rejects.toMatchObject({ status: 404 });
          await expect(
            commissionerRoster({ ...target, playerId: "other" }, {}),
          ).rejects.toMatchObject({ status: 404 });
          const read = async () => {
            const result = await commissionerRoster(target);
            if (!result.before) throw new Error("fiche absente");
            return { ...result.before, revision: result.revision };
          };
          const before = await read();
          const patch = {
            ...before,
            st: 4,
            pa: null,
            spp: 8,
            skills: [uid],
            valueOverride: 123000,
          };
          await expect(
            commissionerRoster(target, { ...patch, skills: ["unknown"] }),
          ).rejects.toMatchObject({ status: 400 });
          await expect(
            commissionerRoster(target, { ...patch, st: 0 }),
          ).rejects.toMatchObject({ status: 400 });
          await commissionerRoster(target, patch);
          await expect(commissionerRoster(target, patch)).rejects.toMatchObject(
            { status: 409 },
          );
          const current = await read();
          expect(current.av).toBe(11);
          expect(current).toMatchObject({
            st: 4,
            pa: null,
            spp: 8,
            skills: [uid],
            valueOverride: 123000,
          });
          const live = await captureRosterSnapshot(teamId);
          const registered = parseRosterSnapshot(
            (
              await prisma.cupParticipant.findUniqueOrThrow({
                where: { id: participant.id },
              })
            ).rosterSnapshot,
          );
          const [changed, untouched] =
            kind === "league" ? [live, registered] : [registered, live];
          expect(untouched?.players[0]).toEqual(snapshot.players[0]);
          expect(untouched?.teamValue).toBe(snapshot.teamValue);
          expect(changed?.players[0].advancements).toBe("[]");
          expect(changed?.teamValue).toBe(snapshot.teamValue - 70000 + 123000);
          expect(changed?.currentValue).toBe(
            snapshot.currentValue - 70000 + 123000,
          );
          expect(
            await prisma.auditLog.count({
              where: {
                userId: creatorId,
                action: kind + ".commissioner-edit:roster",
              },
            }),
          ).toBe(1);
          expect(
            await prisma.teamAuditEvent.count({
              where: {
                teamId,
                entityId: player.id,
                actorUserId: creatorId,
                actorRole: "commissioner",
                action: "commissioner.team.roster",
              },
            }),
          ).toBe(kind === "league" ? 1 : 0);
          await commissionerRoster(target, { ...current, valueOverride: null });
          expect((await read()).valueOverride).toBeNull();
          throw rollback;
        });
      } catch (e) {
        if (e !== rollback) throw e;
      }
    },
  );
});
