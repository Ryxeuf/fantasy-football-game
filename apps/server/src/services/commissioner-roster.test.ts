import { manageRoster } from "./commissioner-management";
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
          await expect(
            manageRoster({ ...target, userId: "other" }),
          ).rejects.toMatchObject({ status: 403 });
          await prisma.starPlayer.create({
            data: {
              slug: uid,
              displayName: uid,
              ruleset: "season_3",
              cost: 120000,
              ma: 6,
              st: 3,
              ag: 3,
              av: 9,
            },
          });
          const load = async () => {
            const result = await manageRoster(target);
            if (!result.team) throw new Error("Équipe absente");
            return result;
          };
          const save = async (change: unknown) =>
            manageRoster(target, { revision: (await load()).revision, change });
          const initial = await load();
          const add = {
            action: "add",
            name: "Deux",
            position: player.position,
            number: 2,
          };
          await expect(save({ ...add, number: 1 })).rejects.toMatchObject({
            status: 400,
          });
          await save(add);
          await expect(
            manageRoster(target, { revision: initial.revision, change: add }),
          ).rejects.toMatchObject({ status: 409 });
          const added = (await load()).team;
          expect(added.players).toHaveLength(2);
          expect(added.teamValue).toBe(initial.team.teamValue + 50000);
          const playerId = added.players[1].id;
          await save({
            ...add,
            action: "identity",
            playerId,
            number: 3,
            name: "Trois",
          });
          expect((await load()).team.players[1].name).toBe("Trois");
          await save({ action: "remove", playerId });
          await save({
            action: "staff",
            treasury: 30000,
            initialBudget: 1100000,
            startingPspPool: 10,
            rerolls: 4,
            assistants: 2,
            cheerleaders: 3,
            apothecary: true,
            dedicatedFans: 2,
          });
          await save({ action: "star", slug: uid, selected: true });
          await save({
            action: "inducement",
            slug: "prayers_to_nuffle",
            quantity: 3,
          });
          const edited = await load();
          expect(edited.history).toHaveLength(8);
          expect(edited.team).toMatchObject({
            rerolls: 4,
            treasury: 30000,
            starPlayers: [{ starPlayerSlug: uid }],
            inducements: [{ quantity: 3 }],
          });
          expect(edited.team.players).toHaveLength(1);
          expect(edited.team.teamValue).toBeGreaterThan(initial.team.teamValue);
          await save({ action: "star", slug: uid, selected: false });
          await save({
            action: "inducement",
            slug: "prayers_to_nuffle",
            quantity: 0,
          });
          expect((await load()).team).toMatchObject({
            starPlayers: [],
            inducements: [],
            treasury: 30000,
          });
          const other =
            kind === "cup"
              ? await captureRosterSnapshot(teamId)
              : parseRosterSnapshot(
                  (
                    await prisma.cupParticipant.findUniqueOrThrow({
                      where: { id: participant.id },
                    })
                  ).rosterSnapshot,
                );
          expect(other?.rerolls).toBe(snapshot.rerolls);
          expect(other?.teamValue).toBe(snapshot.teamValue);
          throw rollback;
        });
      } catch (e) {
        if (e !== rollback) throw e;
      }
    },
  );
});
