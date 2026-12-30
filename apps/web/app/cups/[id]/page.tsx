"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useParams } from "next/navigation";
import { API_BASE } from "../../auth-client";
import { apiRequest } from "../../lib/api-client";
import { useTournamentRulesetDefinition } from "../../lib/tournament-rulesets";
import CompetitionDocuments from "../../components/CompetitionDocuments";
import CompetitionBlogPanel from "../../components/competition-blog/CompetitionBlogPanel";
import CompetitionLifecyclePanel from "../../components/CompetitionLifecyclePanel";
import { buildForCupHref } from "../build-for-cup-href";
import CupBracketView from "./CupBracketView";
import CupInvitationsManager from "./CupInvitationsManager";
import CupRoundsView, { type CupRoundView } from "./CupRoundsView";
import CupStandings from "./CupStandings";
import CupPoolsManagerPanel from "./CupPoolsManagerPanel";
import CupPlayoffBracketView from "./CupPlayoffBracketView";
import NafExport from "./NafExport";
import CupPdfExports from "./CupPdfExports";
import CupNextMatchesPanel from "./CupNextMatchesPanel";
import {
  poolIdByTeamId,
  poolNamesById,
  preferredPoolIdFor,
} from "./round-pools";
import { CUP_TIE_BREAK_LABELS } from "./tie-break-labels";
import { cupSheetsAwaitingValidation } from "./pending-sheets";
import {
  participantRemovalAction,
  participantRemovalConfirm,
} from "./participant-removal";
import RosterBadge from "../../components/RosterBadge";
import TeamLogo from "../../components/TeamLogo";
import { getRosterName } from "@bb/game-engine";
import { dynamicRoute } from "../../lib/typed-route";
import { CupInducementRulesSummary } from "../CupInducementRulesSummary";
import TeamRosterLink from "../../leagues/[id]/TeamRosterLink";
import { teamRosterHref } from "../../lib/competition-links";
import { packInducementSlugs, parseCupInducementMode } from "../inducement-mode";
import { useCupPredictions } from "../../leagues/_components/useSeasonPredictions";
import { cupRoundPredictionLinks } from "../../leagues/_components/prediction-rounds";
import { CupPredictionsSummary } from "./CupPredictionsSummary";
import { CupChampionBanner } from "./CupChampionBanner";
import { cupChampion, cupOracles } from "./cup-champion";

type CupScoringConfig = {
  winPoints: number;
  drawPoints: number;
  lossPoints: number;
  forfeitPoints: number;
  touchdownPoints: number;
  blockCasualtyPoints: number;
  foulCasualtyPoints: number;
  passPoints: number;
};

type CupMatchTeam = {
  id: string;
  name: string;
  roster: string;
  ruleset: string;
  /** Logo uploadé par le coach (null => logo dérivé du roster). */
  logoUrl?: string | null;
};

type CupTeamStats = {
  teamId: string;
  teamName: string;
  roster: string;
  /** Logo uploadé par le coach (null => logo dérivé du roster). */
  logoUrl?: string | null;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  forfeits: number;
  /** Exempts de ronde suisse (les points d'une victoire). Optionnel : API antérieure. */
  byes?: number;
  touchdownsFor: number;
  touchdownsAgainst: number;
  touchdownDiff: number;
  passes: number;
  blockCasualties: number;
  foulCasualties: number;
  resultPoints: number;
  actionPoints: number;
  totalPoints: number;
  /** Équipe retirée : matchs joués conservés. Optionnel : API antérieure. */
  withdrawn?: boolean;
};

type CupAwardEntry = {
  teamId: string;
  teamName: string;
  roster: string;
  /** Logo uploadé par le coach (null => logo dérivé du roster). */
  logoUrl?: string | null;
  value: number;
};

type CupPlayerStatRow = {
  rank: number;
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  teamRoster: string;
  value: number;
};

type CupActionAwards = {
  topScorers?: CupAwardEntry[];
  bestDefense?: CupAwardEntry[];
  bashers?: CupAwardEntry[];
  shamePassers?: CupAwardEntry[];
  foulExperts?: CupAwardEntry[];
  indestructible?: CupAwardEntry[];
  martyrs?: CupAwardEntry[];
  permeable?: CupAwardEntry[];
};

type Cup = {
  id: string;
  name: string;
  ruleset: string;
  format?: string;
  /** Règlement de tournoi imposé aux équipes (null = aucun). */
  tournamentRuleset?: string | null;
  creator: {
    id: string;
    coachName: string;
    email?: string;
  };
  creatorId: string;
  /** Description libre saisie à la création (absente = rien à afficher). */
  description?: string | null;
  validated: boolean;
  isPublic: boolean;
  status: string; // "ouverte", "en_cours", "terminee", "archivee"
  participantCount: number;
  participants: Array<{
    id: string;
    name: string;
    roster: string;
    ruleset: string;
    /** Logo uploadé par le coach (null => logo dérivé du roster). */
    logoUrl?: string | null;
    /**
     * Identifiant de l'INSCRIPTION (`id` est celui de l'ÉQUIPE) : c'est lui
     * que prend l'affectation en poule. Optionnel : API antérieure.
     */
    participantId?: string;
    poolId?: string | null;
    owner: {
      id: string;
      coachName: string;
      email?: string;
    };
  }>;
  createdAt: string;
  updatedAt: string;
  isCreator?: boolean;
  hasTeamParticipating?: boolean;
  userParticipatingTeamIds?: string[]; // Liste des IDs des équipes de l'utilisateur qui participent
  scoringConfig?: CupScoringConfig;
  /** Critères de départage EFFECTIFS servis par l'API (défaut compris). */
  tieBreakRules?: string[];
  rulesConfig?: {
    resurrectionMode: boolean;
    tierBudgets: Record<string, number>;
    rosterBudgetOverrides: Record<string, number>;
    tierStartingPsp: Record<string, number>;
    rosterStartingPspOverrides: Record<string, number>;
    /** Régime EFFECTIF des coups de pouce. Optionnel : API antérieure. */
    inducementMode?: string;
    /** Liste autorisée (`null` = tout le catalogue). */
    allowedInducements?: string[] | null;
  };
  standings?: CupTeamStats[];
  /**
   * Classements par poule. Vide/absent quand la coupe n'a pas de poule :
   * l'écran retombe alors sur le seul classement général.
   */
  poolStandings?: Array<{
    poolId: string;
    poolName: string;
    poolOrder: number;
    qualifiesForPlayoffs: number;
    standings: CupTeamStats[];
  }>;
  /**
   * Poules de la coupe, ordonnées. Absent/vide = coupe sans poule : le
   * calendrier affiche ses rencontres à plat. Optionnel : API antérieure.
   */
  pools?: Array<{
    id: string;
    name: string;
    order: number;
    qualifiesForPlayoffs: number;
  }>;
  /** Taille du bracket de play-offs (0 = aucun). Optionnel : API antérieure. */
  playoffSize?: number;
  /** Rondes suisses (vide pour une coupe sans ronde). Optionnel : API antérieure. */
  rounds?: CupRoundView[];
  actionAwards?: CupActionAwards;
  playerLeaderboards?: Record<string, CupPlayerStatRow[]>;
  playerLeaderboardCategories?: Array<{
    key: string;
    label: string;
    description: string;
  }>;
  matches?: Array<{
    id: string;
    name: string | null;
    status: string;
    isPublic: boolean;
    teamA: CupMatchTeam;
    teamB: CupMatchTeam | null;
    scoreTeamA: number | null;
    scoreTeamB: number | null;
    createdAt: string;
  }>;
};

type Team = {
  id: string;
  name: string;
  roster: string;
  ruleset: string;
  format?: string;
  /** Règlement de tournoi de l'équipe (null/absent = aucun). */
  tournamentRuleset?: string | null;
  createdAt: string;
};

async function fetchJSON(path: string) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: token ? `Bearer ${token}` : "" },
  });
  if (!res.ok)
    throw new Error(
      (await res.json().catch(() => ({})))?.error || `Erreur ${res.status}`,
    );
  return res.json();
}

async function postJSON(path: string, data: any) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      Authorization: token ? `Bearer ${token}` : "",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw new Error(
      (await res.json().catch(() => ({})))?.error || `Erreur ${res.status}`,
    );
  return res.json();
}

export default function CupDetailPage() {
  const router = useRouter();
  const params = useParams();
  const cupId = params.id as string;
  const blogCompetition = useMemo(
    () => ({ kind: "cup" as const, id: cupId }),
    [cupId],
  );
  const [cup, setCup] = useState<Cup | null>(null);
  // Une seule lecture du règlement : son libellé ET sa liste de coups de
  // pouce (le résumé annonce ce que la coupe y ajoute ou en retire).
  const tournamentRulesetDefinition = useTournamentRulesetDefinition(
    cup?.tournamentRuleset ?? null,
  );
  const tournamentRulesetLabel = cup?.tournamentRuleset
    ? (tournamentRulesetDefinition?.shortLabel ?? cup.tournamentRuleset)
    : null;
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<string>("");
  // Un admin gere les documents officiels de n'importe quelle coupe (le
  // serveur l'autorise deja) : sans ce flag, l'UI le lui cacherait.
  const [currentUserIsAdmin, setCurrentUserIsAdmin] = useState(false);
  // Lecteur connecté : sert « Vos prochains matchs ».
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  // Pronostics : résumé d'une ligne + bouton 🔮 de chaque ronde.
  const predictions = useCupPredictions(cupId);
  const rulesetLabels: Record<string, string> = {
    season_2: "Saison 2",
    season_3: "Saison 3",
  };

  useEffect(() => {
    if (cupId) {
      loadCup();
      loadTeams();
    }
  }, [cupId]);

  const loadTeams = async () => {
    try {
      const { teams: data } = await apiRequest<{ teams: Team[] }>("/team/mine");
      setTeams(data);
    } catch (e: any) {
      console.error("Erreur lors du chargement des équipes:", e);
    }
  };

  const loadCup = async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await fetchJSON("/auth/me");
      if (!me?.user) {
        window.location.href = "/login";
        return;
      }
      setCurrentUserId(typeof me.user.id === "string" ? me.user.id : null);
      setCurrentUserIsAdmin(
        Array.isArray(me.user.roles)
          ? me.user.roles.includes("admin")
          : me.user.role === "admin",
      );
      const { cup: data } = await fetchJSON(`/cup/${cupId}`);
      setCup(data);
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!cup || !selectedTeamId) {
      setError("Veuillez sélectionner une équipe");
      return;
    }
    setError(null);
    try {
      await postJSON(`/cup/${cupId}/register`, { teamId: selectedTeamId });
      setSelectedTeamId("");
      loadCup();
    } catch (e: any) {
      setError(e.message || "Erreur lors de l'inscription");
    }
  };

  const handleUnregister = async (teamId: string, confirmText: string) => {
    if (!cup) return;
    if (!confirm(confirmText)) {
      return;
    }
    setError(null);
    try {
      await postJSON(`/cup/${cupId}/unregister`, { teamId });
      loadCup();
    } catch (e: any) {
      setError(e.message || "Erreur lors du retrait de l'équipe");
    }
  };

  const handleValidate = async () => {
    if (!cup) return;
    if (
      !confirm(
        "Êtes-vous sûr de vouloir valider cette coupe ? Cela fermera les inscriptions.",
      )
    ) {
      return;
    }
    setError(null);
    try {
      await postJSON(`/cup/${cupId}/validate`, {});
      loadCup();
    } catch (e: any) {
      setError(e.message || "Erreur lors de la validation");
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-nuffle-gold mb-4"></div>
          <p className="text-gray-600">Chargement...</p>
        </div>
      </div>
    );
  }

  if (error && !cup) {
    return (
      <div className="w-full p-6">
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
          <span>⚠️</span>
          <span className="ml-2">{error}</span>
        </div>
        <button
          onClick={() => router.push("/cups")}
          className="mt-4 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-all"
        >
          Retour aux coupes
        </button>
      </div>
    );
  }

  if (!cup) {
    return null;
  }

  const eligibleTeams = teams.filter(
    (team: Team) =>
      team.ruleset === cup.ruleset &&
      (team.format ?? "bb11") === (cup.format ?? "bb11") &&
      // Règlement de tournoi : égalité stricte (même règle que le serveur).
      (team.tournamentRuleset ?? null) === (cup.tournamentRuleset ?? null),
  );
  // Coupe « ajustée » = elle impose un budget/PSP par tier/roster. Si ajustée,
  // l'inscription d'une équipe existante passe forcément par une adaptation
  // (clone) ; sinon on peut inscrire l'équipe telle quelle.
  const rc = cup.rulesConfig;
  const sheetsToValidate = cupSheetsAwaitingValidation(cup.rounds ?? []);
  const predictionLinks = cupRoundPredictionLinks(predictions.view, cup.id);
  const champion = cupChampion({
    status: cup.status,
    rounds: cup.rounds ?? [],
    standings: cup.standings ?? [],
    coachNameByTeamId: Object.fromEntries(
      (cup.participants ?? []).map((p) => [p.id, p.owner.coachName]),
    ),
  });
  const cupAdjusted = Boolean(
    rc &&
      (Object.keys(rc.tierBudgets).length > 0 ||
        Object.keys(rc.rosterBudgetOverrides).length > 0 ||
        Object.keys(rc.tierStartingPsp).length > 0 ||
        Object.keys(rc.rosterStartingPspOverrides).length > 0),
  );

  return (
    <div className="w-full p-4 sm:p-6 space-y-6">
      {/* Header — titre sur sa propre ligne, badges en dessous qui passent
          à la ligne : sur mobile, titre + badges dans une seule rangée
          écrasaient le titre mot par mot et poussaient les badges hors
          de l'écran. */}
      <div>
        <div className="min-w-0">
          <button
            onClick={() => router.push("/cups")}
            className="text-sm text-gray-600 hover:text-gray-800 mb-2 inline-flex items-center gap-1"
          >
            ← Retour aux coupes
          </button>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-nuffle-anthracite break-words">
            {cup.name}
          </h1>
          <div
            data-testid="cup-header-badges"
            className="mt-2 flex flex-wrap items-center gap-2"
          >
            {cup.status === "ouverte" && (
              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                Ouverte
              </span>
            )}
            {cup.status === "en_cours" && (
              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                En cours
              </span>
            )}
            {cup.status === "terminee" && (
              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800">
                Terminée
              </span>
            )}
            {cup.status === "archivee" && (
              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-800">
                Archivée
              </span>
            )}
            {cup.isCreator && (
              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-nuffle-gold/20 text-nuffle-bronze">
                Créateur
              </span>
            )}
            <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700">
              {rulesetLabels[cup.ruleset] || cup.ruleset}
            </span>
            {cup.tournamentRuleset && (
              <span
                data-testid="cup-tournament-ruleset-badge"
                className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700"
              >
                🏆 {tournamentRulesetLabel ?? cup.tournamentRuleset}
              </span>
            )}
            {!cup.isPublic && (
              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800">
                🔒 Privée
              </span>
            )}
          </div>
          <p className="text-sm text-gray-600 mt-2 break-words">
            Créée par{" "}
            <span className="font-medium">{cup.creator.coachName}</span>
            {" • "}
            {cup.participantCount} équipe{cup.participantCount > 1 ? "s" : ""}
          </p>
          {cup.description && (
            <p
              data-testid="cup-description"
              className="text-sm text-gray-700 mt-2 whitespace-pre-line"
            >
              {cup.description}
            </p>
          )}
          {(cup.isCreator === true || currentUserIsAdmin) &&
            cup.status !== "archivee" && (
              <Link
                href={`/cups/${cup.id}/edit`}
                data-testid="cup-edit-cta"
                className="mt-3 inline-block rounded-lg border border-nuffle-gold px-3 py-1.5 text-sm font-medium text-nuffle-anthracite hover:bg-nuffle-gold/10"
              >
                ✏️ Modifier la coupe
              </Link>
            )}
          {!cup.isPublic && cup.isCreator && (
            <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
              <p className="text-sm font-medium text-blue-900 mb-2">
                🔗 Lien de partage pour cette coupe privée :
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={`${typeof window !== "undefined" ? window.location.origin : ""}/cups/${cup.id}`}
                  className="min-w-0 flex-1 px-3 py-2 bg-white border border-blue-300 rounded text-sm font-mono"
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                />
                <button
                  onClick={() => {
                    const url = `${window.location.origin}/cups/${cup.id}`;
                    navigator.clipboard.writeText(url);
                    alert("Lien copié dans le presse-papiers !");
                  }}
                  className="shrink-0 px-4 py-2 bg-blue-600 text-white rounded text-sm font-medium hover:bg-blue-700 transition-colors"
                >
                  Copier
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Error Message */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 flex items-center gap-2">
          <span>⚠️</span>
          <span>{error}</span>
        </div>
      )}

      {/* Palmarès : champion et Oracle d'une coupe jouée (récap de saison
          d'une ligue). */}
      <CupChampionBanner
        cupId={cup.id}
        champion={champion}
        oracles={champion ? cupOracles(predictions.board?.coach) : []}
      />

      {/* Documents officiels (règlement, affiche...). Dépôt réservé au
          créateur de la coupe — et aux admins, reconnus côté serveur. */}
      <CompetitionDocuments
        scope="cups"
        competitionId={cupId}
        canManage={cup.isCreator === true || currentUserIsAdmin}
      />

      {/* Blog de la coupe : articles des coachs (flag `competition_blog`). */}
      <CompetitionBlogPanel competition={blogCompetition} />

      {/* Cup Details */}
      <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-4 sm:p-6">
        <div className="space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-900 mb-2">
              Informations
            </h2>
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap justify-between gap-x-3">
                <span className="text-gray-600">Créée le :</span>
                <span className="font-medium text-right">
                  {new Date(cup.createdAt).toLocaleDateString("fr-FR", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Statut :</span>
                <span className="font-medium">
                  {cup.status === "ouverte" && "Ouverte aux inscriptions"}
                  {cup.status === "en_cours" && "En cours"}
                  {cup.status === "terminee" && "Terminée"}
                  {cup.status === "archivee" && "Archivée"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Visibilité :</span>
                <span className="font-medium">
                  {cup.isPublic ? (
                    <span className="text-green-700">Publique</span>
                  ) : (
                    <span className="text-gray-700">Privée</span>
                  )}
                </span>
              </div>
              {cup.tieBreakRules && cup.tieBreakRules.length > 0 && (
                <div
                  data-testid="cup-tiebreak-rules"
                  className="mt-4 pt-4 border-t border-gray-200"
                >
                  <h3 className="text-sm font-semibold text-gray-900 mb-1">
                    Critères de classement
                  </h3>
                  <p className="text-xs text-gray-500 mb-2">
                    Départages appliqués dans cet ordre, du premier au dernier.
                  </p>
                  <ol className="flex flex-wrap items-center gap-1.5">
                    {cup.tieBreakRules.map((slug, index) => (
                      <li
                        key={slug}
                        className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700"
                      >
                        <span className="tabular-nums text-gray-400">
                          {index + 1}.
                        </span>{" "}
                        {CUP_TIE_BREAK_LABELS[slug] ?? slug}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {cup.scoringConfig && (
                <div className="mt-4 pt-4 border-t border-gray-200">
                  <h3 className="text-sm font-semibold text-gray-900 mb-2">
                    Système de points
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-gray-600">Victoire :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.winPoints} pts
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Nul :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.drawPoints} pts
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Défaite :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.lossPoints} pts
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Forfait :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.forfeitPoints} pts
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <span className="text-gray-600">Touchdown :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.touchdownPoints} pts
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Sortie sur bloc :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.blockCasualtyPoints} pts
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Agression :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.foulCasualtyPoints} pts
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Passe :</span>
                        <span className="font-medium">
                          {cup.scoringConfig.passPoints} pts
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
              {cup.rulesConfig &&
                (cup.rulesConfig.resurrectionMode ||
                  parseCupInducementMode(cup.rulesConfig.inducementMode) ||
                  Object.keys(cup.rulesConfig.tierBudgets).length > 0 ||
                  Object.keys(cup.rulesConfig.rosterBudgetOverrides).length >
                    0 ||
                  Object.keys(cup.rulesConfig.tierStartingPsp).length > 0 ||
                  Object.keys(cup.rulesConfig.rosterStartingPspOverrides)
                    .length > 0) && (
                  <div
                    className="pt-2 border-t border-gray-200"
                    data-testid="cup-rules-display"
                  >
                    <div className="text-sm font-semibold text-gray-700 mb-2">
                      Règles de composition
                    </div>
                    {cup.rulesConfig.resurrectionMode && (
                      <div className="inline-flex items-center gap-1 px-2 py-1 mb-2 bg-emerald-100 text-emerald-800 rounded text-xs font-medium">
                        ♻️ Mode résurrection
                      </div>
                    )}
                    <CupInducementRulesSummary
                      mode={cup.rulesConfig.inducementMode}
                      allowed={cup.rulesConfig.allowedInducements}
                      packSlugs={
                        cup.tournamentRuleset
                          ? packInducementSlugs(
                              tournamentRulesetDefinition?.allowedInducements,
                            )
                          : null
                      }
                      rulesetLabel={tournamentRulesetLabel}
                    />
                    {(Object.keys(cup.rulesConfig.tierBudgets).length > 0 ||
                      Object.keys(cup.rulesConfig.tierStartingPsp).length >
                        0) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
                        {Object.keys(cup.rulesConfig.tierBudgets).length >
                          0 && (
                          <div className="text-xs text-gray-600">
                            <span className="font-medium">
                              Budgets par tier :{" "}
                            </span>
                            {Object.entries(cup.rulesConfig.tierBudgets)
                              .map(([tier, b]) => `${tier} : ${b}k`)
                              .join(" · ")}
                          </div>
                        )}
                        {Object.keys(cup.rulesConfig.tierStartingPsp).length >
                          0 && (
                          <div className="text-xs text-gray-600">
                            <span className="font-medium">
                              PSP de départ :{" "}
                            </span>
                            {Object.entries(cup.rulesConfig.tierStartingPsp)
                              .map(([tier, p]) => `${tier} : ${p}`)
                              .join(" · ")}
                          </div>
                        )}
                      </div>
                    )}
                    {Object.keys(cup.rulesConfig.rosterBudgetOverrides).length >
                      0 && (
                      <div className="text-xs text-gray-600 mt-1">
                        <span className="font-medium">
                          Overrides budget roster :{" "}
                        </span>
                        {Object.entries(cup.rulesConfig.rosterBudgetOverrides)
                          .map(([slug, b]) => `${getRosterName(slug)} : ${b}k`)
                          .join(" · ")}
                      </div>
                    )}
                    {Object.keys(cup.rulesConfig.rosterStartingPspOverrides)
                      .length > 0 && (
                      <div className="text-xs text-gray-600 mt-1">
                        <span className="font-medium">
                          Overrides PSP roster :{" "}
                        </span>
                        {Object.entries(
                          cup.rulesConfig.rosterStartingPspOverrides,
                        )
                          .map(([slug, p]) => `${getRosterName(slug)} : ${p}`)
                          .join(" · ")}
                      </div>
                    )}
                  </div>
                )}
              {/* L'archivage (depuis n'importe quel statut) et la suppression
                  vivent dans le panneau « Gestion de la compétition » plus bas. */}
              {cup.isCreator && cup.status === "en_cours" && (
                <div className="flex justify-between items-center pt-2 border-t border-gray-200">
                  <span className="text-gray-600">Terminer la coupe :</span>
                  <button
                    onClick={async () => {
                      if (
                        !confirm(
                          "Êtes-vous sûr de vouloir terminer cette coupe ?",
                        )
                      ) {
                        return;
                      }
                      try {
                        await postJSON(`/cup/${cupId}/status`, {
                          status: "terminee",
                        });
                        loadCup();
                      } catch (err: any) {
                        setError(
                          err.message ||
                            "Erreur lors de la mise à jour du statut",
                        );
                      }
                    }}
                    className="px-4 py-2 bg-gray-600 text-white rounded-lg text-sm font-medium hover:bg-gray-700 transition-all"
                  >
                    Terminer la coupe
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Archivage / suppression par le commissaire (ou un admin). */}
          <div className="pt-4 border-t border-gray-200">
            <CompetitionLifecyclePanel
              kind="cup"
              competitionId={cup.id}
              name={cup.name}
              archived={cup.status === "archivee"}
              canManage={cup.isCreator === true || currentUserIsAdmin}
              onArchived={() => {
                void loadCup();
              }}
              onDeleted={() => router.push("/cups")}
            />
          </div>

          {cup.isCreator && cup.status === "ouverte" && (
            <div className="pt-4 border-t border-gray-200">
              <CupInvitationsManager cupId={cup.id} />
            </div>
          )}

          <div className="pt-4 border-t border-gray-200">
            <h2 className="text-lg font-semibold text-gray-900 mb-3">
              Équipes inscrites ({cup.participants.length})
            </h2>
            {cup.participants.length === 0 ? (
              <p className="text-sm text-gray-500">
                Aucune équipe inscrite pour le moment
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {cup.participants.map((participant) => {
                  const isMyTeam =
                    cup.userParticipatingTeamIds?.includes(participant.id) ||
                    false;
                  // Propriétaire : inscriptions ouvertes ; commissaire / admin :
                  // toute équipe, tant que la coupe n'est pas terminée.
                  const removal = participantRemovalAction({
                    isCommissioner: cup.isCreator === true,
                    isAdmin: currentUserIsAdmin,
                    isMyTeam,
                    status: cup.status,
                    validated: cup.validated,
                  });
                  return (
                    <div
                      key={participant.id}
                      className="p-3 bg-gray-50 rounded-lg border border-gray-200 relative"
                    >
                      <div className="flex items-start gap-2">
                        <TeamLogo
                          slug={participant.roster}
                          logoUrl={participant.logoUrl ?? null}
                          size={36}
                          className="shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-gray-900">
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={participant.id}
                              canViewRoster
                              testIdSuffix={`participant-${participant.id}`}
                            >
                              {participant.name}
                            </TeamRosterLink>
                          </div>
                          <div className="text-xs text-gray-500 mt-1 flex items-center gap-1.5">
                            <RosterBadge slug={participant.roster} />
                            <span>{participant.owner.coachName}</span>
                          </div>
                        </div>
                      </div>
                      {/* Même point d'entrée que le bouton de la ligue. */}
                      <Link
                        href={dynamicRoute(
                          teamRosterHref("cup", cup.id, participant.id),
                        )}
                        data-testid={`cup-view-roster-${participant.id}`}
                        className="mt-2 inline-block rounded border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-100"
                      >
                        👥 Voir le roster
                      </Link>
                      {removal && (
                        <button
                          onClick={() =>
                            handleUnregister(
                              participant.id,
                              participantRemovalConfirm({
                                teamName: participant.name,
                                coachName: participant.owner.coachName,
                                byCommissioner: removal.byCommissioner,
                                cupStarted: (cup.rounds ?? []).length > 0,
                              }),
                            )
                          }
                          data-testid={`cup-remove-team-${participant.id}`}
                          className="mt-2 w-full px-3 py-1.5 bg-red-100 text-red-700 rounded text-xs font-medium hover:bg-red-200 transition-all"
                        >
                          {removal.label}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Poules : composition réservée au commissaire. Figée dès la
              première ronde — réaffecter après coup réécrirait un classement
              déjà joué (le serveur refuse, l'écran passe en lecture seule). */}
          {(cup.isCreator === true || currentUserIsAdmin) && (
            <div className="pt-6 border-t border-gray-200">
              <CupPoolsManagerPanel
                cupId={cup.id}
                participants={(cup.participants ?? [])
                  .filter(
                    (p): p is typeof p & { participantId: string } =>
                      typeof p.participantId === "string",
                  )
                  .map((p) => ({
                    participantId: p.participantId,
                    teamName: p.name,
                    poolId: p.poolId ?? null,
                  }))}
                editable={(cup.rounds ?? []).length === 0}
                onChanged={() => {
                  void loadCup();
                }}
              />
            </div>
          )}

          {/* Rondes suisses : visibles dès que la coupe est validée (ou qu'une
              ronde existe). Le commissaire y génère les rondes ; les coachs y
              créent le match local de leur rencontre. */}
          {(cup.status !== "ouverte" || (cup.rounds ?? []).length > 0) && (
            <div className="pt-6 border-t border-gray-200">
              {/* Exports imprimables : ronde, classement, tops, calendrier,
                  play-offs, statistiques. */}
              <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
                {/* Raccourci du commissaire : feuilles soumises par les deux
                    coachs, en attente de sa validation (même page que la
                    cible de la notification). */}
                {(cup.isCreator === true || currentUserIsAdmin) &&
                  sheetsToValidate > 0 && (
                    <Link
                      href={dynamicRoute(`/cups/${cup.id}/pending-validations`)}
                      data-testid="cup-pending-validations-link"
                      className="mr-auto rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100"
                    >
                      📝 {sheetsToValidate} feuille
                      {sheetsToValidate > 1 ? "s" : ""} à valider
                    </Link>
                  )}
                {(cup.isCreator === true || currentUserIsAdmin) && (cup.status === "terminee" || cup.status === "archivee") && <NafExport rounds={cup.rounds ?? []} />}
                <CupPdfExports
                  cup={{
                    ...cup,
                    participantPools: poolIdByTeamId(cup.participants ?? []),
                  }}
                />
              </div>
              <div className="mb-4">
                <CupPredictionsSummary
                  cupId={cup.id}
                  view={predictions.view}
                  board={predictions.board}
                  error={predictions.error}
                />
              </div>
              <div className="mb-4">
                <CupNextMatchesPanel
                  cupId={cup.id}
                  rounds={cup.rounds ?? []}
                  currentUserId={currentUserId}
                />
              </div>
              <CupRoundsView
                cupId={cup.id}
                cupStatus={cup.status}
                rounds={cup.rounds ?? []}
                isCommissioner={cup.isCreator === true || currentUserIsAdmin}
                myTeamIds={cup.userParticipatingTeamIds ?? []}
                participantCount={cup.participantCount}
                participants={(cup.participants ?? []).map((p) => ({
                  id: p.id,
                  name: p.name,
                }))}
                poolNamesById={poolNamesById(cup.pools ?? [])}
                poolIdByTeamId={poolIdByTeamId(cup.participants ?? [])}
                preferredPoolId={preferredPoolIdFor(
                  cup.participants ?? [],
                  cup.userParticipatingTeamIds ?? [],
                )}
                predictionLinks={predictionLinks}
                onChanged={() => {
                  void loadCup();
                  // Une ronde générée, annulée ou close change les pronostics.
                  void predictions.reload();
                }}
              />
            </div>
          )}

          {cup.standings && cup.standings.length > 0 && (
            <div className="pt-6 border-t border-gray-200">
              <h2 className="text-lg font-semibold text-gray-900 mb-3">
                Classement
              </h2>
              {/*
                Une coupe à poules a UN classement par poule — le général
                mélangerait des équipes qui ne se rencontrent pas. La barre
                de qualification est marquée par le quota de la poule.
              */}
              {(cup.poolStandings ?? []).length > 0 ? (
                <div className="space-y-5">
                  {(cup.poolStandings ?? []).map((pool) => (
                    <div key={pool.poolId} className="space-y-2">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-700">
                        {pool.poolName}
                      </h3>
                      <CupStandings
                        standings={pool.standings}
                        testId={`cup-standings-${pool.poolId}`}
                        qualifies={pool.qualifiesForPlayoffs}
                        cupId={cup.id}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <CupStandings standings={cup.standings} cupId={cup.id} />
              )}
            </div>
          )}

          {/* Play-offs : le panneau de lancement n'apparaît qu'au
              commissaire ; le bracket, à tous, une fois publié. */}
          {cup.status !== "ouverte" && (
            <div className="pt-6 border-t border-gray-200">
              <CupPlayoffBracketView
                cupId={cup.id}
                isCommissioner={cup.isCreator === true || currentUserIsAdmin}
                eligibleTeams={(cup.participants ?? []).map((p) => ({
                  id: p.id,
                  name: p.name,
                }))}
                onChanged={() => {
                  void loadCup();
                }}
              />
            </div>
          )}
          {/* S27.1j — bracket visuel additif (vue chronologique) */}
          {cup.matches && cup.matches.length > 0 && (
            <div className="pt-6 border-t border-gray-200">
              <CupBracketView matches={cup.matches} cupId={cup.id} />
            </div>
          )}
          {cup.matches && cup.matches.length > 0 && (
            <div className="pt-6 border-t border-gray-200">
              {/* Résultats matérialisés par la validation des feuilles de
                  match : la ligne est un RÉCAPITULATIF, pas une partie à
                  ouvrir — la saisie et la relecture passent par la feuille
                  de la rencontre (section « Rondes » ci-dessus). */}
              <h2 className="text-lg font-semibold text-gray-900 mb-3">
                Matchs de la coupe
              </h2>
              <div className="space-y-3">
                {cup.matches.map((match) => (
                  <div
                    key={match.id}
                    data-testid={`cup-match-row-${match.id}`}
                    className="w-full flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between px-3 sm:px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg text-left"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {/* Logo + nom groupés : au retour à la ligne, un
                            logo ne se sépare plus de son équipe. */}
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <TeamLogo
                            slug={match.teamA.roster}
                            logoUrl={match.teamA.logoUrl ?? null}
                            size={24}
                            className="shrink-0"
                          />
                          <span className="min-w-0 break-words font-medium text-gray-900">
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={match.teamA.id}
                              canViewRoster
                              testIdSuffix={`match-${match.id}-a`}
                            >
                              {match.teamA.name}
                            </TeamRosterLink>
                          </span>
                        </span>
                        <span className="text-xs text-gray-500">vs</span>
                        <span className="inline-flex min-w-0 items-center gap-2">
                          {match.teamB ? (
                            <TeamLogo
                              slug={match.teamB.roster}
                              logoUrl={match.teamB.logoUrl ?? null}
                              size={24}
                              className="shrink-0"
                            />
                          ) : null}
                          <span className="min-w-0 break-words font-medium text-gray-900">
                            {match.teamB ? (
                              <TeamRosterLink
                                competition="cup"
                                leagueId={cup.id}
                                teamId={match.teamB.id}
                                canViewRoster
                                testIdSuffix={`match-${match.id}-b`}
                              >
                                {match.teamB.name}
                              </TeamRosterLink>
                            ) : (
                              "??"
                            )}
                          </span>
                        </span>
                        {match.status === "completed" &&
                          match.scoreTeamA !== null &&
                          match.scoreTeamB !== null && (
                            <span className="whitespace-nowrap text-sm font-semibold text-gray-800 sm:ml-2">
                              {match.scoreTeamA} - {match.scoreTeamB}
                            </span>
                          )}
                      </div>
                      <div className="text-xs text-gray-500 mt-1">
                        {new Date(match.createdAt).toLocaleDateString("fr-FR", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-x-3 text-xs text-gray-600 sm:block sm:text-right">
                      <div className="whitespace-nowrap">
                        {match.status === "completed"
                          ? "Terminée"
                          : match.status === "in_progress"
                            ? "En cours"
                            : "En préparation"}
                      </div>
                      <div className="whitespace-nowrap sm:mt-1">
                        {match.isPublic ? "🌍 Public" : "🔒 Privé"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {cup.actionAwards && (
            <div className="pt-6 border-t border-gray-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-gray-900">
                  Podiums par type d'action
                </h2>
                <Link
                  href={dynamicRoute(`/cups/${cup.id}/stats`)}
                  data-testid="cup-stats-link-awards"
                  className="text-sm font-medium text-nuffle-bronze hover:underline"
                >
                  📊 Tops par équipe →
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Le Pichichi du TD */}
                {cup.actionAwards.topScorers &&
                  cup.actionAwards.topScorers.length > 0 && (
                    <div className="bg-yellow-100 border border-yellow-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-yellow-900 mb-2">
                        Le Pichichi du TD
                      </h3>
                      {cup.actionAwards.topScorers.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} TD
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* The Wall */}
                {cup.actionAwards.bestDefense &&
                  cup.actionAwards.bestDefense.length > 0 && (
                    <div className="bg-blue-100 border border-blue-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-blue-900 mb-2">
                        The Wall
                      </h3>
                      {cup.actionAwards.bestDefense.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} TD encaissé
                            {entry.value > 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* La BASH ! */}
                {cup.actionAwards.bashers &&
                  cup.actionAwards.bashers.length > 0 && (
                    <div className="bg-red-100 border border-red-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-red-900 mb-2">
                        La BASH !
                      </h3>
                      {cup.actionAwards.bashers.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} élimination
                            {entry.value > 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* La Honte */}
                {cup.actionAwards.shamePassers &&
                  cup.actionAwards.shamePassers.length > 0 && (
                    <div className="bg-purple-100 border border-purple-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-purple-900 mb-2">
                        La Honte
                      </h3>
                      {cup.actionAwards.shamePassers.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} passe{entry.value > 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Crampons affûtés */}
                {cup.actionAwards.foulExperts &&
                  cup.actionAwards.foulExperts.length > 0 && (
                    <div className="bg-orange-100 border border-orange-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-orange-900 mb-2">
                        Crampons affûtés
                      </h3>
                      {cup.actionAwards.foulExperts.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} agression{entry.value > 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Les Indestructibles */}
                {cup.actionAwards.indestructible &&
                  cup.actionAwards.indestructible.length > 0 && (
                    <div className="bg-emerald-100 border border-emerald-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-emerald-900 mb-2">
                        Les Indestructibles
                      </h3>
                      {cup.actionAwards.indestructible.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} sortie{entry.value > 1 ? "s" : ""}{" "}
                            subie{entry.value > 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Les Martyrs */}
                {cup.actionAwards.martyrs &&
                  cup.actionAwards.martyrs.length > 0 && (
                    <div className="bg-rose-100 border border-rose-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-rose-900 mb-2">
                        Les Martyrs
                      </h3>
                      {cup.actionAwards.martyrs.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} victime{entry.value > 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Les Perméables */}
                {cup.actionAwards.permeable &&
                  cup.actionAwards.permeable.length > 0 && (
                    <div className="bg-sky-100 border border-sky-300 rounded-xl p-4 shadow-sm">
                      <h3 className="text-sm font-bold text-sky-900 mb-2">
                        Les Perméables
                      </h3>
                      {cup.actionAwards.permeable.map((entry) => (
                        <div
                          key={entry.teamId}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 font-medium text-gray-900 break-words">
                            <TeamLogo
                              slug={entry.roster}
                              logoUrl={entry.logoUrl ?? null}
                              size={20}
                              className="shrink-0"
                            />
                            <TeamRosterLink
                              competition="cup"
                              leagueId={cup.id}
                              teamId={entry.teamId}
                              canViewRoster
                              testIdSuffix={`award-${entry.teamId}`}
                            >
                              {entry.teamName}
                            </TeamRosterLink>
                          </span>
                          <span className="shrink-0 whitespace-nowrap font-semibold text-gray-800">
                            {entry.value} TD encaissé
                            {entry.value > 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Classements individuels (par joueur) */}
      {cup.playerLeaderboards &&
        cup.playerLeaderboardCategories &&
        cup.playerLeaderboardCategories.some(
          (c) => (cup.playerLeaderboards?.[c.key]?.length ?? 0) > 0,
        ) && (
          <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-4 sm:p-6">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-gray-900">
                Classements individuels
              </h2>
              <Link
                href={dynamicRoute(`/cups/${cup.id}/stats`)}
                data-testid="cup-stats-link"
                className="text-sm font-medium text-nuffle-bronze hover:underline"
              >
                📊 Toutes les statistiques →
              </Link>
            </div>
            <p className="text-xs text-gray-500 mb-4">
              Agrégés depuis les actions saisies. Pas de « future star » (PSP)
              ni de « MVP » en coupe.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {cup.playerLeaderboardCategories.map((cat) => {
                const rows = cup.playerLeaderboards?.[cat.key] ?? [];
                if (rows.length === 0) return null;
                return (
                  <div
                    key={cat.key}
                    className="border border-gray-200 rounded-lg p-4"
                    data-testid={`cup-leaderboard-${cat.key}`}
                  >
                    <h3 className="text-sm font-bold text-gray-900">
                      {cat.label}
                    </h3>
                    <p className="text-[11px] text-gray-500 mb-2">
                      {cat.description}
                    </p>
                    <ol className="space-y-1">
                      {rows.map((row) => (
                        <li
                          key={row.playerId}
                          className="flex items-center justify-between text-sm"
                        >
                          <span className="min-w-0 truncate">
                            <span className="text-gray-400 mr-1">
                              {row.rank}.
                            </span>
                            <span className="font-medium text-gray-900">
                              {row.playerName}
                            </span>
                            <span className="text-gray-500">
                              {" "}
                              ·{" "}
                              <TeamRosterLink
                                competition="cup"
                                leagueId={cup.id}
                                teamId={row.teamId}
                                canViewRoster
                                testIdSuffix={`leader-${cat.key}-${row.playerId}`}
                              >
                                {row.teamName}
                              </TeamRosterLink>
                            </span>
                          </span>
                          <span className="shrink-0 font-semibold text-gray-800 ml-2">
                            {row.value}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      {/* Actions */}
      <div className="space-y-3">
        {cup.isCreator && cup.status === "ouverte" && !cup.validated && (
          <button
            onClick={handleValidate}
            className="px-5 py-2.5 bg-nuffle-gold text-white rounded-lg font-medium hover:bg-nuffle-gold/90 transition-all"
          >
            Fermer les inscriptions
          </button>
        )}
        {!cup.hasTeamParticipating &&
          cup.status === "ouverte" &&
          eligibleTeams.length > 0 && (
            <div className="space-y-2">
              <label className="block text-sm font-medium text-gray-700">
                Choisir une équipe à inscrire
              </label>
              <div className="flex gap-2">
                <select
                  value={selectedTeamId}
                  onChange={(e) => setSelectedTeamId(e.target.value)}
                  className="flex-1 border border-gray-300 rounded-lg px-4 py-2.5 focus:ring-2 focus:ring-nuffle-gold focus:border-nuffle-gold outline-none transition-all"
                >
                  <option value="">-- Sélectionner une équipe --</option>
                  {eligibleTeams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name} ({getRosterName(team.roster)})
                    </option>
                  ))}
                </select>
                {cupAdjusted ? (
                  <button
                    onClick={() =>
                      selectedTeamId &&
                      router.push(
                        dynamicRoute(buildForCupHref(cup, selectedTeamId)),
                      )
                    }
                    disabled={!selectedTeamId}
                    className="px-5 py-2.5 bg-nuffle-gold text-white rounded-lg font-medium hover:bg-nuffle-gold/90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    data-testid="cup-adapt-existing-team"
                  >
                    Adapter à la coupe
                  </button>
                ) : (
                  <button
                    onClick={handleRegister}
                    disabled={!selectedTeamId}
                    className="px-5 py-2.5 bg-green-600 text-white rounded-lg font-medium hover:bg-green-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    data-testid="cup-register-as-is"
                  >
                    Inscrire tel quel
                  </button>
                )}
              </div>
              <p className="text-xs text-gray-500">
                {cupAdjusted ? (
                  <>
                    Cette coupe applique des règles ajustées (budget/PSP) :
                    l'inscription crée une <strong>copie adaptée</strong> de
                    l'équipe choisie avec le budget et les PSP de la coupe à
                    dépenser (l'équipe de base reste disponible).
                  </>
                ) : (
                  <>
                    Cette coupe n'applique aucun ajustement : l'équipe est
                    inscrite <strong>telle quelle</strong>.
                  </>
                )}
              </p>
            </div>
          )}
        {!cup.hasTeamParticipating && cup.status === "ouverte" && (
          <div className="mt-3">
            <a
              href={buildForCupHref(cup)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-nuffle-gold text-white rounded-lg font-medium hover:bg-nuffle-gold/90 transition-all"
              data-testid="cup-build-for-cup"
            >
              🛠️ Construire une équipe pour cette coupe
            </a>
            <p className="text-xs text-gray-500 mt-1">
              Le budget et les PSP de départ seront appliqués automatiquement et
              non modifiables ; l'équipe sera inscrite directement.
            </p>
          </div>
        )}
        {!cup.hasTeamParticipating &&
          cup.status === "ouverte" &&
          eligibleTeams.length === 0 && (
            <div className="text-sm text-gray-600 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
              Aucune équipe disponible avec le ruleset{" "}
              {rulesetLabels[cup.ruleset] || cup.ruleset}. Créez-en une ou
              modifiez une équipe existante.
            </div>
          )}
        {cup.hasTeamParticipating && (
          <div className="px-5 py-2.5 bg-gray-100 text-gray-700 rounded-lg font-medium">
            ✓ Une de vos équipes est inscrite à cette coupe
          </div>
        )}
        {teams.length === 0 &&
          !cup.hasTeamParticipating &&
          cup.status === "ouverte" && (
            <div className="text-sm text-gray-600 p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
              <p className="mb-2">
                Vous devez créer une équipe pour participer à une coupe.
              </p>
              {/* Le lien DOIT porter le contexte de la coupe : sans lui, le
                  builder repart sur le budget natif du roster (1 000 kpo) et
                  un pool de 0 PSP, et l'équipe obtenue est refusée à
                  l'inscription (édition, format ou règlement différents). */}
              <a
                href={buildForCupHref(cup)}
                data-testid="cup-build-first-team"
                className="text-blue-600 hover:text-blue-800 underline"
              >
                Créer une équipe pour cette coupe →
              </a>
            </div>
          )}
      </div>
    </div>
  );
}
