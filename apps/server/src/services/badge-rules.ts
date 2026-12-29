import { prisma } from "../prisma";
import { ruleSchema, type BadgeRule } from "../schemas/badge-rule.schemas";
import { computeCoachMatchStats } from "./achievements";
import { matchesBadgeRule, type BadgeMetrics } from "./badge-rule-evaluation";
import { recordAdminAction } from "./audit-log";
import { serverLog } from "../utils/server-log";

const PAGE_SIZE = 50;
const ACCOUNT_METRICS = new Set(["accountDays", "elo"]);
type RuleBadge = { id: string; slug: string; ruleDefinition: string | null; ruleEnabled: boolean; archived: boolean; updatedAt: Date };
type Coach = { id: string; coachName: string; createdAt: Date; eloRating: number; leaderboardStatus: string; coachBadges: { badgeId: string }[] };
type Config = { badge: RuleBadge; rule: BadgeRule };
type Eligible = { userId: string; coachName: string; badgeId: string };

export function parseBadgeRule(raw: string | null): BadgeRule | null {
  if (!raw) return null;
  try { const r = ruleSchema.safeParse(JSON.parse(raw)); return r.success ? r.data : null; }
  catch { return null; }
}

async function coachMetrics(coach: Coach, configs: Config[], now: Date): Promise<BadgeMetrics> {
  const values: BadgeMetrics = {
    accountDays: Math.max(0, Math.floor((now.getTime() - coach.createdAt.getTime()) / 86400000)),
    ...(coach.leaderboardStatus === "visible" ? { elo: coach.eloRating } : {}),
  };
  if (configs.some(c => c.rule.conditions.some(condition => !ACCOUNT_METRICS.has(condition.metric)))) {
    const stats = await computeCoachMatchStats(coach.id, true);
    return { ...values, ...stats, rostersPlayed: stats.rostersPlayed.size };
  }
  return values;
}

/** All existing rows, including revoked and expired awards, prevent automatic re-grants. */
export async function scanBadgeRules(configs: Config[], cursor?: string, now = new Date(), skipErrors = false) {
  if (!configs.length) return { scanned: 0, eligible: [] as Eligible[], nextCursor: null as string | null };
  const ids = configs.map(c => c.badge.id);
  const rows = await prisma.user.findMany({
    where: { valid: true, deletedAt: null, ...(cursor ? { id: { gt: cursor } } : {}) },
    orderBy: { id: "asc" }, take: PAGE_SIZE + 1,
    select: { id: true, coachName: true, createdAt: true, eloRating: true, leaderboardStatus: true,
      coachBadges: { where: { badgeId: { in: ids } }, select: { badgeId: true } } },
  }) as Coach[];
  const page = rows.slice(0, PAGE_SIZE);
  const eligible: Eligible[] = [];
  for (const coach of page) {
    const held = new Set(coach.coachBadges.map(a => a.badgeId));
    const remaining = configs.filter(c => !held.has(c.badge.id));
    if (!remaining.length) continue;
    let values: BadgeMetrics;
    try { values = await coachMetrics(coach, remaining, now); }
    catch (e) {
      if (!skipErrors) throw e;
      serverLog.error("[badge-rules] statistiques indisponibles pour " + coach.id, e);
      continue;
    }
    for (const config of remaining) {
      if (matchesBadgeRule(config.rule, values)) eligible.push({ userId: coach.id, coachName: coach.coachName, badgeId: config.badge.id });
    }
  }
  return { scanned: page.length, eligible, nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null };
}

export async function awardRuleBadge(config: Config, userId: string, adminId: string | null): Promise<boolean> {
  try {
    return await prisma.$transaction(async (tx: any) => {
      // Recheck the configuration and account; an archived or changed rule must not grant.
      const current = await tx.badge.findFirst({ where: {
        id: config.badge.id, archived: false, updatedAt: config.badge.updatedAt,
        ruleDefinition: config.badge.ruleDefinition, ...(adminId === null ? { ruleEnabled: true } : {}),
      }, select: { id: true } });
      if (!current || !await tx.user.findFirst({ where: { id: userId, valid: true, deletedAt: null }, select: { id: true } })) return false;
      const award = await tx.userBadge.create({ data: {
        userId, badgeId: config.badge.id, source: "rule", awardedById: adminId,
        reason: "Règle automatique : " + config.badge.slug,
      } });
      await recordAdminAction(tx, { userId: adminId, action: "badge.rule.grant", entity: "UserBadge", entityId: award.id,
        newValue: { userId, badgeId: config.badge.id, rule: config.rule } });
      return true;
    });
  } catch (e: unknown) {
    if ((e as { code?: string } | null)?.code === "P2002") return false;
    throw e;
  }
}

export async function processBadgeRulePage(configs: Config[], cursor: string | undefined, adminId: string | null, apply: boolean) {
  const result = await scanBadgeRules(configs, cursor, new Date(), adminId === null);
  let granted = 0;
  if (apply) {
    for (const entry of result.eligible) {
      const config = configs.find(c => c.badge.id === entry.badgeId)!;
      if (await awardRuleBadge(config, entry.userId, adminId)) granted++;
    }
  }
  return { ...result, granted };
}

// Cursor advances only after a successful page. Each cycle starts again at the first coach.
let sweepCursor: string | undefined;
export async function sweepAutomaticBadges(): Promise<void> {
  const badges = await prisma.badge.findMany({
    where: { archived: false, ruleEnabled: true, ruleDefinition: { not: null } },
    orderBy: { id: "asc" },
  }) as RuleBadge[];
  const configs: Config[] = [];
  for (const badge of badges) {
    const rule = parseBadgeRule(badge.ruleDefinition);
    if (rule) configs.push({ badge, rule });
    else serverLog.error("[badge-rules] règle invalide " + badge.id);
  }
  if (!configs.length) { sweepCursor = undefined; return; }
  const result = await processBadgeRulePage(configs, sweepCursor, null, true);
  sweepCursor = result.nextCursor ?? undefined;
}
