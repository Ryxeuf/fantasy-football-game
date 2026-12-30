import { prisma } from "../prisma";
import { ruleSchema, isCompetitionBadgeMetric, type BadgeRule } from "../schemas/badge-rule.schemas";
import { computeCoachMatchStats } from "./achievements";
import { matchesBadgeRule, type BadgeMetrics } from "./badge-rule-evaluation";
import { notifyCoachBadgeAward } from "./badge-notifications";
import { recordAdminAction } from "./audit-log";
import { serverLog } from "../utils/server-log";
import { isKofiBadgeMetric, isKofiBadgeRule, summarizeKofiBadgePayments, type KofiBadgePayment } from "./kofi-badge-metrics";

import { createCompetitionBadgeCache } from "./competition-badge-metrics";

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

async function coachMetrics(coach: Coach, configs: Config[], now: Date, competitionMetrics = createCompetitionBadgeCache()): Promise<BadgeMetrics> {
  const values: BadgeMetrics = {
    accountDays: Math.max(0, Math.floor((now.getTime() - coach.createdAt.getTime()) / 86400000)),
    ...(coach.leaderboardStatus === "visible" ? { elo: coach.eloRating } : {}),
  };
  if (configs.some(c => isKofiBadgeRule(c.rule))) {
    const rows = await prisma.kofiTransaction.findMany({
      where: { userId: coach.id, type: { in: ["Donation", "Subscription"] }, amountCents: { gt: 0 } },
      select: { type: true, isSubscriptionPayment: true, amountCents: true },
    }) as KofiBadgePayment[];
    Object.assign(values, summarizeKofiBadgePayments(rows));
  }
  if (configs.some(c => c.rule.conditions.some(condition => isCompetitionBadgeMetric(condition.metric)))) {
    values.competitions = await competitionMetrics(coach.id, configs.map(c => c.rule));
  }
  if (configs.some(c => c.rule.conditions.some(condition => !isCompetitionBadgeMetric(condition.metric) && !ACCOUNT_METRICS.has(condition.metric) && !isKofiBadgeMetric(condition.metric)))) {
    const stats = await computeCoachMatchStats(coach.id, true);
    return { ...values, ...stats, rostersPlayed: stats.rostersPlayed.size };
  }
  return values;
}

// A Ko-fi distinction always requires at least one actual linked support payment,
 // even if an administrator chooses an OR rule or a zero threshold.
function eligibleForRule(rule: BadgeRule, metrics: BadgeMetrics): boolean {
  if (isKofiBadgeRule(rule) && !(Number(metrics.kofiSupportPayments) > 0)) return false;
  return matchesBadgeRule(rule, metrics);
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
  const competitionMetrics = createCompetitionBadgeCache();
  for (const coach of page) {
    const held = new Set(coach.coachBadges.map(a => a.badgeId));
    const remaining = configs.filter(c => !held.has(c.badge.id));
    if (!remaining.length) continue;
    let values: BadgeMetrics;
    try { values = await coachMetrics(coach, remaining, now, competitionMetrics); }
    catch (e) {
      if (!skipErrors) throw e;
      serverLog.error("[badge-rules] statistiques indisponibles pour " + coach.id, e);
      continue;
    }
    for (const config of remaining) {
      if (eligibleForRule(config.rule, values)) eligible.push({ userId: coach.id, coachName: coach.coachName, badgeId: config.badge.id });
    }
  }
  return { scanned: page.length, eligible, nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null };
}

export async function awardRuleBadge(config: Config, userId: string, adminId: string | null): Promise<boolean> {
  try {
    const granted = await prisma.$transaction(async (tx: any) => {
      // Recheck the configuration and account; an archived or changed rule must not grant.
      const current = await tx.badge.findFirst({ where: {
        id: config.badge.id, archived: false, updatedAt: config.badge.updatedAt,
        ruleDefinition: config.badge.ruleDefinition, ...(adminId === null ? { ruleEnabled: true } : {}),
      }, select: { id: true, title: true, isPublic: true } });
      if (!current || !await tx.user.findFirst({ where: { id: userId, valid: true, deletedAt: null }, select: { id: true } })) return false;
      const award = await tx.userBadge.create({ data: {
        userId, badgeId: config.badge.id, source: isKofiBadgeRule(config.rule) ? "kofi" : "rule", awardedById: adminId,
        reason: "Règle automatique : " + config.badge.slug,
      } });
      await recordAdminAction(tx, { userId: adminId, action: "badge.rule.grant", entity: "UserBadge", entityId: award.id,
        newValue: { userId, badgeId: config.badge.id, rule: config.rule } });
      return current;
    });
    if (!granted) return false;
    await notifyCoachBadgeAward(userId, granted);
    return true;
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
  const configs = await readActiveBadgeRules();
  if (!configs.length) { sweepCursor = undefined; return; }
  const result = await processBadgeRulePage(configs, sweepCursor, null, true);
  sweepCursor = result.nextCursor ?? undefined;
}

async function readActiveBadgeRules(): Promise<Config[]> {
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
  return configs;
}

/** Evaluate only linked coach and active Ko-fi rules after the payment commits.
 * The periodic sweep recovers from failures, old transactions and later rule changes.
 */
export async function evaluateKofiBadgesForCoach(userId: string): Promise<void> {
  const configs = (await readActiveBadgeRules()).filter(c => isKofiBadgeRule(c.rule));
  if (!configs.length) return;
  const coach = await prisma.user.findFirst({
    where: { id: userId, valid: true, deletedAt: null },
    select: { id: true, coachName: true, createdAt: true, eloRating: true, leaderboardStatus: true,
      coachBadges: { where: { badgeId: { in: configs.map(c => c.badge.id) } }, select: { badgeId: true } } },
  }) as Coach | null;
  if (!coach) return;
  const held = new Set(coach.coachBadges.map(a => a.badgeId));
  const remaining = configs.filter(c => !held.has(c.badge.id));
  if (!remaining.length) return;
  const metrics = await coachMetrics(coach, remaining, new Date());
  for (const config of remaining) {
    if (eligibleForRule(config.rule, metrics)) await awardRuleBadge(config, coach.id, null);
  }
}

/** Best effort after commit: a badge DB failure must never fail payment or login.
 * Do not log raw payment data.
 */
export async function safelyEvaluateKofiBadges(userId: string): Promise<void> {
  try { await evaluateKofiBadgesForCoach(userId); }
  catch { serverLog.error("[badge-rules] évaluation Ko-fi indisponible pour le coach " + userId); }
}
