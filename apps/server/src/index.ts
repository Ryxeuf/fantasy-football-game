import express from "express";
import cors from "cors";
import compression from "compression";
import bodyParser from "body-parser";
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { BLOG_PUBLIC_PATH, getBlogUploadDir } from "./utils/blog-upload";
import {
  TEAM_LOGO_PUBLIC_PATH,
  getTeamLogoUploadDir,
} from "./utils/team-logo-upload";
import {
  PLAYER_IMAGE_PUBLIC_PATH,
  getPlayerImageUploadDir,
} from "./utils/player-image-upload";
import {
  COMPETITION_DOCUMENT_PUBLIC_PATH,
  getCompetitionDocumentUploadDir,
} from "./utils/competition-document-upload";
import authRoutes from "./routes/auth";
import authPrivacyRoutes from "./routes/auth-privacy";
import authRefreshRoutes from "./routes/auth-refresh";
import matchRoutes from "./routes/match";
import adminRoutes from "./routes/admin";
import adminDataRoutes from "./routes/admin-data";
import adminTournamentRulesetRoutes from "./routes/admin-tournament-rulesets";
import {
  adminRegionalLeaguesRouter,
  adminSpecialRulesRouter,
} from "./routes/admin-team-rules";
import adminInducementRoutes from "./routes/admin-inducements";
import adminAdvancementCostRoutes from "./routes/admin-advancement-costs";
import publicTournamentRulesetRoutes from "./routes/public-tournament-rulesets";
import adminLeaguesRoutes from "./routes/admin-leagues";
import adminCupsRoutes from "./routes/admin-cups";
import adminMatchSheetsRoutes from "./routes/admin-match-sheets";
import competitionDocumentRoutes from "./routes/competition-documents";
import competitionBlogRoutes from "./routes/competition-blog";
import {
  COMPETITION_BLOG_PUBLIC_PATH,
  getCompetitionBlogUploadDir,
} from "./utils/competition-blog-upload";
import adminCompetitionDocumentRoutes from "./routes/admin-competition-documents";
import adminAnalyticsRoutes from "./routes/admin-analytics";
import adminSimRoutes from "./routes/admin-sim";
import adminSimReplaysRoutes from "./routes/admin-sim-replays";
import adminWalletRoutes from "./routes/admin-wallet";
import adminCrownsRoutes from "./routes/admin-crowns";
import adminTeamJournalRoutes from "./routes/admin-team-journal";
import adminApiKeysRoutes from "./routes/admin-api-keys";
import adminUtilitiesRoutes from "./routes/admin-utilities";
import adminProSeasonRoutes from "./routes/admin-pro-season";
import adminProTestSeasonRoutes from "./routes/admin-pro-test-season";
import adminProTeamRoutes from "./routes/admin-pro-team";
import adminProRosterRoutes from "./routes/admin-pro-roster";
import adminProTournamentRoutes from "./routes/admin-pro-tournament";
import proPredictionLeaguesRoutes from "./routes/pro-prediction-leagues";
import proSurvivorRoutes from "./routes/pro-survivor";
import {
  userRouter as gazetteCommentsUserRouter,
  adminRouter as gazetteCommentsAdminRouter,
} from "./routes/pro-gazette-comments";
import userRoutes from "./routes/user";
import teamRoutes from "./routes/team";
import teamAdvancementRoutes from "./routes/team-advancement";
import starPlayersRoutes from "./routes/star-players";
import publicSkillsRoutes from "./routes/public-skills";
import publicRostersRoutes from "./routes/public-rosters";
import publicPositionsRoutes from "./routes/public-positions";
import publicBlogRoutes from "./routes/public-blog";
import publicStatsRoutes from "./routes/public-stats";
import publicNewsTickerRoutes from "./routes/public-news-ticker";
import publicTeamsRoutes from "./routes/public-teams";
import adminBlogRoutes from "./routes/admin-blog";
import adminNflIngestRoutes from "./routes/admin-nfl-ingest";
import adminNflFantasyRoutes from "./routes/admin-nfl-fantasy";
import adminNflFantasyExplorerRoutes from "./routes/admin-nfl-fantasy-explorer";
import nflFantasyLeaguesRoutes from "./routes/nfl-fantasy-leagues";
import nflFantasyEntriesRoutes from "./routes/nfl-fantasy-entries";
import nflFantasyPlayersRoutes from "./routes/nfl-fantasy-players";
import nflFantasyDraftSessionsRoutes from "./routes/nfl-fantasy-draft-sessions";
import nflFantasyCyclesRoutes from "./routes/nfl-fantasy-cycles";
import nflFantasyTeamsRoutes from "./routes/nfl-fantasy-teams";
import nflFantasyPublicRoutes from "./routes/nfl-fantasy-public";
import cupRoutes from "./routes/cup";
import cupInvitationRoutes from "./routes/cup-invitation";
import cupRoundRoutes from "./routes/cup-rounds";
import cupMatchSheetRoutes from "./routes/cup-match-sheet";
import cupPoolRoutes from "./routes/cup-pools";
import cupPlayoffRoutes from "./routes/cup-playoffs";
import cupTeamRosterRoutes from "./routes/cup-team-roster";
import cupLeaderboardRoutes from "./routes/cup-leaderboards";
import cupPredictionRoutes from "./routes/cup-predictions";
import friendlyRoutes from "./routes/friendly";
import localMatchRoutes from "./routes/local-match";
import matchmakingRoutes from "./routes/matchmaking";
import leaderboardRoutes from "./routes/leaderboard";
import pushRoutes from "./routes/push";
import notificationRoutes from "./routes/notifications";
import emailDigestRoutes from "./routes/email-digest";
import diceThemeRoutes from "./routes/dice-theme";
import crownsRoutes from "./routes/crowns";
import adminDiceThemesRoutes from "./routes/admin-dice-themes";
import adminBadgesRoutes from "./routes/admin-badges";
import meBadgesRoutes from "./routes/me-badges";
import badgesRoutes from "./routes/badges";
import { invalidateDiceThemeCache } from "./services/dice-theme-repository";
import adminDigestRoutes from "./routes/admin-digest";
import friendsRoutes from "./routes/friends";
import careerStatsRoutes from "./routes/career-stats";
import achievementsRoutes from "./routes/achievements";
import coachRoutes from "./routes/coach";
import leagueRoutes from "./routes/league";
import leaguePlayoffEditRoutes from "./routes/league-playoff-edit";
import leagueCommissionerWithdrawalRoutes from "./routes/league-commissioner-withdrawal";
import leagueInvitationRoutes from "./routes/league-invitation";
import leaguePredictionsRoutes from "./routes/league-predictions";
import {
  cupLifecycleRouter,
  leagueLifecycleRouter,
} from "./routes/competition-lifecycle";
import leagueTestDataRoutes from "./routes/league-test-data";
import { tutorialRouter, adminTutorialRouter } from "./routes/tutorial";
import kofiRoutes from "./routes/kofi";
import { feedbackPublicRouter, feedbackAdminRouter } from "./routes/feedback";
import proLeagueRoutes from "./routes/pro-league";
import {
  userFeatureFlagsRouter,
  adminFeatureFlagsRouter,
} from "./routes/feature-flags";
import { requireFeatureFlag } from "./middleware/requireFeatureFlag";
import { maintenanceMode } from "./middleware/maintenance";
import {
  AI_TRAINING_FLAG,
  ONLINE_PLAY_FLAG,
  PLAY_MATCHMAKING_FLAG,
  FRIENDLY_FLAG,
  OFFLINE_MATCH_FLAG,
  COMPETITION_PDF_EXPORTS_FLAG,
  HOME_NEWS_TICKER_FLAG,
  DICE_THEMES_FLAG,
  CROWNS_FLAG,
  COMPETITION_BLOG_FLAG,
  invalidateFeatureFlagsCache,
} from "./services/featureFlags";
import dotenv from "dotenv";
import { execSync } from "node:child_process";
import { prisma } from "./prisma";
import { authRateLimiter, apiRateLimiter } from "./middleware/rateLimiter";
import { publicCache } from "./middleware/publicCache";
import { requestTiming } from "./middleware/requestTiming";
import { securityHeaders } from "./middleware/securityHeaders";
import { setupSocket } from "./socket";
import { CORS_ORIGINS } from "./config";
import { invalidateAllMemo } from "./utils/memoize-async";
import { serverLog, setServerLogImpl } from "./utils/server-log";
import { runOnceAtATime } from "./utils/cron-overlap-guard";
import { pinoServerLogImpl } from "./utils/pino-logger";
import { requestContext } from "./middleware/requestContext";
import { auditContext } from "./middleware/auditContext";
import { liveness, readiness } from "./utils/healthcheck";
import { appMetrics, metricsExposition } from "./utils/metrics";

dotenv.config({ path: "../../prisma/.env" });

// S25.1 — Branche pino comme implementation de serverLog en prod/dev. En
// test (TEST_SQLITE=1 ou NODE_ENV=test) on garde la delegation console.*
// pour ne pas casser les spies des suites existantes.
const inTestEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
if (!inTestEnv && process.env.LOG_FORMAT !== "console") {
  setServerLogImpl(pinoServerLogImpl);
}
// Si tests SQLite: pousser le schéma SQLite en mémoire partagée au démarrage.
// `--accept-data-loss` : la base est JETABLE (tests seulement), mais le CLI
// Prisma résout `file:memdb1` en un vrai fichier commité
// (`prisma/sqlite/memdb1`) — ajouter une contrainte unique à une table
// existante (ex. `User.nafNumber`) y déclenche l'avertissement de perte de
// données, le push échoue en silence et toute la suite tombe en 500.
if (process.env.TEST_SQLITE === "1") {
  const url =
    process.env.TEST_DATABASE_URL || "file:memdb1?mode=memory&cache=shared";
  try {
    execSync(
      `TEST_DATABASE_URL='${url}' npx prisma db push --schema prisma/sqlite/schema.prisma --skip-generate --accept-data-loss`,
      {
        stdio: "inherit",
        cwd: process.cwd(),
        env: { ...process.env, TEST_DATABASE_URL: url },
      },
    );
    serverLog.log(`SQLite schema pushed (TEST_DATABASE_URL=${url})`);
  } catch (e) {
    serverLog.error("Failed to push SQLite schema for tests", e);
  }
}

const API_PORT = parseInt(process.env.API_PORT || "8201", 10);

// Serveur Express API
const app = express();
// Trust le premier proxy (Traefik) pour obtenir la vraie IP client via X-Forwarded-For
app.set("trust proxy", 1);
// Security envelope (HSTS, X-Frame-Options, CSP, X-Content-Type-Options,
// Referrer-Policy). Must run before route handlers so the headers ship on
// every response, including 4xx/5xx. CSP defaults to Report-Only — set
// SECURITY_CSP_MODE=enforce once the report endpoint is wired.
app.use(securityHeaders());
app.use(cors({ origin: CORS_ORIGINS }));
// gzip/deflate/br responses over ~1KB. Team payloads with 11-16 players
// plus star players commonly exceed 50KB uncompressed.
app.use(compression());
// S25.1 — Correlation ID + per-request pino child logger. Mounted before
// requestTiming so the requestId is visible in slow-call warnings.
app.use(requestContext());
// Journal d'équipe : ouvre le contexte d'audit ambiant (corrélation =
// requestId). Monté juste après requestContext pour que TOUTE mutation
// d'équipe, quelle que soit la route, sache qui l'a déclenchée.
app.use(auditContext());
// Warn on any request that took >=500ms. Set REQUEST_LOG=1 to see every
// request (useful locally; stays off in prod to avoid log spam).
app.use(requestTiming(500));
app.use(bodyParser.json());

// Images du blog uploadées (cf. routes/admin-blog.ts `POST /upload`). Servies
// par le serveur Express lui-même : en prod les conteneurs web/server sont
// séparés, Next ne voit pas ces fichiers. Monté avant le rate limiter et le
// mode maintenance pour que l'affichage des images ne soit jamais bloqué.
// Noms de fichiers uniques => cache long immutable.
app.use(
  BLOG_PUBLIC_PATH,
  express.static(getBlogUploadDir(), {
    maxAge: "365d",
    immutable: true,
    fallthrough: true,
    index: false,
    // Ne jamais servir les sidecars de métadonnées (`.<image>.json`, cachés)
    // ni aucun dotfile : seuls les binaires d'images sont exposés publiquement.
    dotfiles: "ignore",
  }),
);

// Logos d'equipe uploades (cf. routes/team-logo-handlers.ts). Meme
// traitement que les images du blog : servis par Express (les conteneurs
// web/server sont separes en prod), avant le rate limiter et le mode
// maintenance, noms de fichiers uniques => cache long immutable.
app.use(
  TEAM_LOGO_PUBLIC_PATH,
  express.static(getTeamLogoUploadDir(), {
    maxAge: "365d",
    immutable: true,
    fallthrough: true,
    index: false,
    dotfiles: "ignore",
  }),
);

// Images de joueurs uploadees (cf. routes/player-image-handlers.ts) :
// meme traitement que les logos d'equipe.
app.use(
  PLAYER_IMAGE_PUBLIC_PATH,
  express.static(getPlayerImageUploadDir(), {
    maxAge: "365d",
    immutable: true,
    fallthrough: true,
    index: false,
    dotfiles: "ignore",
  }),
);

// Images des blogs de competition (cf. routes/competition-blog.ts) : un
// sous-dossier par competition, noms generes => cache long immutable.
app.use(
  COMPETITION_BLOG_PUBLIC_PATH,
  express.static(getCompetitionBlogUploadDir(), {
    maxAge: "365d",
    immutable: true,
    fallthrough: true,
    index: false,
    dotfiles: "ignore",
  }),
);

// Documents officiels des competitions (cf. routes/competition-documents.ts) :
// reglements PDF, calendriers, affiches. Meme traitement que les autres
// assets uploades (noms de fichiers uniques => cache long immutable), monte
// avant le rate limiter et le mode maintenance pour qu'un reglement reste
// telechargeable meme pendant une maintenance.
app.use(
  COMPETITION_DOCUMENT_PUBLIC_PATH,
  express.static(getCompetitionDocumentUploadDir(), {
    maxAge: "365d",
    immutable: true,
    fallthrough: true,
    index: false,
    dotfiles: "ignore",
  }),
);

// Rate limiting global sur toutes les routes API (100 req/min par IP)
app.use(apiRateLimiter);

// Sprint P (Lot P.A.1) — mode maintenance global. Kill-switch :
// 503 + Retry-After pour toutes les routes sauf /health/*, /admin/*
// et auth essentielles. Toggle via /admin/feature-flags.
app.use(maintenanceMode());

// Healthchecks S25.1 :
//  - /health      : alias retro-compatible vers liveness ({ok:true,status:"live"})
//  - /health/live : liveness pure (process up)
//  - /health/ready: readiness profond (ping DB, 503 si la DB est down)
const probeReadiness = readiness({
  dbPing: () => prisma.$queryRaw`SELECT 1`,
  timeoutMs: 1500,
});
app.get("/health", liveness);
app.get("/health/live", liveness);
app.get("/health/ready", probeReadiness);

// Pro League healthcheck (sprint 1.F.2). Sous-systeme observable :
// season, simRunner, gazette, bettingMarkets. 503 si "down", 200
// sinon (degraded compris : un orchestrateur qui veut un signal
// strict peut filtrer status='up').
app.get("/health/pro-league", async (_req, res) => {
  try {
    const { getProLeagueHealth } = await import("./services/pro-league-health");
    const out = await getProLeagueHealth();
    const code = out.status === "down" ? 503 : 200;
    res.status(code).json(out);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "unknown";
    serverLog.error(`[health/pro-league] failed: ${msg}`);
    res.status(503).json({ status: "down", error: "internal-error" });
  }
});

// Endpoint Prometheus (S25.3). Format texte standard, scrape par
// Prometheus qui le pousse ensuite vers Grafana LGTM.
//
// Audit round 10 (HIGH) : avant, /metrics etait publiquement reachable
// sans auth. Permettait de fingerprint la version Node (CVE targeting),
// le heap, les connexions WS actives, la profondeur de la queue
// matchmaking. Maintenant : bearer token via env `METRICS_BEARER_TOKEN`.
// Si la variable n'est pas definie, le endpoint reste accessible
// (compat dev local) ; en prod un missing token doit etre traite
// comme misconfig deployment.
app.get("/metrics", async (req, res, next) => {
  try {
    const expectedToken = process.env.METRICS_BEARER_TOKEN;
    if (expectedToken) {
      const auth = req.header("authorization") || "";
      const provided = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      const expectedBuf = Buffer.from(expectedToken, "utf8");
      const providedBuf = Buffer.from(provided, "utf8");
      const ok =
        expectedBuf.length === providedBuf.length &&
        timingSafeEqual(expectedBuf, providedBuf);
      if (!ok) {
        res.status(401).type("text/plain").send("Unauthorized");
        return;
      }
    }
    const body = await metricsExposition(appMetrics.registry);
    res.setHeader("Content-Type", appMetrics.registry.contentType);
    res.send(body);
  } catch (err) {
    next(err);
  }
});

// Rate limiting strict uniquement sur login/register/refresh (anti brute-force)
app.use("/auth/login", authRateLimiter);
app.use("/auth/register", authRateLimiter);
app.use("/auth/refresh", authRateLimiter);
app.use("/auth", authRefreshRoutes);
app.use("/auth", authPrivacyRoutes);
app.use("/auth", authRoutes);
app.use("/match", requireFeatureFlag(ONLINE_PLAY_FLAG), matchRoutes);
// Recherche transversale du journal d'equipe (toutes equipes confondues).
// Monte AVANT `/admin` : sinon le routeur admin generique capte le prefixe,
// rejoue `authUser`+`adminOnly` puis retombe ici par `next()` — meme
// resultat, mais deux passes d'authentification pour rien.
app.use("/admin/team-journal", adminTeamJournalRoutes);
// Clés API d'administration (change OpenSpec `admin-api-keys`).
app.use("/admin/api-keys", adminApiKeysRoutes);
app.use("/admin/badges", adminBadgesRoutes);
app.use("/me/badges", meBadgesRoutes);
app.use("/badges", badgesRoutes);
app.use("/admin", adminRoutes);
app.use("/admin/data", adminDataRoutes);
app.use("/admin/data/tournament-rulesets", adminTournamentRulesetRoutes);
// Lot 6.5 — catalogues de règles spéciales et de Ligues régionales, servis
// par la base et éditables en admin.
app.use("/admin/data/special-rules", adminSpecialRulesRouter);
app.use("/admin/data/regional-leagues", adminRegionalLeaguesRouter);
// Lot 6.1 — catalogue des Coups de Pouce (prix, plafonds, remises, conditions).
app.use("/admin/data/inducements", adminInducementRoutes);
// Lot 6.2 — barème d'avancement par édition (coûts PSP + surcoûts de VE).
app.use("/admin/data/advancement-costs", adminAdvancementCostRoutes);
app.use("/user", userRoutes);
app.use("/team", teamRoutes);
// L2.B.3 — routes level-up Jeu en Ligue. Mountees sur /team aussi
// pour partager le namespace, mais dans un router separe pour ne pas
// gonfler `routes/team.ts` qui depasse deja 2000 lignes.
app.use("/team", teamAdvancementRoutes);
app.use("/star-players", starPlayersRoutes);
// Public reference data: cache for 1h with 24h stale-while-revalidate.
app.use("/api", publicCache(), publicSkillsRoutes);
app.use("/api", publicCache(), publicTournamentRulesetRoutes);
app.use("/api", publicCache(), publicRostersRoutes);
app.use("/api", publicCache(), publicPositionsRoutes);
app.use("/api", publicCache(), publicBlogRoutes);
app.use("/api", publicCache(), publicStatsRoutes);
// Bandeau d'actualité de la home : gaté par `home_news_ticker` DANS le
// routeur (la réponse dépend de l'appelant => cache privé, pas publicCache).
app.use("/api", publicNewsTickerRoutes);
app.use("/api", publicCache(), publicTeamsRoutes);
app.use("/api/admin/blog", adminBlogRoutes);
// Invitations montées AVANT cupRoutes : les routes littérales
// (/cup/invitations/..., /cup/me/..., /cup/coaches/...) ne doivent pas être
// shadowées par `/:id` de cupRoutes.
app.use("/cup", cupInvitationRoutes);
// Archivage / suppression par le commissaire (POST /cup/:id/archive,
// DELETE /cup/:id) : monté avant le routeur historique, qui ne définit
// aucune de ces deux routes.
app.use("/cup", cupLifecycleRouter);
// Rondes : `/cup/:id/rounds` et `/cup/pairings/...`, montées avant
// `cupRoutes` dont le `GET /:id` avalerait `/pairings`.
app.use("/cup", cupRoundRoutes);
// Feuille de match de coupe : mêmes handlers que la ligue (cf.
// `routes/cup-match-sheet`), montée avant `cupRoutes` pour la même raison.
app.use("/cup", cupMatchSheetRoutes);
// Poules : `/cup/:id/pools` et `/cup/pools/:poolId`, montées avant
// `cupRoutes` pour la même raison que ci-dessus.
app.use("/cup", cupPoolRoutes);
// Play-offs : `/cup/:id/playoffs...`, montés avant `cupRoutes`.
app.use("/cup", cupPlayoffRoutes);
// Fiche de roster d'un inscrit : `/cup/:id/teams/:teamId/roster-view`.
app.use("/cup", cupTeamRosterRoutes);
// Statistiques à la demande : `/cup/:id/leaderboards?topN=`.
app.use("/cup", cupLeaderboardRoutes);
// Pronostics : `/cup/:id/predictions…`, `/cup/pairings/:id/prediction…`,
// `/cup/rounds/:id/predictions/close`, `/cup/:id/predictions-scope`.
app.use("/cup", cupPredictionRoutes);
app.use("/cup", cupRoutes);
app.use("/friendly", requireFeatureFlag(FRIENDLY_FLAG), friendlyRoutes);
// Partie offline : gatee comme la partie en ligne. Le flag est OFF par
// defaut (cf. services/featureFlags.OFFLINE_MATCH_FLAG) — la saisie d'un
// resultat passe par la feuille de match. Le MODELE `LocalMatch` continue
// d'etre ecrit par le serveur (materialisation d'une feuille de coupe) :
// c'est l'API de saisie manuelle qui ferme, pas le stockage.
app.use(
  "/local-match",
  requireFeatureFlag(OFFLINE_MATCH_FLAG),
  localMatchRoutes,
);
app.use(
  "/matchmaking",
  requireFeatureFlag(ONLINE_PLAY_FLAG),
  matchmakingRoutes,
);
app.use(
  "/leaderboard",
  requireFeatureFlag(ONLINE_PLAY_FLAG),
  leaderboardRoutes,
);
app.use("/push", pushRoutes);
// Notifications internes (historique in-app, compteur de non lus du menu).
app.use("/notifications", notificationRoutes);
app.use("/email", emailDigestRoutes);
// Thème de dés du coach : gaté en entier (flag OFF => défaut pour tous).
app.use("/dice-themes", requireFeatureFlag(DICE_THEMES_FLAG), diceThemeRoutes);
// Couronnes (Crowns) du coach hors Pro League : solde + historique. L'achat de
// thème (`POST /dice-themes/:id/purchase`) est gaté en plus par ce flag.
app.use("/crowns", requireFeatureFlag(CROWNS_FLAG), crownsRoutes);
app.use("/admin/digest", adminDigestRoutes);
app.use("/friends", friendsRoutes);
app.use("/career-stats", careerStatsRoutes);
app.use("/achievements", achievementsRoutes);
app.use("/coach", publicCache(), coachRoutes);
// Archivage / suppression par le commissaire (POST /leagues/:id/archive,
// DELETE /leagues/:id) — cf. routes/competition-lifecycle.
app.use("/leagues", leagueLifecycleRouter);
// Édition d'un bracket de play-offs généré (réinitialiser, remplacer un
// qualifié) — cf. routes/league-playoff-edit.
app.use("/leagues", leaguePlayoffEditRoutes);
// Retrait d'une équipe par le commissaire en cours de saison (forfait ou
// annulation de ses rencontres restantes).
app.use("/leagues", leagueCommissionerWithdrawalRoutes);
app.use("/leagues", leagueRoutes);
// Pronostics sur les rencontres de ligue (portée, pronostics, classement,
// clôtures) — cf. routes/league-predictions.
app.use("/leagues", leaguePredictionsRoutes);
// Lot A — endpoints d'invitation (cree/liste/accepte/decline) et
// autocomplete coachs. Monte sous /leagues pour partager le prefixe.
app.use("/leagues", leagueInvitationRoutes);
// Dev only (404 en prod) — generation d'equipes de test pour une saison.
app.use("/leagues", leagueTestDataRoutes);
// S26 DoD — telemetrie tutoriel (mesure du KPI 80% completion).
app.use("/tutorial", tutorialRouter);
app.use("/admin/tutorial", adminTutorialRouter);
// Webhook Ko-fi : public (authentifié via `verification_token` dans le payload).
// Pas de rate limiter applicatif : Ko-fi doit pouvoir retenter.
app.use("/webhooks/kofi", kofiRoutes);
app.use("/api/feature-flags", userFeatureFlagsRouter);
app.use("/admin/feature-flags", adminFeatureFlagsRouter);
// L2.C.6 — admin leagues : reservation aux admins, route distincte
// pour ne pas polluer /admin (qui devient un sac fourre-tout).
app.use("/admin/leagues", adminLeaguesRoutes);
// Pendant de /admin/leagues pour les coupes (liste paginee + filtres).
app.use("/admin/cups", adminCupsRoutes);
// Supervision des feuilles de match (ligues et coupes).
app.use("/admin/match-sheets", adminMatchSheetsRoutes);
// Documents officiels des competitions (ligues et coupes) : un seul jeu de
// handlers pour les deux familles (`/api/competitions/:kind/...`).
app.use("/api/competitions", competitionDocumentRoutes);
// Blog d'une competition (ligue | coupe), derriere le flag `competition_blog`.
// Monte sur le chemin COMPLET pour que le gate ne couvre que le blog (et pas
// les documents officiels, servis sous le meme prefixe).
app.use(
  "/api/competitions/:kind/:competitionId/blog",
  requireFeatureFlag(COMPETITION_BLOG_FLAG),
  competitionBlogRoutes,
);
app.use("/admin/competition-documents", adminCompetitionDocumentRoutes);
app.use("/admin", adminAnalyticsRoutes);
app.use("/admin/sim", adminSimRoutes);
// Sprint Pro League 0.E.2 / 0.E.3 — exposition lecture seule des replays
// panel pour la validation C6-C9 du gate Phase 0 → Phase 1 (cf.
// docs/roadmap/sprints/pro-league-gate.md). Mountée sur un namespace
// distinct (`/admin/sim-replays`) pour éviter la double exécution du
// middleware d'auth qui se produirait si on imbriquait sous `/admin/sim`.
app.use("/admin/sim-replays", adminSimReplaysRoutes);
// Lot P.B.1 — admin wallet (audit financier strict). Mountee sur /admin
// pour avoir /admin/wallets/* et /admin/bets/*.
app.use("/admin", adminWalletRoutes);
// Couronnes : liste des wallets (avec / sans), création d'un wallet manquant,
// vue d'ensemble de la monnaie et journal global.
app.use("/admin", adminCrownsRoutes);
// Thèmes de dés : catalogue (libellés, prix, mise en vente) et cosmétiques de
// chaque coach (thèmes acquis, thème choisi). Les Crowns s'ajustent par
// `/admin/wallets/:userId/balance` ci-dessus.
app.use("/admin", adminDiceThemesRoutes);
// Utilitaires admin (seed, etc.) — endpoints idempotents avec audit log.
app.use("/admin/utilities", adminUtilitiesRoutes);

// Freeze Pro League — interrupteur maitre `PRO_LEAGUE_ENABLED` (defaut on).
// Quand =false : toutes les routes pro-league (user + admin) renvoient 404 et
// les crons pro-league plus bas sont court-circuites (guard `proLeagueEnabled`).
// Reversible : retirer la var d'env pour degeler. Voir
// docs/pro-league-freeze-2026-06-01.md.
const proLeagueEnabled = process.env.PRO_LEAGUE_ENABLED !== "false";
if (!proLeagueEnabled) {
  app.use(
    ["/pro-league", "/admin/pro-league", "/admin/gazette"],
    (_req, res) => {
      res.status(404).json({ error: "pro_league_frozen" });
    },
  );
}

// Lot P.B.3 — season factory Pro League (clone, reset standings, force
// forfeit, cancel season). Audit log strict sur toutes les actions.
app.use("/admin/pro-league", adminProSeasonRoutes);
// Branding teams Pro League (couleurs / motto / headline).
app.use("/admin/pro-league", adminProTeamRoutes);
// Gestion rosters Pro League (regen, replenish, retire joueur).
app.use("/admin/pro-league", adminProRosterRoutes);
// Lot P.B.2 — Tournois Pro League payants (sink Crowns).
app.use("/admin/pro-league", adminProTournamentRoutes);
// Sprint test-leagues — saisons Pro League de test (creation full +
// suppression cascade). Invisibles cote user.
app.use("/admin/pro-league/test-seasons", adminProTestSeasonRoutes);
// Feedback public : pas d'auth, captcha + rate limiter dedies dans le router.
app.use("/feedback", feedbackPublicRouter);
app.use("/pro-league", proLeagueRoutes);
// Sprint Q lot Q.D.1 — mini-leagues prediction privees.
app.use("/pro-league/prediction-leagues", proPredictionLeaguesRoutes);
// Sprint Q lot Q.D.2 — Survivor Pick'em hebdo.
app.use("/pro-league/survivor", proSurvivorRoutes);
// Sprint Q lot Q.B.2 — Commentaires Gazette.
app.use("/pro-league/gazette", gazetteCommentsUserRouter);
app.use("/admin/gazette", gazetteCommentsAdminRouter);
// Console admin : auth + role admin appliques dans le router.
app.use("/admin/feedback", feedbackAdminRouter);

// =============================================================================
// NFL Fantasy module (Phase 2.G) — routes admin + user-facing.
// =============================================================================
// Admin : ingestion nflverse/ESPN + mass actions (lock, settle).
app.use("/admin/nfl/ingest", adminNflIngestRoutes);
app.use("/admin/nfl-fantasy", adminNflFantasyRoutes);
app.use("/admin/nfl-fantasy", adminNflFantasyExplorerRoutes);
// User-facing : CRUD leagues + entries (roster/lineup/mercato).
app.use("/api/nfl-fantasy/leagues", nflFantasyLeaguesRoutes);
app.use("/api/nfl-fantasy/entries", nflFantasyEntriesRoutes);
app.use("/api/nfl-fantasy/players", nflFantasyPlayersRoutes);
app.use("/api/nfl-fantasy/draft-sessions", nflFantasyDraftSessionsRoutes);
app.use("/api/nfl-fantasy/cycles", nflFantasyCyclesRoutes);
app.use("/api/nfl-fantasy/teams", nflFantasyTeamsRoutes);
app.use("/api/nfl-fantasy/public", nflFantasyPublicRoutes);

// Endpoint public de reset pour tests (uniquement en TEST_SQLITE=1)
if (process.env.TEST_SQLITE === "1") {
  app.post("/__test/reset", async (_req, res) => {
    // Ordre de suppression des entités pour respecter les FK:
    //   turn → teamSelection → _MatchToUser → match → teamPlayer → team → user
    // Chaque étape est isolée dans un try/catch pour que les entités
    // facultatives (modèles présents uniquement dans le schéma Postgres)
    // n'empêchent pas le reset.
    const safe = async (label: string, fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        serverLog.warn(`[__test/reset] ${label}: ${msg.slice(0, 160)}`);
      }
    };
    try {
      await safe("turn", () => prisma.turn.deleteMany({}));
      await safe(
        "matchQueue",
        () => (prisma as any).matchQueue?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe("teamSelection", () => prisma.teamSelection.deleteMany({}));
      await safe("_MatchToUser", () =>
        (prisma as any).$executeRawUnsafe('DELETE FROM "_MatchToUser"'),
      );
      await safe("match", () => prisma.match.deleteMany({}));
      // Blog des competitions : cascade depuis League/Cup, retire d'abord
      // (reactions et commentaires, puis articles) pour la meme raison que les
      // documents officiels ci-dessous.
      for (const model of [
        "competitionPostReaction",
        "competitionPostComment",
        "competitionPost",
      ]) {
        await safe(
          model,
          () => (prisma as any)[model]?.deleteMany?.({}) ?? Promise.resolve(),
        );
      }
      // Documents officiels : cascade depuis League/Cup, mais on les retire
      // explicitement pour que le reset reste deterministe quel que soit le
      // mode referentiel du connecteur.
      await safe(
        "competitionDocument",
        () =>
          (prisma as any).competitionDocument?.deleteMany?.({}) ??
          Promise.resolve(),
      );
      // Pronostics : cascadent depuis LeaguePairing et User, retirés d'abord
      // pour la même raison que les feuilles ci-dessous.
      await safe(
        "competitionPrediction",
        () =>
          (prisma as any).competitionPrediction?.deleteMany?.({}) ??
          Promise.resolve(),
      );
      // Feuilles de match : elles cascadent depuis LeaguePairing ET depuis
      // CupPairing (rattachement polymorphe), mais on les retire d'abord pour
      // que le reset reste deterministe quel que soit le mode referentiel du
      // connecteur (les cascades sont emulees cote SQLite).
      await safe(
        "leagueMatchEvent",
        () =>
          (prisma as any).leagueMatchEvent?.deleteMany?.({}) ??
          Promise.resolve(),
      );
      await safe(
        "leagueMatchSheet",
        () =>
          (prisma as any).leagueMatchSheet?.deleteMany?.({}) ??
          Promise.resolve(),
      );
      // League hierarchy: participants/rounds cascade from seasons; seasons
      // and leagues must be removed before users (creatorId is RESTRICT).
      await safe(
        "leagueRound",
        () =>
          (prisma as any).leagueRound?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe(
        "leagueParticipant",
        () =>
          (prisma as any).leagueParticipant?.deleteMany?.({}) ??
          Promise.resolve(),
      );
      await safe(
        "leagueSeason",
        () =>
          (prisma as any).leagueSeason?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe(
        "league",
        () => (prisma as any).league?.deleteMany?.({}) ?? Promise.resolve(),
      );
      // Rondes de coupe (cascade depuis Cup, purge explicite pour rester
      // deterministe) puis matchs locaux (FK RESTRICT vers Team/User).
      await safe(
        "cupPairing",
        () => (prisma as any).cupPairing?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe(
        "cupRound",
        () => (prisma as any).cupRound?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe(
        "localMatchAction",
        () =>
          (prisma as any).localMatchAction?.deleteMany?.({}) ??
          Promise.resolve(),
      );
      await safe(
        "localMatch",
        () => (prisma as any).localMatch?.deleteMany?.({}) ?? Promise.resolve(),
      );
      // Cup hierarchy (creator is RESTRICT vs User).
      await safe(
        "cupParticipant",
        () =>
          (prisma as any).cupParticipant?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe(
        "cup",
        () => (prisma as any).cup?.deleteMany?.({}) ?? Promise.resolve(),
      );
      // UserAchievement + Friendship cascade on User, but deleting explicitly
      // avoids surprises if cascade rules change.
      await safe(
        "userAchievement",
        () =>
          (prisma as any).userAchievement?.deleteMany?.({}) ??
          Promise.resolve(),
      );
      await safe(
        "friendship",
        () => (prisma as any).friendship?.deleteMany?.({}) ?? Promise.resolve(),
      );
      // Notifications internes : pas de FK dans le miroir sqlite, purge
      // explicite pour qu'un compteur de non lus ne fuie pas entre specs.
      await safe(
        "notification",
        () =>
          (prisma as any).notification?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe("teamPlayer", () => prisma.teamPlayer.deleteMany({}));
      await safe("team", () => prisma.team.deleteMany({}));
      // Feedback public : pas de FK vers User, on peut wiper a tout moment.
      await safe(
        "feedback",
        () => (prisma as any).feedback?.deleteMany?.({}) ?? Promise.resolve(),
      );
      // Thèmes de dés : acquisitions (cascade avec l'utilisateur, explicite
      // ici) et catalogue édité en admin, qui fuirait sinon d'une spec à
      // l'autre (prix, mise en vente).
      await safe(
        "userDiceTheme",
        () => (prisma as any).userDiceTheme?.deleteMany?.({}) ?? Promise.resolve(),
      );
      await safe(
        "diceTheme",
        () => (prisma as any).diceTheme?.deleteMany?.({}) ?? Promise.resolve(),
      );
      invalidateDiceThemeCache();
      // Registre des récompenses en Couronnes (`crowns-earning`) : cascade
      // avec l'utilisateur, explicite ici comme les thèmes de dés.
      await safe(
        "crownsReward",
        () => (prisma as any).crownsReward?.deleteMany?.({}) ?? Promise.resolve(),
      );
      // Clés API d'administration (`admin-api-keys`) : cascade avec
      // l'utilisateur, explicite ici comme les récompenses.
      await safe("apiKey", () => prisma.apiKey.deleteMany({}));
      await safe("user", () => prisma.user.deleteMany({}));
      // Reference data caches (memoizeAsync) survive the DB wipe and would
      // otherwise serve stale `[]` lists to the next test. Drop everything.
      invalidateAllMemo();
      return res.json({ ok: true });
    } catch (e: any) {
      serverLog.error(e);
      return res.status(500).json({ error: e?.message || "reset failed" });
    }
  });

  // Seed d'utilisateurs de test : endpoint dédié aux tests E2E qui crée
  // un compte déjà validé (bypass de la modération admin).
  app.post("/__test/seed-user", async (req, res) => {
    try {
      const {
        email,
        password,
        name,
        role,
        valid,
        leaderboardStatus,
        rankedMatches,
      } = req.body as {
        email?: string;
        password?: string;
        name?: string;
        role?: string;
        valid?: boolean;
        leaderboardStatus?: "visible" | "hidden_admin";
        /**
         * Nombre de `EloSnapshot` a creer pour ce user (default 0). Sert aux
         * specs E2E qui veulent simuler un coach ayant joue des matches
         * ranked (le leaderboard filtre sur `eloSnapshots: { some: {} }`).
         */
        rankedMatches?: number;
      };
      if (!email || !password) {
        return res.status(400).json({ error: "email et password requis" });
      }

      const bcrypt = await import("bcryptjs");
      const passwordHash = await bcrypt.default.hash(password, 4);

      const displayName = name || email.split("@")[0];
      const effectiveRole = role ?? "user";
      // `valid` et `roles` sont normalises pour rester compatibles avec les
      // deux schemas (Postgres: Boolean / String[], SQLite: Boolean / String
      // JSON). Par defaut un user de test est valide pour que les suites
      // existantes continuent de passer sans modification.
      const update: Record<string, unknown> = { passwordHash };
      if (typeof valid === "boolean") update.valid = valid;
      if (typeof role === "string") {
        // `roles` PRIME sur `role` a la lecture (cf. `adminOnly`, qui lit
        // `normalizeRoles(user.roles ?? user.role)`). N'ecrire que `role`
        // laissait donc un compte deja cree conserver ses anciens droits :
        // promouvoir un utilisateur existant en admin ne faisait rien. La
        // branche `create` ecrivait bien les deux — on aligne l'update.
        update.role = role;
        update.roles = JSON.stringify([role]);
      }
      if (typeof leaderboardStatus === "string") {
        update.leaderboardStatus = leaderboardStatus;
      }
      const user = await prisma.user.upsert({
        where: { email },
        update,
        create: {
          email,
          passwordHash,
          name: displayName,
          coachName: displayName,
          role: effectiveRole,
          roles: JSON.stringify([effectiveRole]),
          ...(typeof valid === "boolean" ? { valid } : {}),
          ...(typeof leaderboardStatus === "string"
            ? { leaderboardStatus }
            : {}),
        },
      });

      const snapshots =
        typeof rankedMatches === "number" && rankedMatches > 0
          ? Math.min(Math.trunc(rankedMatches), 100)
          : 0;
      if (snapshots > 0) {
        // Cree des snapshots avec des `recordedAt` ordonnes pour eviter les
        // collisions de timestamp si deux snapshots sont crees dans la meme ms.
        const baseTime = Date.now() - snapshots * 60_000;
        await Promise.all(
          Array.from({ length: snapshots }).map((_, i) =>
            prisma.eloSnapshot.create({
              data: {
                userId: user.id,
                rating: 1000,
                delta: 0,
                recordedAt: new Date(baseTime + i * 60_000),
              },
            }),
          ),
        );
      }

      return res.json({ id: user.id, email: user.email, name: user.name });
    } catch (e: any) {
      serverLog.error(e);
      return res.status(500).json({ error: e?.message || "seed-user failed" });
    }
  });

  // Seed d'équipe minimale (11 linemen) pour les tests E2E.
  // Contourne /team/create-from-roster qui fait des includes incompatibles
  // avec le schéma SQLite de test (starPlayers, etc.).
  app.post("/__test/seed-team", async (req, res) => {
    try {
      const { ownerId, name, roster, rerolls } = req.body as {
        ownerId?: string;
        name?: string;
        roster?: "skaven" | "lizardmen" | "orc" | "undead" | "nurgle";
        /** Relances : pour opposer des équipes de VEA différentes. */
        rerolls?: number;
      };
      if (!ownerId || !name || !roster) {
        return res
          .status(400)
          .json({ error: "ownerId, name et roster requis" });
      }
      if (
        roster !== "skaven" &&
        roster !== "lizardmen" &&
        roster !== "orc" &&
        roster !== "undead" &&
        roster !== "nurgle"
      ) {
        return res.status(400).json({
          error: "roster doit être skaven, lizardmen, orc, undead ou nurgle",
        });
      }

      const team = await prisma.team.create({
        data: {
          ownerId,
          name,
          roster,
          teamValue: 1000,
          initialBudget: 1000,
          treasury: 0,
          rerolls:
            Number.isInteger(rerolls) && (rerolls as number) >= 0
              ? (rerolls as number)
              : 0,
          cheerleaders: 0,
          assistants: 0,
          apothecary: false,
        },
      });

      // 11 linemen génériques, stats de base. Les Orques, les Morts-Vivants
      // et les Nurgle portent le slug réel de leur Trois-quart (poste seedé
      // par /__test/seed-rosters) : c'est lui que lisent la valeur d'équipe,
      // les journaliers et le joueur relevé (Maîtres de la Non-vie,
      // Contagieux — les Pourris portent le Trait).
      const LINEMAN_BY_ROSTER: Record<
        string,
        {
          position: string;
          ma: number;
          ag: number;
          pa: number;
          av: number;
          skills: string;
        }
      > = {
        orc: {
          position: "orc_trois_quart_orque",
          ma: 5,
          ag: 3,
          pa: 4,
          av: 10,
          skills: "",
        },
        undead: {
          position: "undead_trois_quart_zombie",
          ma: 4,
          ag: 4,
          pa: 6,
          av: 9,
          skills: "regeneration",
        },
        nurgle: {
          position: "nurgle_trois_quart_putrescent",
          ma: 5,
          ag: 4,
          pa: 6,
          av: 9,
          skills: "contagieux,decay",
        },
      };
      const lineman = LINEMAN_BY_ROSTER[roster] ?? {
        position: "Lineman",
        ma: 6,
        ag: 3,
        pa: 4,
        av: 9,
        skills: "",
      };
      const players = Array.from({ length: 11 }, (_, i) => ({
        teamId: team.id,
        name: `${name} ${i + 1}`,
        position: lineman.position,
        number: i + 1,
        ma: lineman.ma,
        st: 3,
        ag: lineman.ag,
        pa: lineman.pa,
        av: lineman.av,
        skills: lineman.skills,
      }));
      await prisma.teamPlayer.createMany({ data: players });

      return res.json({ id: team.id, name: team.name, roster: team.roster });
    } catch (e: any) {
      serverLog.error(e);
      return res.status(500).json({ error: e?.message || "seed-team failed" });
    }
  });

  // Seed des rosters + linemen de test. Nécessaire pour que
  // `getLinemanStats` (utilisé par `addJourneymen` pendant la phase
  // pré-match) trouve une position lineman à appliquer aux journeymen.
  // Seed minimal de skills pour les tests E2E qui exercent /api/skills.
  // Couvre deux catégories (General, Agility) et les deux rulesets pour
  // valider le filtrage. Idempotent via upsert sur le composite slug+ruleset.
  app.post("/__test/seed-skills", async (_req, res) => {
    try {
      const skills: Array<{
        slug: string;
        nameFr: string;
        nameEn: string;
        category: string;
      }> = [
        {
          slug: "block",
          nameFr: "Blocage",
          nameEn: "Block",
          category: "General",
        },
        {
          slug: "dodge",
          nameFr: "Esquive",
          nameEn: "Dodge",
          category: "Agility",
        },
        {
          slug: "tackle",
          nameFr: "Plaquage",
          nameEn: "Tackle",
          category: "General",
        },
      ];
      const rulesets = ["season_2", "season_3"] as const;
      for (const ruleset of rulesets) {
        for (const s of skills) {
          await prisma.skill.upsert({
            where: { slug_ruleset: { slug: s.slug, ruleset } },
            update: {},
            create: {
              slug: s.slug,
              ruleset,
              nameFr: s.nameFr,
              nameEn: s.nameEn,
              description: `Description ${s.nameFr}`,
              descriptionEn: `Description ${s.nameEn}`,
              category: s.category,
            },
          });
        }
      }
      // Drop the public-skills cache so the freshly seeded rows are visible
      // to the very next /api/skills call without waiting for TTL.
      invalidateAllMemo();
      return res.json({
        ok: true,
        rulesets,
        skills: skills.map((s) => s.slug),
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      serverLog.error("[__test/seed-skills]", msg);
      return res.status(500).json({ error: msg || "seed-skills failed" });
    }
  });

  // En prod ce seed est fait par `apps/server/src/seed.ts` mais il
  // suppose le schéma Postgres complet — on expose ici une version
  // minimale et idempotente pour les tests.
  app.post("/__test/seed-rosters", async (_req, res) => {
    try {
      const rosters: Array<{
        slug: string;
        name: string;
        nameEn: string;
        tier: string;
      }> = [
        { slug: "skaven", name: "Skavens", nameEn: "Skaven", tier: "II" },
        {
          slug: "lizardmen",
          name: "Hommes-lézards",
          nameEn: "Lizardmen",
          tier: "I",
        },
      ];

      // Seed for both rulesets so tests covering either season_2 or
      // season_3 endpoints have data.
      const rulesets = ["season_2", "season_3"] as const;
      for (const ruleset of rulesets) {
        for (const r of rosters) {
          const roster = await prisma.roster.upsert({
            where: { slug_ruleset: { slug: r.slug, ruleset } },
            update: { budget: 1000 },
            create: {
              slug: r.slug,
              ruleset,
              name: r.name,
              nameEn: r.nameEn,
              // Budget en kpo, comme dans `season3-reference-data.ts`.
              budget: 1000,
              tier: r.tier,
            },
          });

          // Cost et budget sont exprimés en kpo (kilo-pièces d'or), unité
          // utilisée par le team builder côté front (ex: Lineman = 50, budget
          // équipe = 1000). Aligner sur cette convention pour que les boutons
          // "+ Ajouter" soient cliquables (cost <= teamValue) dans l'E2E UI.
          await prisma.position.upsert({
            where: {
              rosterId_slug: {
                rosterId: roster.id,
                slug: `${r.slug}_lineman`,
              },
            },
            update: { cost: 50, displayName: "Lineman" },
            create: {
              rosterId: roster.id,
              slug: `${r.slug}_lineman`,
              displayName: "Lineman",
              cost: 50,
              min: 0,
              max: 16, // getLinemanStats prend la position avec le plus grand max
              ma: 6,
              st: 3,
              ag: 3,
              pa: 4,
              av: 8,
            },
          });
        }
      }

      // Orques : roster à DEUX postes de Trois-quart (Orque 0-16, Gobelin
      // 0-4). Règle p.94 : seul le Trois-quart Orque (0-16) fournit un
      // journalier — le Gobelin, avec ses compétences et son accès de base,
      // est là pour vérifier qu'il n'est PAS proposé (E37 / A161-A163). Le
      // tirage « Hasard » du journalier orque (Principale G,S) se fait dans
      // la table Générale, seedée ENTIÈRE comme la table Agilité :
      // `resolveRandomPrimaryPool` ne garde que les slugs présents en base
      // dès qu'il en trouve un, et un catalogue partiel n'aurait rien à tirer.
      const ORC_LINEMEN = [
        {
          slug: "orc_trois_quart_orque",
          displayName: "Trois-quart Orque",
          cost: 50,
          max: 16,
          ma: 5,
          st: 3,
          ag: 3,
          pa: 4,
          av: 10,
          keywords: "Orque, Trois-quart",
          primarySkills: "G,S",
          secondarySkills: "A,K",
          skills: [] as string[],
        },
        {
          slug: "orc_trois_quart_gobelin",
          displayName: "Trois-quart Gobelin",
          cost: 40,
          max: 4,
          ma: 6,
          st: 2,
          ag: 3,
          pa: 4,
          av: 8,
          keywords: "Gobelin, Trois-quart",
          primarySkills: "A,K",
          secondarySkills: "G,P,K",
          skills: ["dodge", "right-stuff", "stunty"],
        },
      ];
      const ORC_SKILLS: Array<{
        slug: string;
        nameFr: string;
        nameEn: string;
        category: string;
      }> = [
        // Table « Compétence Principale au hasard » — Agilité (p.121).
        {
          slug: "catch",
          nameFr: "Réception",
          nameEn: "Catch",
          category: "Agility",
        },
        {
          slug: "diving-catch",
          nameFr: "Réception Plongeante",
          nameEn: "Diving Catch",
          category: "Agility",
        },
        {
          slug: "diving-tackle",
          nameFr: "Tacle Plongeant",
          nameEn: "Diving Tackle",
          category: "Agility",
        },
        {
          slug: "dodge",
          nameFr: "Esquive",
          nameEn: "Dodge",
          category: "Agility",
        },
        {
          slug: "defensive",
          nameFr: "Défenseur",
          nameEn: "Defensive",
          category: "Agility",
        },
        {
          slug: "hit-and-run",
          nameFr: "Frappe-et-court",
          nameEn: "Hit and Run",
          category: "Agility",
        },
        {
          slug: "jump-up",
          nameFr: "Rétablissement",
          nameEn: "Jump Up",
          category: "Agility",
        },
        { slug: "leap", nameFr: "Saut", nameEn: "Leap", category: "Agility" },
        {
          slug: "safe-pair-of-hands",
          nameFr: "Libération",
          nameEn: "Safe Pair of Hands",
          category: "Agility",
        },
        {
          slug: "sidestep",
          nameFr: "Glissade Contrôlée",
          nameEn: "Sidestep",
          category: "Agility",
        },
        {
          slug: "sprint",
          nameFr: "Sprint",
          nameEn: "Sprint",
          category: "Agility",
        },
        {
          slug: "sure-feet",
          nameFr: "Équilibre",
          nameEn: "Sure Feet",
          category: "Agility",
        },
        // Table « Compétence Principale au hasard » — Générales (p.121).
        {
          slug: "block",
          nameFr: "Blocage",
          nameEn: "Block",
          category: "General",
        },
        {
          slug: "dauntless",
          nameFr: "Intrépide",
          nameEn: "Dauntless",
          category: "General",
        },
        {
          slug: "fend",
          nameFr: "Parade",
          nameEn: "Fend",
          category: "General",
        },
        {
          slug: "frenzy",
          nameFr: "Frénésie",
          nameEn: "Frenzy",
          category: "General",
        },
        {
          slug: "kick",
          nameFr: "Frappe Précise",
          nameEn: "Kick",
          category: "General",
        },
        {
          slug: "pro",
          nameFr: "Pro",
          nameEn: "Pro",
          category: "General",
        },
        {
          slug: "surefoot",
          nameFr: "Appuis Sûrs",
          nameEn: "Steady Footing",
          category: "General",
        },
        {
          slug: "strip-ball",
          nameFr: "Arracher le Ballon",
          nameEn: "Strip Ball",
          category: "General",
        },
        {
          slug: "sure-hands",
          nameFr: "Prise Sûre",
          nameEn: "Sure Hands",
          category: "General",
        },
        {
          slug: "tackle",
          nameFr: "Tacle",
          nameEn: "Tackle",
          category: "General",
        },
        {
          slug: "provocation",
          nameFr: "Provocation",
          nameEn: "Taunt",
          category: "General",
        },
        {
          slug: "wrestle",
          nameFr: "Lutte",
          nameEn: "Wrestle",
          category: "General",
        },
        // Traits de base du Trois-quart Gobelin.
        {
          slug: "right-stuff",
          nameFr: "Poids Plume",
          nameEn: "Right Stuff",
          category: "Trait",
        },
        {
          slug: "stunty",
          nameFr: "Minus",
          nameEn: "Stunty",
          category: "Trait",
        },
        // Traits de base des Trois-quarts morts-vivants (Squelette, Zombie).
        {
          slug: "regeneration",
          nameFr: "Régénération",
          nameEn: "Regeneration",
          category: "Trait",
        },
        {
          slug: "thick-skull",
          nameFr: "Crâne Épais",
          nameEn: "Thick Skull",
          category: "General",
        },
        // Traits du Trois-Quart Putrescent (Nurgle) : Contagieux, Décomposition.
        {
          slug: "contagieux",
          nameFr: "Contagieux",
          nameEn: "Plague Ridden",
          category: "Trait",
        },
        {
          slug: "decay",
          nameFr: "Décomposition",
          nameEn: "Decay",
          category: "Trait",
        },
      ];
      // Morts-Vivants : roster porteur de « Maîtres de la Non-vie », avec ses
      // DEUX Trois-quarts (Squelette, Zombie) — le cas « Relever le Mort » des
      // feuilles de match de ligue. La règle spéciale est lue EN BASE
      // (`Roster.specialRules`, catalogue compilé en repli) : la fixture doit
      // donc la porter pour que la feuille la voie comme la prod.
      const UNDEAD_LINEMEN = [
        {
          slug: "undead_trois_quart_squelette",
          displayName: "Trois-quart Squelette",
          cost: 40,
          max: 16,
          ma: 5,
          st: 3,
          ag: 4,
          pa: 6,
          av: 8,
          keywords: "Mort-Vivant, Squelette, Trois-quart",
          primarySkills: "G",
          secondarySkills: "A,S,K",
          skills: ["regeneration", "thick-skull"],
        },
        {
          slug: "undead_trois_quart_zombie",
          displayName: "Trois-quart Zombie",
          cost: 40,
          max: 16,
          ma: 4,
          st: 3,
          ag: 4,
          pa: 6,
          av: 9,
          keywords: "Mort-Vivant, Zombie, Trois-quart",
          primarySkills: "G,K",
          secondarySkills: "A,S",
          skills: ["regeneration"],
        },
      ];
      // Nurgle : PAS Maîtres de la Non-vie, mais chaque joueur porte le Trait
      // Contagieux — la seconde source de joueur relevé, déclenchée sur un
      // blocage et embauchée au prix du poste. Un seul Trois-quart.
      const NURGLE_LINEMEN = [
        {
          slug: "nurgle_trois_quart_putrescent",
          displayName: "Trois-Quart Putrescent",
          cost: 40,
          max: 16,
          ma: 5,
          st: 3,
          ag: 4,
          pa: 6,
          av: 9,
          keywords: "Humain, Trois-quart",
          primarySkills: "G,M",
          secondarySkills: "A,S,P",
          skills: ["contagieux", "decay"],
        },
      ];
      // Gobelins : porteurs de « Chantage et Corruption » — la remise des
      // Pots-de-vin (50 000 po) du règlement NAF World Cup 2027, achetés à la
      // création d'une équipe de coupe. La règle est lue EN BASE, comme la
      // prod (`Roster.specialRules`, catalogue compilé en repli).
      const GOBLIN_LINEMEN = [
        {
          slug: "goblin_gobelin",
          displayName: "Trois-quart Gobelin",
          cost: 40,
          max: 16,
          ma: 6,
          st: 2,
          ag: 3,
          pa: 4,
          av: 8,
          keywords: "Gobelin, Trois-quart",
          primarySkills: "A,K",
          secondarySkills: "G,P,K",
          skills: ["dodge", "right-stuff", "stunty"],
        },
      ];
      for (const ruleset of rulesets) {
        const skillIdBySlug = new Map<string, string>();
        for (const sk of ORC_SKILLS) {
          const skill = await prisma.skill.upsert({
            where: { slug_ruleset: { slug: sk.slug, ruleset } },
            update: { category: sk.category },
            create: {
              slug: sk.slug,
              ruleset,
              nameFr: sk.nameFr,
              nameEn: sk.nameEn,
              description: `Description ${sk.nameFr}`,
              descriptionEn: `Description ${sk.nameEn}`,
              category: sk.category,
            },
          });
          skillIdBySlug.set(sk.slug, skill.id);
        }
        const seedLinemen = async (
          rosterId: string,
          linemen: typeof ORC_LINEMEN,
        ): Promise<void> => {
          for (const lineman of linemen) {
            const { skills, ...columns } = lineman;
            const position = await prisma.position.upsert({
              where: { rosterId_slug: { rosterId, slug: lineman.slug } },
              update: { ...columns },
              create: { rosterId, min: 0, ...columns },
            });
            for (const skillSlug of skills) {
              const skillId = skillIdBySlug.get(skillSlug);
              if (!skillId) continue;
              await prisma.positionSkill.upsert({
                where: {
                  positionId_skillId: { positionId: position.id, skillId },
                },
                update: {},
                create: { positionId: position.id, skillId },
              });
            }
          }
        };
        const orc = await prisma.roster.upsert({
          where: { slug_ruleset: { slug: "orc", ruleset } },
          update: { budget: 1000 },
          create: {
            slug: "orc",
            ruleset,
            name: "Orques",
            nameEn: "Orc",
            budget: 1000,
            tier: "II",
          },
        });
        await seedLinemen(orc.id, ORC_LINEMEN);
        const undead = await prisma.roster.upsert({
          where: { slug_ruleset: { slug: "undead", ruleset } },
          update: { budget: 1000, specialRules: "maitres_de_la_non_vie" },
          create: {
            slug: "undead",
            ruleset,
            name: "Morts-Vivants",
            nameEn: "Shambling Undead",
            budget: 1000,
            tier: "I",
            specialRules: "maitres_de_la_non_vie",
          },
        });
        await seedLinemen(undead.id, UNDEAD_LINEMEN);
        const nurgle = await prisma.roster.upsert({
          where: { slug_ruleset: { slug: "nurgle", ruleset } },
          update: {
            budget: 1000,
            specialRules: "bagarreurs_brutaux,favori_de",
          },
          create: {
            slug: "nurgle",
            ruleset,
            name: "Nurgle",
            nameEn: "Nurgle",
            budget: 1000,
            tier: "III",
            specialRules: "bagarreurs_brutaux,favori_de",
          },
        });
        await seedLinemen(nurgle.id, NURGLE_LINEMEN);
        const goblin = await prisma.roster.upsert({
          where: { slug_ruleset: { slug: "goblin", ruleset } },
          update: { budget: 1000, specialRules: "chantage_et_corruption" },
          create: {
            slug: "goblin",
            ruleset,
            name: "Gobelins",
            nameEn: "Goblin",
            budget: 1000,
            tier: "IV",
            specialRules: "chantage_et_corruption",
          },
        });
        await seedLinemen(goblin.id, GOBLIN_LINEMEN);
      }

      // Seed les feature flags de base. Les pages /play, /lobby, /waiting,
      // /leaderboard, etc. sont gatées par <OnlinePlayGate> qui exige le flag
      // `online_play`. En tests on s'appuie sur FEATURE_FLAGS_FORCE_ENABLED=true
      // pour bypass la vérification ; mais l'API /api/feature-flags/me ne
      // renvoie que les clés présentes en base, donc sans cette seed la
      // sentinelle côté client reste à `loading=false, flags=∅` et la gate
      // affiche "fonctionnalité indisponible".
      const flagSeeds: Array<{ key: string; description: string }> = [
        {
          key: ONLINE_PLAY_FLAG,
          description:
            "Active toute la zone multijoueur (lobby, leaderboard, etc.)",
        },
        {
          key: PLAY_MATCHMAKING_FLAG,
          description: "Active la recherche automatique d’un adversaire pour les tests E2E.",
        },
        {
          key: AI_TRAINING_FLAG,
          description: "Active les matchs d'entrainement contre l'IA",
        },
        {
          // OFF en prod, ON pour les suites : les specs e2e-api exercent
          // encore /local-match, et l'API /feature-flags/me ne renvoie que
          // les cles PRESENTES en base (meme en force-enabled).
          key: FRIENDLY_FLAG,
          description: "Matchs amicaux avec feuille commune",
        },
        {
          key: OFFLINE_MATCH_FLAG,
          description:
            "Partie offline (Match Local) — hub /local-matches, creation, saisie des actions, partage.",
        },
        {
          // OFF en prod (recette), ON pour les suites e2e-ui.
          key: COMPETITION_PDF_EXPORTS_FLAG,
          description:
            "Exports PDF des ligues et coupes (journée, classement, tops, calendrier, play-offs, stats, feuille de rencontre).",
        },
        {
          // OFF en prod (recette), ON pour les suites e2e-ui.
          key: HOME_NEWS_TICKER_FLAG,
          description:
            "Bandeau « À la une » de la home (résultats, dernier article, inscriptions ouvertes).",
        },
        {
          // OFF en prod (recette), ON pour les suites.
          key: DICE_THEMES_FLAG,
          description: "Thèmes de dés (Dé de Blocage + D6).",
        },
        {
          // OFF en prod (recette), ON pour les suites.
          key: CROWNS_FLAG,
          description: "Couronnes (Crowns) — solde coach, achat de thèmes de dés.",
        },
        {
          // OFF en prod (recette), ON pour les suites.
          key: COMPETITION_BLOG_FLAG,
          description:
            "Blog des compétitions — articles, réactions et commentaires.",
        },
      ];
      for (const flag of flagSeeds) {
        await prisma.featureFlag.upsert({
          where: { key: flag.key },
          update: { enabled: true },
          create: {
            key: flag.key,
            description: flag.description,
            enabled: true,
          },
        });
      }
      invalidateFeatureFlagsCache();

      // Star Player minimal (Griff Oberwald, mêmes valeurs que le catalogue
      // statique) pour que les tests E2E DB-backed (recrutement, coût) aient
      // une fixture disponible. `hirableBy: "all"` (diverge du statique
      // "old_world_classic") pour rester recrutable quel que soit le roster
      // de test utilisé — c'est une fixture, pas une donnée de jeu réelle.
      // Scrappa Sorehead : Star Player que le règlement NAF World Cup 2027 ne
      // bannit pas (Griff, si) — recruté à la création d'une équipe de coupe
      // à règlement. Même posture de fixture : `hirableBy: "all"`.
      for (const ruleset of rulesets) {
        const scrappa = await prisma.starPlayer.upsert({
          where: { slug_ruleset: { slug: "scrappa_sorehead", ruleset } },
          update: { cost: 130000 },
          create: {
            slug: "scrappa_sorehead",
            ruleset,
            displayName: "Scrappa Sorehead",
            cost: 130000,
            ma: 7,
            st: 2,
            ag: 3,
            pa: 5,
            av: 8,
          },
        });
        const scrappaHirable = await prisma.starPlayerHirableBy.findFirst({
          where: { starPlayerId: scrappa.id, rule: "all" },
        });
        if (!scrappaHirable) {
          await prisma.starPlayerHirableBy.create({
            data: { starPlayerId: scrappa.id, rule: "all", rosterId: null },
          });
        }
      }
      for (const ruleset of rulesets) {
        const starPlayer = await prisma.starPlayer.upsert({
          where: { slug_ruleset: { slug: "griff_oberwald", ruleset } },
          update: { cost: 280000 },
          create: {
            slug: "griff_oberwald",
            ruleset,
            displayName: "Griff Oberwald",
            cost: 280000,
            ma: 7,
            st: 4,
            ag: 2,
            pa: 3,
            av: 9,
            isMegaStar: true,
          },
        });
        const existingHirableBy = await prisma.starPlayerHirableBy.findFirst({
          where: { starPlayerId: starPlayer.id, rule: "all" },
        });
        if (!existingHirableBy) {
          await prisma.starPlayerHirableBy.create({
            data: { starPlayerId: starPlayer.id, rule: "all", rosterId: null },
          });
        }
      }

      return res.json({
        ok: true,
        rulesets,
        rosters: [
          ...rosters.map((r) => r.slug),
          "orc",
          "undead",
          "nurgle",
          "goblin",
        ],
        flags: flagSeeds.map((f) => f.key),
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      serverLog.error("[__test/seed-rosters]", msg);
      return res.status(500).json({ error: msg || "seed-rosters failed" });
    }
  });
}

const httpServer = createServer(app);
setupSocket(httpServer);

httpServer.listen(API_PORT, () => {
  serverLog.log(`Express API server listening on http://localhost:${API_PORT}`);
});

// Branche le transport e-mail SMTP (nodemailer) au boot si `SMTP_HOST` est
// configuré ; sinon le mailer dégrade proprement (e-mails loggés only).
// Désactivé en test pour ne pas ouvrir de connexions SMTP dans les suites.
if (process.env.NODE_ENV !== "test" && process.env.TEST_SQLITE !== "1") {
  void import("./services/mail-init")
    .then(({ initMailTransportFromEnv }) => {
      initMailTransportFromEnv();
    })
    // Robustesse : l'e-mail est un effet secondaire optionnel. Un échec
    // d'init (module/dep manquant, env invalide) ne doit JAMAIS crasher le
    // serveur — sans ce catch, la rejection remonte en uncaughtException et
    // tue le process.
    .catch((e: unknown) => {
      serverLog.error("[mail] init transport échouée (e-mails désactivés)", e);
    });
}

// L2.A.11 — Cron interne pour les forfaits de pairing de ligue.
// Toutes les `LEAGUE_FORFEIT_TICK_MS` ms, on declenche un sweep des
// pairings dont la deadline est depassee. En env de test (TEST_SQLITE
// ou NODE_ENV=test), on desactive la boucle pour ne pas polluer les
// suites avec des updates concurrents. Override possible via
// `LEAGUE_FORFEIT_TICK_MS=0` pour desactiver explicitement (ex:
// runner CI ou dev local quand on ne veut pas de side-effects).
const inTestForfeitEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const tickMsEnv = Number(process.env.LEAGUE_FORFEIT_TICK_MS);
const tickMs = Number.isFinite(tickMsEnv) ? tickMsEnv : 60 * 60 * 1000;
if (!inTestForfeitEnv && tickMs > 0) {
  // Import dynamique pour eviter de pulluler les workers de tests
  // qui mockent `prisma` mais ne mockent pas la boucle.
  void import("./services/league-forfeit").then(({ sweepDeadlinePairings }) => {
    const tick = async () => {
      try {
        const out = await sweepDeadlinePairings();
        if (out.forfeited > 0) {
          serverLog.info(
            `[league-forfeit] sweep: forfeited=${out.forfeited} skipped=${out.skipped} (inspected=${out.inspected})`,
          );
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "unknown";
        serverLog.error(`[league-forfeit] sweep failed: ${msg}`);
      }
    };
    // First tick scheduled `tickMs` after boot (donne le temps a la
    // DB d'etre prete). Pas de tick immediat pour eviter de bloquer
    // le boot.
    setInterval(() => {
      void tick();
    }, tickMs).unref();
  });
}

// =============================================================================
// Pro League sim-runner cron (sprint Pro League lot 1.A.4 — activation).
// =============================================================================
// Pre-simule les matchs ProLeague dont scheduledAt tombe dans les
// prochaines 24h. Persiste Replay + met a jour ProLeagueMatch.
//
// Tick par defaut : 10 min. Configurable via PRO_LEAGUE_SIM_RUNNER_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local sans side-effects).
const inTestSimRunnerEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const simRunnerTickMsEnv = Number(process.env.PRO_LEAGUE_SIM_RUNNER_TICK_MS);
const simRunnerTickMs = Number.isFinite(simRunnerTickMsEnv)
  ? simRunnerTickMsEnv
  : 10 * 60 * 1000;
if (!inTestSimRunnerEnv && simRunnerTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-league-sim-runner").then(
    ({ simulateUpcomingMatches }) => {
      const tick = async () => {
        try {
          const out = await simulateUpcomingMatches();
          if (
            out.simulated > 0 ||
            out.failed > 0 ||
            out.versionMismatched > 0
          ) {
            serverLog.info(
              `[pro-league-sim] tick: simulated=${out.simulated} skipped=${out.skipped} failed=${out.failed} versionMismatched=${out.versionMismatched} (inspected=${out.inspected})`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-league-sim] tick failed: ${msg}`);
        }
      };
      setInterval(() => {
        void tick();
      }, simRunnerTickMs).unref();
    },
  );
}

// =============================================================================
// Lot 5 « exploitation » — cloture des matchs en direct (ready → completed).
// =============================================================================
// Un match pre-simule reste `ready` et vit « en direct » des `scheduledAt`.
// Ce balayage le passe `completed` une fois `scheduledAt + duree du replay`
// ecoule (`completedAt` = cette echeance). Aucun code ne le faisait avant.
//
// Tick par defaut : 5 min. Configurable via PRO_LEAGUE_COMPLETION_TICK_MS
// (0 = desactive). Desactive en test.
const completionTickMsEnv = Number(process.env.PRO_LEAGUE_COMPLETION_TICK_MS);
const completionTickMs = Number.isFinite(completionTickMsEnv)
  ? completionTickMsEnv
  : 5 * 60 * 1000;
if (!inTestSimRunnerEnv && completionTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-league-match-completion").then(
    ({ completeBroadcastMatches }) => {
      const tick = runOnceAtATime("pro-league-completion", async () => {
        try {
          const out = await completeBroadcastMatches();
          if (out.completed > 0) {
            serverLog.info(
              `[pro-league-completion] tick: completed=${out.completed} pending=${out.pending} (inspected=${out.inspected})`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-league-completion] tick failed: ${msg}`);
        }
      });
      setInterval(() => {
        void tick();
      }, completionTickMs).unref();
    },
  );
}

// =============================================================================
// Lot 5 « exploitation » — retention des replays.
// =============================================================================
// Purge quotidienne des replays des matchs termines depuis plus de
// PRO_LEAGUE_REPLAY_RETENTION_DAYS jours (defaut 365, 0 = jamais), hors
// saison en cours. Tick : 24h, configurable via
// PRO_LEAGUE_REPLAY_RETENTION_TICK_MS (0 = desactive). Desactive en test.
const retentionTickMsEnv = Number(process.env.PRO_LEAGUE_REPLAY_RETENTION_TICK_MS);
const retentionTickMs = Number.isFinite(retentionTickMsEnv)
  ? retentionTickMsEnv
  : 24 * 60 * 60 * 1000;
if (!inTestSimRunnerEnv && retentionTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-league-replay-retention").then(
    ({ pruneExpiredReplays }) => {
      const tick = runOnceAtATime("pro-league-replay-retention", async () => {
        try {
          const out = await pruneExpiredReplays();
          if (out.pruned > 0) {
            serverLog.info(
              `[pro-league-replay-retention] tick: pruned=${out.pruned} (inspected=${out.inspected})`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-league-replay-retention] tick failed: ${msg}`);
        }
      });
      setInterval(() => {
        void tick();
      }, retentionTickMs).unref();
    },
  );
}

// Lot 2.A.5 — engine drift watcher. Calcule chaque heure la drift
// observée (rolling 7j) vs FUMBBL et pousse `nuffle_engine_drift`
// pour Grafana. Désactivable via PRO_LEAGUE_DRIFT_WATCHER_TICK_MS=0.
const driftWatcherTickMsEnv = Number(
  process.env.PRO_LEAGUE_DRIFT_WATCHER_TICK_MS,
);
const driftWatcherTickMs = Number.isFinite(driftWatcherTickMsEnv)
  ? driftWatcherTickMsEnv
  : 60 * 60 * 1000;
if (!inTestSimRunnerEnv && driftWatcherTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-league-engine-drift-watcher").then(
    ({ startDriftWatcher }) => {
      startDriftWatcher({ intervalMs: driftWatcherTickMs });
    },
  );
}

// =============================================================================
// Pro League bet-settlement cron (sprint 1.D.5).
// =============================================================================
// Sweep les matchs completed dont les markets restent open/closed (jamais
// settled) et evalue les bets : credit gagnants WIN, marque market settled.
// Idempotent (skip si ProBetSettlement existe deja).
//
// Tick par defaut : 5 min. Configurable via PRO_LEAGUE_BET_SETTLE_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestBetSettleEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const betSettleTickMsEnv = Number(process.env.PRO_LEAGUE_BET_SETTLE_TICK_MS);
const betSettleTickMs = Number.isFinite(betSettleTickMsEnv)
  ? betSettleTickMsEnv
  : 5 * 60 * 1000;
if (!inTestBetSettleEnv && betSettleTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-bet-settlement").then(
    ({ sweepUnsettledMarkets }) => {
      // Audit round 7 : runOnceAtATime evite que 2 sweeps concurrents
      // re-processent les memes matchs si le tick depasse l'intervalle.
      const tick = runOnceAtATime("pro-bet-settle", async () => {
        try {
          const out = await sweepUnsettledMarkets();
          if (out.settled > 0 || out.failed > 0) {
            serverLog.info(
              `[pro-bet-settle] sweep: settled=${out.settled} failed=${out.failed} (inspected=${out.matchesInspected})`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-bet-settle] sweep failed: ${msg}`);
        }
      });
      setInterval(() => {
        void tick();
      }, betSettleTickMs).unref();
    },
  );
}

// =============================================================================
// Sprint R lot R.E.1 — Async match deadline sweep cron.
// =============================================================================
// Scan les async matches actifs dont `currentTurnDeadline < now()` et
// force un END_TURN. Index `(mode, currentTurnDeadline)` rend la query
// O(log n).
//
// Tick par defaut : 5 min. Configurable via ASYNC_MATCH_SWEEP_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestAsyncSweepEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const asyncSweepTickMsEnv = Number(process.env.ASYNC_MATCH_SWEEP_TICK_MS);
const asyncSweepTickMs = Number.isFinite(asyncSweepTickMsEnv)
  ? asyncSweepTickMsEnv
  : 5 * 60 * 1000;
if (!inTestAsyncSweepEnv && asyncSweepTickMs > 0) {
  void import("./services/async-match").then(({ sweepExpiredAsyncMatches }) => {
    const tick = async () => {
      try {
        const out = await sweepExpiredAsyncMatches();
        if (out.forced > 0 || out.failed > 0) {
          serverLog.info(
            `[async-match] sweep: forced=${out.forced} failed=${out.failed} (inspected=${out.inspected})`,
          );
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "unknown";
        serverLog.error(`[async-match] sweep failed: ${msg}`);
      }
    };
    setInterval(() => {
      void tick();
    }, asyncSweepTickMs).unref();
  });
}

// =============================================================================
// Réengagement Phase B — Weekly e-mail digest cron.
// =============================================================================
// Tick journalier qui appelle `runWeeklyDigest`. Le job est idempotent
// par utilisateur via la fenêtre `lastSentAt` (6 jours) : un tick
// quotidien produit donc une cadence ~hebdomadaire par destinataire sans
// timer hebdo précis, et un re-run le même jour ne ré-envoie pas.
//
// Tick par defaut : 24h. Configurable via WEEKLY_DIGEST_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local). Désactivé en test.
const inTestDigestEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const digestTickMsEnv = Number(process.env.WEEKLY_DIGEST_TICK_MS);
const digestTickMs = Number.isFinite(digestTickMsEnv)
  ? digestTickMsEnv
  : 24 * 60 * 60 * 1000;
if (!inTestDigestEnv && digestTickMs > 0) {
  void import("./services/weekly-digest-job").then(({ runWeeklyDigest }) => {
    const tick = runOnceAtATime("weekly-digest", async () => {
      try {
        await runWeeklyDigest();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "unknown";
        serverLog.error(`[weekly-digest] tick failed: ${msg}`);
      }
    });
    setInterval(() => {
      void tick();
    }, digestTickMs).unref();
  });
}

// =============================================================================
// Pro League casualty sweep cron (Lot 3.C.1 — wiring).
// =============================================================================
// Sweep les matchs `ready` ou `completed` avec `casualtiesAppliedAt=null`,
// applique les casualties sur les rosters concernes (niggling, stat
// reductions, mort) et marque le match comme traite (idempotent).
//
// Doit tourner AVANT le cron Hall-of-Fame (qui inducte les morts) et
// AVANT le cron rookie-replenish (qui regenere les slots vides), sinon
// les morts ne sont pas detectes. Le `setInterval` ne garantit pas
// l'ordonnancement strict, mais l'ecart de 30min entre ticks (et
// l'idempotence de chaque sweep) absorbe les cas limites.
//
// Tick par defaut : 30 min. Configurable via PRO_LEAGUE_CASUALTY_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestCasualtyEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const casualtyTickMsEnv = Number(process.env.PRO_LEAGUE_CASUALTY_TICK_MS);
const casualtyTickMs = Number.isFinite(casualtyTickMsEnv)
  ? casualtyTickMsEnv
  : 30 * 60 * 1000;
if (!inTestCasualtyEnv && casualtyTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-roster-casualties").then(
    ({ sweepMatchCasualties }) => {
      const tick = runOnceAtATime("pro-casualty", async () => {
        try {
          const out = await sweepMatchCasualties();
          if (out.processed > 0 || out.failed > 0) {
            serverLog.info(
              `[pro-casualty] sweep: processed=${out.processed} failed=${out.failed} (inspected=${out.inspected})`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-casualty] sweep failed: ${msg}`);
        }
      });
      setInterval(() => {
        void tick();
      }, casualtyTickMs).unref();
    },
  );
}

// =============================================================================
// Pro League SPP / progression cron (Lot 3.C.2).
// =============================================================================
// Sweep les matchs `ready`/`completed` avec `sppAppliedAt=null`,
// attribue les SPP (TD=3, CAS=2, COMP=1, MVP=4) aux rosters reels
// emis par le sim, met a jour `spp` cumulatif + compteurs carriere
// (tdCount, casCount, compCount, mvpCount). Idempotent.
//
// Tick par defaut : 30 min. Configurable via PRO_LEAGUE_SPP_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestSppEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const sppTickMsEnv = Number(process.env.PRO_LEAGUE_SPP_TICK_MS);
const sppTickMs = Number.isFinite(sppTickMsEnv) ? sppTickMsEnv : 30 * 60 * 1000;
if (!inTestSppEnv && sppTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-roster-spp").then(({ sweepMatchSpp }) => {
    const tick = runOnceAtATime("pro-spp", async () => {
      try {
        const out = await sweepMatchSpp();
        if (out.processed > 0 || out.failed > 0) {
          serverLog.info(
            `[pro-spp] sweep: processed=${out.processed} failed=${out.failed} (inspected=${out.inspected})`,
          );
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "unknown";
        serverLog.error(`[pro-spp] sweep failed: ${msg}`);
      }
    });
    setInterval(() => {
      void tick();
    }, sppTickMs).unref();
  });
}

// =============================================================================
// Pro League level-up cron (Lot 3.C.4).
// =============================================================================
// Sweep les rosters `active` avec spp>0, calcule le level attendu via
// la table BB officielle et applique les advancements manquants
// (1 skill General par level franchi). Idempotent : un roster deja
// au niveau cible passe en no-op.
//
// Doit tourner APRES le SPP cron (qui credit le `spp`). Le decalage
// de 30min sur les ticks setInterval garanti l'ordre logique en
// regime stable.
//
// Tick par defaut : 30 min. Configurable via PRO_LEAGUE_LEVELUP_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestLevelUpEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const levelUpTickMsEnv = Number(process.env.PRO_LEAGUE_LEVELUP_TICK_MS);
const levelUpTickMs = Number.isFinite(levelUpTickMsEnv)
  ? levelUpTickMsEnv
  : 30 * 60 * 1000;
if (!inTestLevelUpEnv && levelUpTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-roster-level-up").then(({ sweepLevelUps }) => {
    const tick = runOnceAtATime("pro-levelup", async () => {
      try {
        const out = await sweepLevelUps();
        if (out.processed > 0 || out.failed > 0) {
          serverLog.info(
            `[pro-levelup] sweep: processed=${out.processed} failed=${out.failed} (inspected=${out.inspected})`,
          );
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "unknown";
        serverLog.error(`[pro-levelup] sweep failed: ${msg}`);
      }
    });
    setInterval(() => {
      void tick();
    }, levelUpTickMs).unref();
  });
}

// =============================================================================
// Pro League TV recompute cron (Lot 4.D.3).
// =============================================================================
// Sweep les rosters `active` et reconcilie `tvCached` apres :
//   - les level-ups (skills appris -> +20k chacun)
//   - les casualties (niggling +1 -> -10k chacun)
// Le level-up applier recompute deja inline lors d'un level-up, mais
// les niggling sont incrementes par le casualty cron sans toucher
// la TV. Ce cron rattrape le drift en regime stable.
//
// Idempotent : `recomputePlayerTv` no-op si tvCached deja correct.
//
// Tick par defaut : 30 min. Configurable via PRO_LEAGUE_TV_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestTvEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const tvTickMsEnv = Number(process.env.PRO_LEAGUE_TV_TICK_MS);
const tvTickMs = Number.isFinite(tvTickMsEnv) ? tvTickMsEnv : 30 * 60 * 1000;
if (!inTestTvEnv && tvTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-roster-tv").then(({ sweepRecomputeTvs }) => {
    const tick = runOnceAtATime("pro-tv", async () => {
      try {
        const out = await sweepRecomputeTvs();
        if (out.processed > 0 || out.failed > 0) {
          serverLog.info(
            `[pro-tv] sweep: processed=${out.processed} failed=${out.failed} (inspected=${out.inspected})`,
          );
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "unknown";
        serverLog.error(`[pro-tv] sweep failed: ${msg}`);
      }
    });
    setInterval(() => {
      void tick();
    }, tvTickMs).unref();
  });
}

// =============================================================================
// Pro League rookie replenish cron (sprint 1.E.6).
// =============================================================================
// Sweep les equipes Pro dont le roster `active` est sous la cible
// (TARGET_ROSTER_SIZE = 12) et genere des rookies pour combler. Couvre
// les morts (status='dead' apres casualties 1.E.4) et toute attrition
// future. Idempotent (no-op si deja plein).
//
// Tick par defaut : 30 min. Configurable via PRO_LEAGUE_ROOKIE_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestRookieEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const rookieTickMsEnv = Number(process.env.PRO_LEAGUE_ROOKIE_TICK_MS);
const rookieTickMs = Number.isFinite(rookieTickMsEnv)
  ? rookieTickMsEnv
  : 30 * 60 * 1000;
if (!inTestRookieEnv && rookieTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-roster-generator").then(
    ({ sweepRookieReplenish }) => {
      const tick = async () => {
        try {
          const out = await sweepRookieReplenish();
          if (out.replenished > 0 || out.failed > 0) {
            serverLog.info(
              `[pro-rookie] sweep: replenished=${out.replenished} failed=${out.failed} (inspected=${out.inspected})`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-rookie] sweep failed: ${msg}`);
        }
      };
      setInterval(() => {
        void tick();
      }, rookieTickMs).unref();
    },
  );
}

// =============================================================================
// Pro League Hall of Fame death-induction cron (sprint 1.E.5).
// =============================================================================
// Sweep les joueurs status='dead' (post-casualties 1.E.4) et cree
// l'entree Hall of Fame correspondante (idempotent par
// (rosterId, reason='death_in_match')).
//
// Tick par defaut : 30 min. Configurable via PRO_LEAGUE_HOF_TICK_MS.
// Mettre = 0 pour desactiver (CI / dev local).
const inTestHofEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const hofTickMsEnv = Number(process.env.PRO_LEAGUE_HOF_TICK_MS);
const hofTickMs = Number.isFinite(hofTickMsEnv) ? hofTickMsEnv : 30 * 60 * 1000;
if (!inTestHofEnv && hofTickMs > 0 && proLeagueEnabled) {
  void import("./services/pro-hall-of-fame").then(
    ({ sweepDeathInductions }) => {
      const tick = async () => {
        try {
          const out = await sweepDeathInductions();
          if (out.inducted > 0 || out.failed > 0) {
            serverLog.info(
              `[pro-hof] sweep: inducted=${out.inducted} failed=${out.failed} (inspected=${out.inspected})`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-hof] sweep failed: ${msg}`);
        }
      };
      setInterval(() => {
        void tick();
      }, hofTickMs).unref();
    },
  );
}

// =============================================================================
// Pro League Nuffle Gazette LLM cron (sprint 1.E.1).
// =============================================================================
// Genere quotidiennement (8h UTC par defaut) une edition Gazette pour
// J-1 via Claude Haiku. Idempotent (skip si edition existante).
//
// Strategie : tick 5 min, declenche generateEditionForDate si l'heure
// UTC == PRO_LEAGUE_GAZETTE_HOUR_UTC (default 8) et qu'on n'a pas
// deja tick aujourd'hui. Simple et tolerant aux redemarrages : si le
// serveur restart entre 8h00 et 8h05, ca tick au prochain tick.
//
// Mettre PRO_LEAGUE_GAZETTE_TICK_MS = 0 pour desactiver.
// Necessite ANTHROPIC_API_KEY dans l'env.
const inTestGazetteEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const gazetteTickMsEnv = Number(process.env.PRO_LEAGUE_GAZETTE_TICK_MS);
const gazetteTickMs = Number.isFinite(gazetteTickMsEnv)
  ? gazetteTickMsEnv
  : 5 * 60 * 1000;
const gazetteHourEnv = Number(process.env.PRO_LEAGUE_GAZETTE_HOUR_UTC);
const gazetteHourUtc = Number.isFinite(gazetteHourEnv) ? gazetteHourEnv : 8;
if (
  proLeagueEnabled &&
  !inTestGazetteEnv &&
  gazetteTickMs > 0 &&
  process.env.ANTHROPIC_API_KEY
) {
  void import("./services/pro-gazette-llm").then(
    ({ generateEditionForDate }) => {
      let lastRunDate: string | null = null;
      const tick = async () => {
        const now = new Date();
        if (now.getUTCHours() !== gazetteHourUtc) return;
        const today = now.toISOString().slice(0, 10);
        if (lastRunDate === today) return;
        lastRunDate = today;
        try {
          const out = await generateEditionForDate();
          if (!out.skipped) {
            serverLog.info(
              `[pro-gazette-llm] cron: generated date=${out.date} articles=${out.created}`,
            );
          } else {
            serverLog.info(
              `[pro-gazette-llm] cron: skipped (${out.skipReason}) date=${out.date}`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[pro-gazette-llm] cron failed: ${msg}`);
        }
      };
      setInterval(() => {
        void tick();
      }, gazetteTickMs).unref();
    },
  );
}

// =============================================================================
// NFL Fantasy cron (Phase 2.H).
// =============================================================================
// Orchestrateur unique tick toutes les 5 min : verifie chaque fenetre
// (03h UTC nflverse, gameday ESPN Thu/Fri/Sat/Sun/Mon, Sun 17h UTC
// lockLineups, Wed 12h UTC settle) et appelle le tick correspondant.
//
// Tous les ticks sont idempotents (services 2.A-2.E). runOnceAtATime
// evite l'empilement si le tick precedent depasse 5 min.
//
// Mettre NFL_FANTASY_CRON_TICK_MS=0 pour desactiver (CI / dev local).
const inTestNflFantasyCronEnv =
  process.env.NODE_ENV === "test" || process.env.TEST_SQLITE === "1";
const nflFantasyCronTickMsEnv = Number(process.env.NFL_FANTASY_CRON_TICK_MS);
const nflFantasyCronTickMs = Number.isFinite(nflFantasyCronTickMsEnv)
  ? nflFantasyCronTickMsEnv
  : 5 * 60 * 1000;
if (!inTestNflFantasyCronEnv && nflFantasyCronTickMs > 0) {
  void import("./services/nfl-fantasy-cron").then(
    ({ nflFantasyOrchestratorTick }) => {
      const tick = runOnceAtATime("nfl-fantasy-cron", async () => {
        try {
          const out = await nflFantasyOrchestratorTick();
          // Log uniquement si quelque chose s'est passe pour rester
          // silencieux (un tick toutes les 5min, 99% du temps idle).
          const ran =
            out.nflverse.ran ||
            out.espn.ran ||
            out.lock.ran ||
            out.settle.ran ||
            out.mercato.ran;
          if (ran) {
            serverLog.info(
              `[nfl-fantasy-cron] tick : nflverse=${out.nflverse.ran} espn=${out.espn.ran} lock=${out.lock.ran} settle=${out.settle.ran} mercato=${out.mercato.ran}`,
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : "unknown";
          serverLog.error(`[nfl-fantasy-cron] tick failed: ${msg}`);
        }
      });
      setInterval(() => {
        void tick();
      }, nflFantasyCronTickMs).unref();
    },
  );
}

// BADGE-03 — balayage borné des coachs, sans effet de bord sur les lectures publiques.
const badgeRuleTickMs = Number(process.env.BADGE_RULE_TICK_MS ?? 60000);
if (process.env.NODE_ENV !== "test" && process.env.TEST_SQLITE !== "1" &&
    Number.isFinite(badgeRuleTickMs) && badgeRuleTickMs > 0) {
  void import("./services/badge-rules").then(({ sweepAutomaticBadges }) => {
    const tick = runOnceAtATime("badge-rules", async () => {
      try { await sweepAutomaticBadges(); }
      catch (e) { serverLog.error("[badge-rules] sweep failed", e); }
    });
    setInterval(() => void tick(), badgeRuleTickMs).unref();
  });
}
