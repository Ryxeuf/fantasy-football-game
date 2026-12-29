import type { Prisma, PrismaClient } from "@prisma/client";
import { paidDedicatedFans } from "@bb/game-engine";
import { prisma } from "../prisma";
import { updateTeamValues } from "../utils/team-values";
import { safeRecordTeamAudit, type TeamAuditPrismaLike } from "./team-audit";

export class TeamDuplicateError extends Error {
  constructor() {
    super("Équipe introuvable");
    this.name = "TeamDuplicateError";
  }
}

/**
 * Copie le roster actif, pas la carrière ni les inscriptions de l'équipe.
 * Les champs sont sélectionnés explicitement : une future relation Prisma
 * ne doit jamais être dupliquée par un spread de l'équipe source.
 */
export async function duplicateTeam(input: {
  teamId: string;
  ownerId: string;
  name: string;
}): Promise<{ id: string; name: string }> {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const source = await tx.team.findFirst({
      where: { id: input.teamId, ownerId: input.ownerId, deletedAt: null },
      include: {
        players: { where: { dead: false, firedAt: null } },
        starPlayers: true,
        inducements: true,
      },
    });
    if (!source) throw new TeamDuplicateError();

    // Les fichiers uploadés sont volontairement exclus : le remplacement
    // d'un logo/image supprime son ancien fichier physique.
    const copy = await tx.team.create({
      data: {
        ownerId: input.ownerId,
        name: input.name,
        roster: source.roster,
        ruleset: source.ruleset,
        format: source.format,
        tournamentRuleset: source.tournamentRuleset,
        regionalLeague: source.regionalLeague,
        initialBudget: source.initialBudget,
        startingPspPool: source.startingPspPool,
        treasury: source.treasury,
        rerolls: source.rerolls,
        cheerleaders: source.cheerleaders,
        assistants: source.assistants,
        apothecary: source.apothecary,
        dedicatedFans: paidDedicatedFans(
          source.dedicatedFans,
          source.leagueFreeFan,
        ),
        leagueFreeFan: false,
        description: source.description,
        jerseyPrimary: source.jerseyPrimary,
        jerseySecondary: source.jerseySecondary,
        isPublic: false,
        players: {
          create: source.players.map((p) => ({
            name: p.name,
            position: p.position,
            number: p.number,
            ma: p.ma,
            st: p.st,
            ag: p.ag,
            pa: p.pa,
            av: p.av,
            skills: p.skills,
            spp: p.spp,
            advancements: p.advancements,
            valueOverride: p.valueOverride,
            isCaptain: p.isCaptain,
            nigglingInjuries: p.nigglingInjuries,
            maReduction: p.maReduction,
            stReduction: p.stReduction,
            agReduction: p.agReduction,
            paReduction: p.paReduction,
            avReduction: p.avReduction,
            // Statistiques, absence au prochain match et historique :
            // valeurs par défaut d'un nouveau joueur.
          })),
        },
        starPlayers: {
          create: source.starPlayers.map((p) => ({
            starPlayerSlug: p.starPlayerSlug,
            cost: p.cost,
          })),
        },
        inducements: {
          create: source.inducements.map((i) => ({
            slug: i.slug,
            quantity: i.quantity,
            unitCost: i.unitCost,
          })),
        },
      },
      select: { id: true, name: true },
    });

    await safeRecordTeamAudit(tx as unknown as TeamAuditPrismaLike, {
      teamId: copy.id,
      action: "team.create",
      before: null,
      details: { mode: "duplicate", sourceTeamId: source.id },
    });
    // Le recalcul ne dépend que des données du nouveau roster, et reste
    // dans la même transaction que sa création.
    await updateTeamValues(tx as PrismaClient, copy.id);
    return copy;
  });
}
