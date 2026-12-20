import { Prisma } from "@prisma/client";
import { captureTeamState, recordTeamAudit } from "./team-audit";
import { recordAdminAction } from "./audit-log";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "../prisma";
import { inPrismaTransaction } from "../lib/prisma-transaction-context";
import {
  computeTeamValueBreakdownFor,
  updateTeamValues,
} from "../utils/team-values";
import {
  captureRosterSnapshot,
  parseRosterSnapshot,
  type SnapshotPlayer,
} from "./cup-roster-snapshot";

const stat = z.number().int().min(1).max(10);
const correction = z
  .object({
    revision: z.string().length(64),
    ma: stat,
    st: stat,
    ag: stat,
    pa: stat.nullable(),
    av: z.number().int().positive().max(2147483647),
    spp: z.number().int().min(0).max(99999),
    valueOverride: z.number().int().min(0).max(10000000).nullable(),
    skills: z.array(z.string().min(1).max(120)).max(100),
  })
  .strict();

export class CorrectionError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Target {
  kind: "league" | "cup";
  competitionId: string;
  teamId: string;
  playerId: string;
  userId: string;
}

function conflict(): never {
  throw new CorrectionError(
    409,
    "Roster modifié entre-temps. Rechargez la fiche.",
  );
}

function editable(p: SnapshotPlayer) {
  const { ma, st, ag, pa, av, spp } = p;
  return {
    ma,
    st,
    ag,
    pa,
    av,
    spp,
    valueOverride: p.valueOverride ?? null,
    skills: p.skills
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export async function commissionerRoster(target: Target, body?: unknown) {
  const { kind, competitionId, teamId, playerId, userId } = target;
  const cup = kind === "cup";
  return inPrismaTransaction(prisma, async () => {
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

    // Une ancienne inscription sans copie est figée au premier enregistrement.
    const raw = participant.rosterSnapshot;
    const snapshot = !cup
      ? null
      : raw == null
        ? await captureRosterSnapshot(teamId)
        : parseRosterSnapshot(raw);
    if (cup && !snapshot)
      throw new CorrectionError(409, "Inscription illisible");
    const player: SnapshotPlayer | undefined = snapshot
      ? snapshot.players.find(
          (p) => (p.id ?? `snapshot-${p.number}`) === playerId,
        )
      : await prisma.teamPlayer.findFirst({
          where: { id: playerId, teamId, firedAt: null, dead: false },
        });
    if (!player) throw new CorrectionError(404, "Joueur absent du roster");
    const ruleset =
      snapshot?.ruleset ??
      (
        await prisma.team.findUniqueOrThrow({
          where: { id: teamId },
          select: { ruleset: true },
        })
      ).ruleset;
    const catalogue: { slug: string; nameFr: string }[] =
      await prisma.skill.findMany({
        where: { ruleset, excludedFromSelection: false },
        select: { slug: true, nameFr: true },
        orderBy: { nameFr: "asc" },
      });
    const before = editable(player);
    const revision = createHash("sha256")
      .update(
        JSON.stringify([target, participant.id, before, player.advancements]),
      )
      .digest("hex");
    if (body === undefined) return { before, revision, catalogue };

    const parsed = correction.safeParse(body);
    if (!parsed.success) throw new CorrectionError(400, "Valeurs incorrectes");
    const { revision: expected, skills, ...fields } = parsed.data;
    if (revision !== expected) conflict();
    const allowed = new Set([
      ...before.skills,
      ...catalogue.map((s) => s.slug),
    ]);
    if (
      new Set(skills).size !== skills.length ||
      skills.some((s) => !allowed.has(s))
    )
      throw new CorrectionError(400, "Compétence inconnue ou en double");

    // Correction administrative sans achat ni dépense de PSP. Retirer aussi
    // le surcoût des compétences acquises que le commissaire a supprimées.
    const removed = before.skills.filter((s) => !skills.includes(s));
    let advancements = player.advancements;
    if (removed.length) {
      const history = JSON.parse(advancements || "[]");
      if (!Array.isArray(history))
        throw new CorrectionError(409, "Historique illisible");
      advancements = JSON.stringify(
        history.filter((a) => !removed.includes(a.skillSlug)),
      );
    }
    const data = { ...fields, skills: skills.join(","), advancements };
    if (snapshot) {
      const next = { ...player, ...data };
      // Appliquer seulement le delta : les stars et les autres éléments
      // d'inscription doivent garder leur tarif d'origine.
      const oldCost = await computeTeamValueBreakdownFor(prisma, snapshot, [
        player,
      ]);
      const newCost = await computeTeamValueBreakdownFor(prisma, snapshot, [
        next,
      ]);
      const updated = {
        ...snapshot,
        players: snapshot.players.map((p) => (p === player ? next : p)),
        teamValue: snapshot.teamValue + newCost.teamValue - oldCost.teamValue,
        currentValue:
          snapshot.currentValue + newCost.currentValue - oldCost.currentValue,
      };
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
    } else {
      const beforeTeam = await captureTeamState(prisma, teamId);
      const result = await prisma.teamPlayer.updateMany({
        where: {
          id: playerId,
          teamId,
          firedAt: null,
          dead: false,
          ...before,
          skills: player.skills,
          advancements: player.advancements,
        },
        data,
      });
      if (!result.count) conflict();
      await updateTeamValues(prisma, teamId);
      await recordTeamAudit(prisma, {
        teamId,
        action: "commissioner.team.roster",
        entity: "TeamPlayer",
        entityId: playerId,
        actor: { userId, role: "commissioner" },
        before: beforeTeam,
        details: {
          leagueId: competitionId,
          beforeState: before,
          afterState: { ...fields, skills },
        },
      });
    }
    await recordAdminAction(prisma, {
      userId,
      action: `${kind}.commissioner-edit:roster`,
      entity: cup ? "CupParticipant" : "TeamPlayer",
      entityId: cup ? participant.id : playerId,
      oldValue: {
        competitionId,
        teamId,
        playerId,
        ...before,
        advancements: player.advancements,
      },
      newValue: {
        competitionId,
        teamId,
        playerId,
        ...fields,
        skills,
        advancements,
      },
    });
    return { saved: true };
  });
}
