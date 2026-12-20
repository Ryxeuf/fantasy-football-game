import { createHash, randomUUID } from "node:crypto";
import { getTeamPositions, type Ruleset } from "@bb/game-engine";
import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { prisma as client } from "../prisma";
import { inPrismaTransaction } from "../lib/prisma-transaction-context";
import {
  computeTeamValueBreakdownFor,
  updateTeamValues,
} from "../utils/team-values";
import {
  captureRosterSnapshot,
  type RosterSnapshot,
  type SnapshotPlayer,
} from "./cup-roster-snapshot";
import {
  conflict,
  CorrectionError,
  rosterAccess,
  type TeamTarget,
} from "./commissioner-access";
import { applyPlayerStatus } from "./player-status";
import { recordAdminAction } from "./audit-log";
import { captureTeamState, recordTeamAudit } from "./team-audit";
import { inducementOptionsFor } from "./inducement-options";

const prisma: PrismaClient = client;
const id = z.string().trim().min(1).max(150);
const player = {
  name: id,
  number: z.number().int().min(1).max(99),
  position: id,
};
const count = z.number().int().min(0).max(999);
const gold = z.number().int().min(0).max(100000000);
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), ...player }).strict(),
  z.object({ action: z.literal("identity"), playerId: id, ...player }).strict(),
  z.object({ action: z.literal("remove"), playerId: id }).strict(),
  z
    .object({
      action: z.literal("staff"),
      rerolls: count,
      assistants: count,
      cheerleaders: count,
      apothecary: z.boolean(),
      dedicatedFans: count,
      treasury: gold,
      initialBudget: gold,
      startingPspPool: gold,
    })
    .strict(),
  z
    .object({ action: z.literal("star"), slug: id, selected: z.boolean() })
    .strict(),
  z
    .object({ action: z.literal("inducement"), slug: id, quantity: count })
    .strict(),
]);
const patch = z
  .object({ revision: z.string().length(64), change: command })
  .strict();
const playerKey = (p: SnapshotPlayer) => p.id ?? "snapshot-" + p.number;

function invalid(message: string): never {
  throw new CorrectionError(400, message);
}

async function positionsFor(team: RosterSnapshot) {
  const ruleset = team.ruleset as Ruleset;
  const rows = await prisma.position.findMany({
    where: { roster: { slug: team.roster, ruleset } },
    include: { skills: { include: { skill: true } } },
    orderBy: { displayName: "asc" },
  });
  if (!rows.length) return getTeamPositions(team.roster, ruleset);
  return rows.map(
    ({ slug, displayName, cost, min, max, ma, st, ag, pa, av, skills }) => ({
      slug,
      displayName,
      cost,
      min,
      max,
      ma,
      st,
      ag,
      pa,
      av,
      skills: skills.map((s) => s.skill.slug).join(","),
    }),
  );
}

async function history(target: TeamTarget, participantId: string) {
  const { kind, teamId, competitionId } = target;
  const ids =
    kind === "cup"
      ? [participantId]
      : [
          teamId,
          ...(
            await prisma.teamPlayer.findMany({
              where: { teamId },
              select: { id: true },
            })
          ).map((p) => p.id),
        ];
  const logs = await prisma.auditLog.findMany({
    where: {
      action: kind + ".commissioner-edit:roster",
      entityId: { in: ids },
    },
    orderBy: { createdAt: "desc" },
  });
  const decode = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
  return logs
    .map(({ id, createdAt, userId, oldValue, newValue }) => ({
      id,
      createdAt,
      userId,
      before: decode(oldValue),
      after: decode(newValue),
    }))
    .filter(
      (row) =>
        row.after?.competitionId === competitionId &&
        row.after?.teamId === teamId,
    );
}

export async function manageRoster(target: TeamTarget, body?: unknown) {
  const { kind, teamId, userId, competitionId } = target;
  return inPrismaTransaction(prisma, async () => {
    const { participant, snapshot, saveSnapshot } = await rosterAccess(
      target,
      body !== undefined,
    );
    const team = snapshot ?? (await captureRosterSnapshot(teamId));
    if (!team) throw new CorrectionError(404, "Équipe introuvable");
    const ruleset = team.ruleset as Ruleset;
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          kind,
          teamId,
          competitionId,
          participant.id,
          { ...team, capturedAt: 0 },
        ]),
      )
      .digest("hex");
    const positions = await positionsFor(team);
    const stars = await prisma.starPlayer.findMany({
      where: { ruleset },
      select: { slug: true, displayName: true, cost: true },
      orderBy: { displayName: "asc" },
    });
    const options = (await inducementOptionsFor(team.roster, ruleset)).filter(
      (o) => !o.variableCost,
    );
    if (body === undefined)
      return {
        revision,
        team,
        positions,
        stars,
        options,
        history: await history(target, participant.id),
      };
    const parsed = patch.safeParse(body);
    if (!parsed.success) invalid("Correction invalide");
    if (parsed.data.revision !== revision) conflict();
    const change = parsed.data.change;
    const live = !snapshot;
    const before = live ? await captureTeamState(client, teamId) : null;
    let next = team;
    let previous: unknown = null;
    let updated: unknown = null;
    switch (change.action) {
      case "add":
      case "identity":
      case "remove": {
        const old =
          change.action === "add"
            ? undefined
            : team.players.find((p) => playerKey(p) === change.playerId);
        if (change.action !== "add" && !old) invalid("Joueur absent");
        previous = old ?? null;
        const players = team.players.filter((p) => p !== old);
        if (change.action === "remove") {
          if (live) {
            const outcome = await applyPlayerStatus({
              playerId: change.playerId,
              kind: "firing",
              source: "commissioner",
              sourceId: competitionId,
              actorUserId: userId,
              allowedTeamIds: [teamId],
            });
            if ("skipped" in outcome) conflict();
          }
        } else {
          const { name, position, number } = change;
          if (players.some((p) => p.number === number))
            invalid("Numéro déjà utilisé");
          const pos = positions.find((p) => p.slug === position);
          if (!pos && old?.position !== position)
            invalid("Poste inconnu pour cette équipe");
          let row: SnapshotPlayer;
          if (old) {
            row = {
              ...old,
              id: old.id ?? randomUUID(),
              name,
              position,
              number,
            };
            if (live) {
              const result = await prisma.teamPlayer.updateMany({
                where: { id: row.id, teamId, dead: false, firedAt: null },
                data: { name, position, number },
              });
              if (!result.count) conflict();
            }
          } else {
            if (!pos) invalid("Poste inconnu");
            const { ma, st, ag, pa, av, skills } = pos;
            row = {
              id: randomUUID(),
              name,
              position,
              number,
              ma,
              st,
              ag,
              pa,
              av,
              skills,
              spp: 0,
              advancements: "[]",
            };
            if (live)
              await prisma.teamPlayer.create({ data: { ...row, teamId } });
          }
          players.push(row);
          updated = row;
        }
        next = {
          ...team,
          players: players.sort((a, b) => a.number - b.number),
        };
        break;
      }
      case "staff": {
        const { action, ...values } = change;
        previous = Object.fromEntries(
          Object.keys(values).map((k) => [k, team[k as keyof typeof values]]),
        );
        updated = values;
        next = { ...team, ...values };
        if (live)
          await prisma.team.update({ where: { id: teamId }, data: values });
        break;
      }
      case "star": {
        const starPlayerSlug = change.slug;
        const old = team.starPlayers.find(
          (s) => s.starPlayerSlug === starPlayerSlug,
        );
        const starPlayers = team.starPlayers.filter((s) => s !== old);
        previous = old ?? null;
        if (change.selected) {
          const star = stars.find((s) => s.slug === starPlayerSlug);
          if (!star || old) invalid("Champion inconnu ou déjà présent");
          const row = { starPlayerSlug, cost: star.cost };
          if (live)
            await prisma.teamStarPlayer.create({ data: { teamId, ...row } });
          starPlayers.push(row);
          updated = row;
        } else {
          if (!old) invalid("Champion absent");
          if (live)
            await prisma.teamStarPlayer.delete({
              where: { teamId_starPlayerSlug: { teamId, starPlayerSlug } },
            });
        }
        next = { ...team, starPlayers };
        break;
      }
      case "inducement": {
        const { slug, quantity } = change;
        const old = team.inducements?.find((i) => i.slug === slug);
        const inducements = (team.inducements ?? []).filter((i) => i !== old);
        previous = old ?? null;
        const where = { teamId_slug: { teamId, slug } };
        if (quantity) {
          const option = options.find((o) => o.slug === slug);
          if (!option && !old) invalid("Coup de pouce inconnu");
          const unitCost = old?.unitCost ?? option!.cost;
          const row = {
            slug,
            quantity,
            unitCost,
            name: old?.name ?? option!.name,
          };
          if (live)
            await prisma.teamInducement.upsert({
              where,
              create: { teamId, slug, quantity, unitCost },
              update: { quantity },
            });
          inducements.push(row);
          updated = row;
        } else {
          if (!old) invalid("Coup de pouce absent");
          if (live) await prisma.teamInducement.delete({ where });
        }
        next = { ...team, inducements };
      }
    }
    if (snapshot) {
      const initial = await computeTeamValueBreakdownFor(
        prisma,
        team,
        team.players,
      );
      const final = await computeTeamValueBreakdownFor(
        prisma,
        next,
        next.players,
      );
      await saveSnapshot({
        ...next,
        teamValue: team.teamValue + final.teamValue - initial.teamValue,
        currentValue:
          team.currentValue + final.currentValue - initial.currentValue,
      });
    } else {
      await updateTeamValues(prisma, teamId);
      await recordTeamAudit(client, {
        teamId,
        action: "commissioner.team.roster",
        entity: "Team",
        entityId: teamId,
        actor: { userId, role: "commissioner" },
        before,
        details: { leagueId: competitionId, change, previous, updated },
      });
    }
    const meta = { competitionId, teamId, action: change.action };
    await recordAdminAction(prisma, {
      userId,
      action: kind + ".commissioner-edit:roster",
      entity: live ? "Team" : "CupParticipant",
      entityId: live ? teamId : participant.id,
      oldValue: { ...meta, value: previous },
      newValue: { ...meta, value: updated },
    });
    return { saved: true };
  });
}
