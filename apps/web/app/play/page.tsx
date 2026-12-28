"use client";
import { useEffect, useState, useCallback } from "react";
import { API_BASE } from "../auth-client";
import { apiRequest } from "../lib/api-client";
import { useLanguage } from "../contexts/LanguageContext";
import { useMatchmakingSocket } from "./hooks/useMatchmakingSocket";
import { useFeatureFlag } from "../hooks/useFeatureFlag";
import { AI_TRAINING_FLAG, PLAY_MATCHMAKING_FLAG, PLAY_ADVANCED_FLAG } from "../lib/featureFlagKeys";

interface MatchTokenResponse {
  match: { id: string };
  matchToken: string;
}

interface MatchSummary {
  id: string;
  status: string;
  createdAt: string;
  lastMoveAt: string | null;
  isMyTurn: boolean;
  score: { teamA: number; teamB: number };
  half: number;
  turn: number;
  myTeam: { coachName: string; teamName: string; rosterName?: string; eloRating?: number } | null;
  opponent: { coachName: string; teamName: string; rosterName?: string; eloRating?: number } | null;
}

interface TeamOption {
  id: string;
  name: string;
  roster: string;
  currentValue: number;
}

interface QueueStatus {
  inQueue: boolean;
  status?: string;
  teamId?: string;
  teamValue?: number;
  matchId?: string | null;
  joinedAt?: string;
}

async function apiPost(path: string, body?: unknown) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: token ? `Bearer ${token}` : "",
    },
    body: JSON.stringify(body ?? {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `Erreur ${res.status}`);
  return json;
}

async function apiDelete(path: string) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    method: "DELETE",
    headers: { Authorization: token ? `Bearer ${token}` : "" },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error || `Erreur ${res.status}`);
  return json;
}

async function apiGet(path: string) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: token ? `Bearer ${token}` : "" },
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || `Erreur ${res.status}`);
  return res.json();
}

function getStatusLabel(status: string, lang: string): string {
  if (lang === "en") {
    switch (status) {
      case "active": return "In progress";
      case "pending": return "Pending";
      case "prematch": case "prematch-setup": return "Setup";
      case "ended": return "Finished";
      default: return status;
    }
  }
  switch (status) {
    case "active": return "En cours";
    case "pending": return "En attente";
    case "prematch": case "prematch-setup": return "Configuration";
    case "ended": return "Termine";
    default: return status;
  }
}

function getStatusColor(status: string): string {
  switch (status) {
    case "active": return "bg-green-500";
    case "pending": return "bg-yellow-500";
    case "prematch": case "prematch-setup": return "bg-blue-500";
    case "ended": return "bg-gray-500";
    default: return "bg-gray-400";
  }
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function formatTV(tv: number): string {
  return `${Math.round(tv / 1000)}k`;
}

export default function PlayPage() {
  const { t, language: lang } = useLanguage();
  const aiTrainingEnabled = useFeatureFlag(AI_TRAINING_FLAG);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const matchmaking = useFeatureFlag(PLAY_MATCHMAKING_FLAG);
  const advanced = useFeatureFlag(PLAY_ADVANCED_FLAG);
  const [solo, setSolo] = useState(false);
  const training = solo && aiTrainingEnabled;
  const [invited, setInvited] = useState(false);
  const [matchIdInput, setMatchIdInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  // Match creation options
  const [selectedTerrain, setSelectedTerrain] = useState("grass");
  const [asyncMode, setAsyncMode] = useState(false);
  const [deadlineHours, setDeadlineHours] = useState(24);
  useEffect(() => {
    const invitation = new URLSearchParams(window.location.search).get("join");
    if (invitation) { setMatchIdInput(invitation); setInvited(true); }
  }, []);
  const [turnTimerEnabled, setTurnTimerEnabled] = useState(true);
  // N.2 — Mode simplifie pour debutants (leverager SIMPLIFIED_RULES)
  const [simplifiedMode, setSimplifiedMode] = useState(false);

  // Matchmaking state
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [queueStatus, setQueueStatus] = useState<QueueStatus>({ inQueue: false });
  const [searching, setSearching] = useState(false);
  const [searchElapsed, setSearchElapsed] = useState(0);

  // N.4 — Mode pratique contre IA
  const [practiceTeamId, setPracticeTeamId] = useState("");
  const [practiceDifficulty, setPracticeDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (aiTrainingEnabled && params.get("training") === "intro" && !params.has("join")) {
      setSolo(true);
      setPracticeDifficulty("easy");
    }
  }, [aiTrainingEnabled]);
  const [startingPractice, setStartingPractice] = useState(false);

  // WebSocket notification for matchmaking — instant notification when match found
  // Polling (below) serves as fallback per A.8
  useMatchmakingSocket({
    searching,
    onMatchFound: useCallback((matchId: string) => {
      setSearching(false);
      window.location.href = `/play/${matchId}`;
    }, []),
  });

  const loadMatches = useCallback(async () => {
    try {
      setLoadingMatches(true);
      const data = await apiRequest<{ matches: MatchSummary[] }>("/match/my-matches");
      setMatches(data.matches || []);
    } catch {
      // silently fail
    } finally {
      setLoadingMatches(false);
    }
  }, []);

  const loadTeams = useCallback(async () => {
    try {
      const data = await apiRequest<{ teams: TeamOption[] }>("/team/mine");
      setTeams(data.teams || []);
    } catch {
      // silently fail
    }
  }, []);

  const loadQueueStatus = useCallback(async () => {
    try {
      const data = await apiGet("/matchmaking/status");
      setQueueStatus(data);
      if (data.inQueue && data.status === "searching") {
        setSearching(true);
      }
      if (data.inQueue && data.status === "matched" && data.matchId) {
        // Verify match still exists and is not ended before redirecting
        try {
          const summary = await apiRequest<{ status?: string }>(
            `/match/${data.matchId}/summary`,
          );
          if (summary?.status === "ended") {
            // Match is finished — clean up stale queue entry, don't redirect
            await apiDelete("/matchmaking/leave").catch(() => {});
            localStorage.removeItem("match_token");
            setQueueStatus({ inQueue: false });
            setSearching(false);
          } else {
            window.location.href = `/play/${data.matchId}`;
          }
        } catch {
          // Match no longer exists — clean up stale queue entry
          await apiDelete("/matchmaking/leave").catch(() => {});
          localStorage.removeItem("match_token");
          setQueueStatus({ inQueue: false });
          setSearching(false);
        }
      }
    } catch {
      // silently fail
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("auth_token");
    if (!token) {
      setIsAuthenticated(false);
      return;
    }
    fetch(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => {
        if (!r.ok) {
          setIsAuthenticated(false);
          return;
        }
        setIsAuthenticated(true);
        loadMatches();
        loadTeams();
        if (matchmaking) loadQueueStatus();
      })
      .catch(() => setIsAuthenticated(false));
  }, [loadMatches, loadTeams, loadQueueStatus, matchmaking]);

  // Poll queue status while searching
  useEffect(() => {
    if (!searching) return;
    const interval = setInterval(async () => {
      try {
        const data = await apiGet("/matchmaking/status");
        setQueueStatus(data);
        if (data.inQueue && data.status === "matched" && data.matchId) {
          // Verify match still exists and is not ended before redirecting
          try {
            const summary = await apiRequest<{ status?: string }>(
              `/match/${data.matchId}/summary`,
            );
            if (summary?.status === "ended") {
              // Match is finished — clean up stale queue entry, don't redirect
              await apiDelete("/matchmaking/leave").catch(() => {});
              localStorage.removeItem("match_token");
              setSearching(false);
              setQueueStatus({ inQueue: false });
            } else {
              setSearching(false);
              window.location.href = `/play/${data.matchId}`;
            }
          } catch {
            await apiDelete("/matchmaking/leave").catch(() => {});
            localStorage.removeItem("match_token");
            setSearching(false);
            setQueueStatus({ inQueue: false });
          }
          return;
        }
        if (!data.inQueue || data.status !== "searching") {
          setSearching(false);
        }
      } catch {
        // continue polling
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [searching]);

  // Timer for search elapsed time
  useEffect(() => {
    if (!searching) {
      setSearchElapsed(0);
      return;
    }
    const interval = setInterval(() => {
      setSearchElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [searching]);

  async function createMatch() {
    setError(null);
    setCreating(true);
    try {
      const { match, matchToken } = await apiRequest<MatchTokenResponse>(
        "/match/create",
        {
          method: "POST",
          body: JSON.stringify({
            terrainSkin: selectedTerrain,
            ...(asyncMode ? { mode: "async", turnDeadlineHours: deadlineHours } : {}),
            turnTimerEnabled: !asyncMode && turnTimerEnabled,
            rulesMode: advanced && simplifiedMode ? "simplified" : "full",
          }),
        },
      );
      localStorage.setItem("match_token", matchToken);
      window.location.href = `/team/select?matchId=${match.id}`;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setCreating(false);
    }
  }

  async function joinMatch() {
    if (!matchIdInput.trim()) return;
    setError(null);
    setJoining(true);
    try {
      const { match, matchToken } = await apiRequest<MatchTokenResponse>(
        "/match/join",
        {
          method: "POST",
          body: JSON.stringify({ matchId: matchIdInput.trim() }),
        },
      );
      localStorage.setItem("match_token", matchToken);
      window.location.href = `/team/select?matchId=${match.id}`;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setJoining(false);
    }
  }

  async function startMatchmaking() {
    if (!selectedTeamId) return;
    setError(null);
    setSearching(true);
    try {
      const result = await apiPost("/matchmaking/join", { teamId: selectedTeamId });
      if (result.matched) {
        localStorage.setItem("match_token", result.matchToken);
        window.location.href = `/play/${result.matchId}`;
        return;
      }
      setQueueStatus({ inQueue: true, status: "searching", teamId: selectedTeamId, teamValue: result.teamValue });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur");
      setSearching(false);
    }
  }

  async function startPracticeMatch() {
    if (!practiceTeamId) return;
    setError(null);
    setStartingPractice(true);
    try {
      const result = await apiRequest<{
        match: { id: string };
        matchToken: string;
      }>("/match/practice", {
        method: "POST",
        body: JSON.stringify({
          terrainSkin: selectedTerrain,
          userTeamId: practiceTeamId,
          difficulty: practiceDifficulty,
        }),
      });
      const matchId = result?.match?.id;
      const matchToken = result?.matchToken;
      if (!matchId || !matchToken) {
        throw new Error("Reponse serveur inattendue");
      }
      localStorage.setItem("match_token", matchToken);
      // Team is already selected on the server (both sides), AI has already
      // auto-accepted. User just needs to accept via /waiting/:id to trigger
      // the pre-match sequence; then they land on /play/:id.
      window.location.href = `/waiting/${matchId}`;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur");
    } finally {
      setStartingPractice(false);
    }
  }

  async function cancelMatchmaking() {
    setError(null);
    try {
      await apiDelete("/matchmaking/leave");
      setSearching(false);
      setQueueStatus({ inQueue: false });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur");
    }
  }

  async function copyMatchId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // fallback
    }
  }

  const activeMatches = matches.filter((m) => m.status !== "ended");
  const myTurnCount = matches.filter((m) => m.isMyTurn && m.status === "active").length;

  function formatElapsed(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  }

  // Not authenticated
  if (isAuthenticated === false) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center space-y-6">
          <div className="w-16 h-16 mx-auto rounded-full bg-nuffle-bronze/20 flex items-center justify-center">
            <svg className="w-8 h-8 text-nuffle-bronze" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h1 className="text-2xl font-heading font-bold text-nuffle-anthracite">
            {t.play?.loginRequired || "Connexion requise"}
          </h1>
          <p className="text-nuffle-anthracite/70 font-body">
            {t.play?.loginRequiredDesc || "Vous devez etre connecte pour creer ou rejoindre une partie en ligne."}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <a
              href="/login"
              className="px-6 py-3 rounded-lg bg-nuffle-gold hover:bg-nuffle-gold/90 text-nuffle-anthracite font-subtitle font-semibold shadow-lg hover:shadow-xl transition-all transform hover:scale-105 text-center"
            >
              {t.auth.login}
            </a>
          </div>
        </div>
      </div>
    );
  }

  // Loading
  if (isAuthenticated === null) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="text-nuffle-anthracite/60 font-body">{t.common.loading}</div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header */}
      <div className="text-center space-y-2">
        <h1 className="text-3xl sm:text-4xl font-heading font-bold text-nuffle-anthracite">
          {lang === "en" ? "Play" : "Jouer"}
        </h1>
        <div className="mx-auto grid max-w-3xl grid-cols-2 gap-3 pt-3">
          {[false, true].map(ai => {
            if (ai && !aiTrainingEnabled) return null;
            return <button key={String(ai)} type="button" aria-pressed={training === ai}
              data-testid={ai ? "play-training" : "play-versus"}
              onClick={() => { setSolo(ai); setError(null); }}
              className={`rounded-xl border-2 p-4 text-left shadow-sm ${training === ai ? "border-nuffle-gold bg-nuffle-anthracite text-white" : "border-nuffle-bronze/20 bg-white text-nuffle-anthracite"} ${!aiTrainingEnabled ? "col-span-2" : ""}`}>
              <span className="block font-heading text-sm sm:text-lg font-bold">{ai ? (lang === "en" ? "Training" : "Entraînement") : "Versus"}</span>
              <span className="text-sm">{ai ? (lang === "en" ? "Play against AI" : "Jouer contre l’IA") : (lang === "en" ? "Play a friend" : "Jouer à deux")}</span>
            </button>;
          })}
        </div>
      </div>

      {/* Error */}
      {error && (
        <div
          data-testid="play-error"
          className="max-w-2xl mx-auto rounded-lg border-2 border-red-300 bg-red-50 p-4 flex items-start gap-3"
        >
          <svg className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
            <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
          </svg>
          <p className="text-sm text-red-700 font-body">{error}</p>
        </div>
      )}

      {((matchmaking && !training) || searching) && (
      <div data-testid="matchmaking-card" className="max-w-3xl mx-auto">
        <div className="rounded-xl bg-white shadow-lg border-2 border-nuffle-gold/40 overflow-hidden">
          <div className="h-3 bg-gradient-to-r from-green-500 via-nuffle-gold to-green-500" />
          <div className="p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-green-500/20 flex items-center justify-center">
                <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
              </div>
              <div>
                <h2 className="text-xl font-heading font-bold text-nuffle-anthracite">
                  {lang === "en" ? "Find a Match" : "Chercher un match"}
                </h2>
                <p className="text-sm text-nuffle-anthracite/70 font-body">
                  {lang === "en"
                    ? "Select your team and find an opponent automatically (TV +/- 150k)"
                    : "Selectionnez votre equipe et trouvez un adversaire automatiquement (VE +/- 150k)"}
                </p>
              </div>
            </div>

            {searching ? (
              /* Queue active — show search status */
              <div className="bg-green-50 border-2 border-green-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full bg-green-500 animate-pulse" />
                    <span className="font-subtitle font-semibold text-green-700">
                      {lang === "en" ? "Searching for opponent..." : "Recherche d'un adversaire..."}
                    </span>
                  </div>
                  <span className="text-sm font-mono text-green-600">
                    {formatElapsed(searchElapsed)}
                  </span>
                </div>
                {queueStatus.teamValue && (
                  <p className="text-xs text-green-600/80 font-body">
                    {lang === "en"
                      ? `Team Value: ${formatTV(queueStatus.teamValue)} (matching ${formatTV(queueStatus.teamValue - 150000)} - ${formatTV(queueStatus.teamValue + 150000)})`
                      : `Valeur d'equipe: ${formatTV(queueStatus.teamValue)} (matching ${formatTV(queueStatus.teamValue - 150000)} - ${formatTV(queueStatus.teamValue + 150000)})`}
                  </p>
                )}
                <button
                  data-testid="matchmaking-cancel"
                  onClick={cancelMatchmaking}
                  className="w-full px-4 py-2 rounded-lg border-2 border-red-300 text-red-600 hover:bg-red-50 font-subtitle font-semibold text-sm transition-all"
                >
                  {lang === "en" ? "Cancel search" : "Annuler la recherche"}
                </button>
              </div>
            ) : (
              /* Team selection + search button */
              <div className="space-y-3">
                {teams.length === 0 ? (
                  <div className="text-center py-4">
                    <p className="text-sm text-nuffle-anthracite/60 font-body">
                      {lang === "en"
                        ? "You need a team to play. Create one first!"
                        : "Vous avez besoin d'une equipe pour jouer. Creez-en une d'abord !"}
                    </p>
                    <a
                      href="/team"
                      className="inline-block mt-2 text-sm text-nuffle-bronze hover:text-nuffle-gold font-subtitle font-semibold hover:underline"
                    >
                      {lang === "en" ? "Create a team" : "Creer une equipe"} &rarr;
                    </a>
                  </div>
                ) : (
                  <>
                    <select
                      data-testid="team-select"
                      value={selectedTeamId}
                      onChange={(e) => setSelectedTeamId(e.target.value)}
                      className="w-full px-4 py-3 rounded-lg border-2 border-nuffle-bronze/30 focus:border-nuffle-gold focus:outline-none font-body text-sm bg-white"
                    >
                      <option value="">
                        {lang === "en" ? "-- Select a team --" : "-- Selectionnez une equipe --"}
                      </option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name} ({team.roster}) — {formatTV(team.currentValue)} TV
                        </option>
                      ))}
                    </select>
                    <button
                      data-testid="matchmaking-start"
                      onClick={startMatchmaking}
                      disabled={!selectedTeamId}
                      className="w-full px-6 py-3 rounded-lg bg-green-600 hover:bg-green-700 text-white font-subtitle font-semibold shadow-lg hover:shadow-xl transition-all transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                    >
                      {lang === "en" ? "Find a match" : "Chercher un match"}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      )}
      {/* Practice vs AI Card (N.4) — gated behind the `ai_training` feature flag */}
      {training && (
      <div className="max-w-3xl mx-auto">
        <div
          data-testid="practice-ai-card"
          className="rounded-xl bg-white shadow-lg border-2 border-purple-300/60 overflow-hidden"
        >
          <div className="h-3 bg-gradient-to-r from-purple-500 via-nuffle-gold to-purple-500" />
          <div className="p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-purple-500/20 flex items-center justify-center">
                <svg className="w-6 h-6 text-purple-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </div>
              <div>
                <h2 className="text-xl font-heading font-bold text-nuffle-anthracite">
                  {lang === "en" ? "Practice vs AI" : "Entrainement contre l'IA"}
                </h2>
                <p className="text-sm text-nuffle-anthracite/70 font-body">
                  {lang === "en"
                    ? "Play an online match against a bot. Pick your team and a difficulty level."
                    : "Jouez un match en ligne contre un bot. Choisissez votre equipe et un niveau de difficulte."}
                </p>
              </div>
            </div>

            {teams.length === 0 ? (
              <div className="text-center py-4">
                <p className="text-sm text-nuffle-anthracite/60 font-body">
                  {lang === "en"
                    ? "You need a team to play. Create one first!"
                    : "Vous avez besoin d'une equipe pour jouer. Creez-en une d'abord !"}
                </p>
                <a
                  href="/team"
                  className="inline-block mt-2 text-sm text-nuffle-bronze hover:text-nuffle-gold font-subtitle font-semibold hover:underline"
                >
                  {lang === "en" ? "Create a team" : "Creer une equipe"} &rarr;
                </a>
              </div>
            ) : (
              <div className="space-y-3">
                <TerrainChoice value={selectedTerrain} change={setSelectedTerrain} />
                <div>
                  <label className="text-xs font-subtitle font-semibold text-nuffle-anthracite/60 block mb-1">
                    {lang === "en" ? "Your team" : "Votre equipe"}
                  </label>
                  <select
                    data-testid="practice-team-select"
                    value={practiceTeamId}
                    onChange={(e) => setPracticeTeamId(e.target.value)}
                    className="w-full px-4 py-3 rounded-lg border-2 border-nuffle-bronze/30 focus:border-nuffle-gold focus:outline-none font-body text-sm bg-white"
                  >
                    <option value="">
                      {lang === "en" ? "-- Select a team --" : "-- Selectionnez une equipe --"}
                    </option>
                    {teams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name} ({team.roster}) &mdash; {formatTV(team.currentValue)} TV
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-subtitle font-semibold text-nuffle-anthracite/60 block mb-1">
                    {lang === "en" ? "Difficulty" : "Difficulte"}
                  </label>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup">
                    {(["easy", "medium", "hard"] as const).map((level) => (
                      <button
                        key={level}
                        type="button"
                        role="radio"
                        aria-checked={practiceDifficulty === level}
                        data-testid={`practice-difficulty-${level}`}
                        onClick={() => setPracticeDifficulty(level)}
                        className={`px-3 py-2 rounded-lg border-2 text-sm font-subtitle font-semibold transition-all ${
                          practiceDifficulty === level
                            ? "border-purple-500 bg-purple-50 text-purple-700"
                            : "border-nuffle-bronze/20 text-nuffle-anthracite/70 hover:border-purple-300"
                        }`}
                      >
                        {level === "easy" && (lang === "en" ? "Easy" : "Facile")}
                        {level === "medium" && (lang === "en" ? "Medium" : "Moyen")}
                        {level === "hard" && (lang === "en" ? "Hard" : "Difficile")}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  data-testid="practice-start-button"
                  onClick={startPracticeMatch}
                  disabled={!practiceTeamId || startingPractice}
                  className="w-full px-6 py-3 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-subtitle font-semibold shadow-lg hover:shadow-xl transition-all transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
                >
                  {startingPractice
                    ? (lang === "en" ? "Starting..." : "Demarrage...")
                    : (lang === "en" ? "Play vs AI" : "Jouer contre l'IA")}
                </button>
                <p className="text-xs text-nuffle-anthracite/70">
                  {lang === "en" ? "Story mode is not available yet." : "Le mode Histoire n’est pas encore disponible."}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {!training && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-3xl mx-auto">
        {/* Create */}
        <div className="rounded-xl bg-white shadow-lg border-2 border-nuffle-bronze/30 overflow-hidden hover:border-nuffle-gold/50 transition-all">
          <div className="h-3 bg-gradient-to-r from-nuffle-gold via-nuffle-bronze to-nuffle-gold" />
          <div className="p-6 space-y-4">
            <div className="w-12 h-12 rounded-full bg-nuffle-gold/20 flex items-center justify-center">
              <svg className="w-6 h-6 text-nuffle-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
            </div>
            <h2 className="text-xl font-heading font-bold text-nuffle-anthracite">
              {t.play?.createTitle || "Creer une partie"}
            </h2>
            <p className="text-sm text-nuffle-anthracite/70 font-body">
              {t.play?.createDesc || "Lancez un nouveau match et partagez l'identifiant avec votre adversaire pour qu'il vous rejoigne."}
            </p>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">{lang === "en" ? "Match mode" : "Mode de jeu"}</legend>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-nuffle-bronze/10 p-1">
                {[false, true].map(asyncChoice => (
                  <button type="button" key={String(asyncChoice)} aria-pressed={asyncMode === asyncChoice}
                    onClick={() => setAsyncMode(asyncChoice)}
                    className={`rounded-lg py-3 text-sm font-semibold ${asyncMode === asyncChoice ? "bg-nuffle-gold text-nuffle-anthracite shadow-sm" : "text-nuffle-anthracite/70"}`}>
                    {asyncChoice ? (lang === "en" ? "Async" : "Asynchrone") : (lang === "en" ? "Real time" : "Temps réel")}
                  </button>
                ))}
              </div>
            </fieldset>
            {asyncMode && <div className="space-y-2 text-sm">
              <label htmlFor="turn-hours" className="font-semibold">{lang === "en" ? "Time per turn" : "Délai par tour"}</label>
              <select id="turn-hours" className="block w-full rounded-lg border border-nuffle-bronze/30 bg-white p-3"
                value={deadlineHours} onChange={e => setDeadlineHours(Number(e.target.value))}>
                {[24,48,72].map(hours => <option key={hours} value={hours}>{hours} h</option>)}
              </select>
              <p>{lang === "en" ? "Leave and resume without forfeiting. At the deadline your turn ends automatically." : "Quittez et reprenez sans forfait. À l’échéance, votre tour se termine automatiquement."}</p>
            </div>}
            <a className="block text-sm font-semibold underline" href="/me/matches/async">{lang === "en" ? "My async matches" : "Mes parties asynchrones"}</a>
            {/* Options de match */}
            <div className="space-y-3 pt-2 border-t border-nuffle-bronze/20">
              <TerrainChoice value={selectedTerrain} change={setSelectedTerrain} />
              {!asyncMode && <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="turnTimer"
                  checked={turnTimerEnabled}
                  onChange={(e) => setTurnTimerEnabled(e.target.checked)}
                  className="rounded border-nuffle-bronze/30 text-nuffle-gold focus:ring-nuffle-gold"
                />
                <label htmlFor="turnTimer" className="text-xs font-subtitle text-nuffle-anthracite/70">
                  Timer de tour (quitter = forfait si active)
                </label>
              </div>}
              {advanced && <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="simplifiedMode"
                  data-testid="simplified-mode-toggle"
                  checked={simplifiedMode}
                  onChange={(e) => setSimplifiedMode(e.target.checked)}
                  className="rounded border-nuffle-bronze/30 text-nuffle-gold focus:ring-nuffle-gold"
                />
                <label htmlFor="simplifiedMode" className="text-xs font-subtitle text-nuffle-anthracite/70">
                  Mode simplifié (débutants) — 6 tours/mi-temps, 4 relances, sans compétences
                </label>
              </div>}
            </div>
            <button
              data-testid="create-match-button"
              onClick={createMatch}
              disabled={creating}
              className="w-full px-6 py-3 rounded-lg bg-nuffle-gold hover:bg-nuffle-gold/90 text-nuffle-anthracite font-subtitle font-semibold shadow-lg hover:shadow-xl transition-all transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none"
            >
              {creating
                ? (t.play?.creating || "Creation en cours...")
                : (t.play?.createButton || "Creer une partie")}
            </button>
          </div>
        </div>

        {/* Join */}
        <div className={`${invited ? "order-first" : ""} rounded-xl bg-white shadow-lg border-2 border-nuffle-bronze/30 overflow-hidden hover:border-nuffle-gold/50 transition-all`}>
          <div className="h-3 bg-gradient-to-r from-nuffle-bronze via-nuffle-anthracite to-nuffle-bronze" />
          <div className="p-6 space-y-4">
            <div className="w-12 h-12 rounded-full bg-nuffle-bronze/20 flex items-center justify-center">
              <svg className="w-6 h-6 text-nuffle-bronze" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
            <h2 className="text-xl font-heading font-bold text-nuffle-anthracite">
              {t.play?.joinTitle || "Rejoindre une partie"}
            </h2>
            <p className="text-sm text-nuffle-anthracite/70 font-body">
              {t.play?.joinDesc || "Entrez l'identifiant du match communique par votre adversaire pour le rejoindre."}
            </p>
            <div className="flex gap-2">
              <input
                data-testid="match-id-input"
                type="text"
                className="min-w-0 flex-1 px-4 py-3 rounded-lg border-2 border-nuffle-bronze/30 focus:border-nuffle-gold focus:outline-none font-body text-sm placeholder:text-nuffle-anthracite/40"
                placeholder={t.play?.matchIdPlaceholder || "ID de la partie"}
                value={matchIdInput}
                onChange={(e) => setMatchIdInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && joinMatch()}
              />
              <button
                data-testid="join-match-button"
                onClick={joinMatch}
                disabled={joining || !matchIdInput.trim()}
                className="px-5 py-3 rounded-lg bg-nuffle-anthracite hover:bg-nuffle-anthracite/90 text-nuffle-ivory font-subtitle font-semibold shadow-lg hover:shadow-xl transition-all transform hover:scale-[1.02] disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none whitespace-nowrap"
              >
                {joining
                  ? (t.play?.joiningButton || "...")
                  : (t.play?.joinButton || "Rejoindre")}
              </button>
            </div>
          </div>
        </div>
      </div>

      )}
      {/* My active matches */}
      {activeMatches.length > 0 && (
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-heading font-bold text-nuffle-anthracite">
              {t.play?.myMatches || "Mes matchs en cours"}
            </h2>
            {myTurnCount > 0 && (
              <span className="bg-green-500 text-white px-3 py-1 rounded-full text-xs font-semibold animate-pulse">
                {myTurnCount} {t.play?.yourTurn || "a votre tour"}
              </span>
            )}
          </div>
          <div className="space-y-3">
            {activeMatches.map((m) => (
              <div
                key={m.id}
                className={`rounded-xl border-2 bg-white shadow-sm transition-all hover:shadow-md ${
                  m.isMyTurn && m.status === "active"
                    ? "border-green-400"
                    : "border-nuffle-bronze/20"
                }`}
              >
                <div className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`inline-block w-2.5 h-2.5 rounded-full ${getStatusColor(m.status)}`} />
                      <span className="text-xs font-medium text-nuffle-anthracite/60 font-body">
                        {getStatusLabel(m.status, lang)}
                      </span>
                      {m.isMyTurn && m.status === "active" && (
                        <span className="text-xs bg-green-500 text-white px-2 py-0.5 rounded-full font-semibold">
                          {t.play?.yourTurnBadge || "Votre tour"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-nuffle-anthracite font-subtitle font-semibold">
                      <span className="truncate">{m.myTeam?.teamName || (t.play?.myTeam || "Mon equipe")}</span>
                      {m.status !== "pending" && (
                        <span className="text-nuffle-gold font-bold">{m.score.teamA} - {m.score.teamB}</span>
                      )}
                      <span className="text-nuffle-anthracite/50">vs</span>
                      <span className="truncate">{m.opponent?.teamName || (t.play?.waitingOpponent || "En attente...")}</span>
                      {m.opponent?.eloRating != null && (
                        <span className="text-xs text-nuffle-bronze/70 font-normal">{m.opponent.eloRating}</span>
                      )}
                    </div>
                    <div className="text-xs text-nuffle-anthracite/50 mt-1 font-body flex items-center gap-2">
                      <span>{formatDate(m.createdAt)}</span>
                      {m.status === "pending" && (
                        <button
                          onClick={(e) => { e.preventDefault(); copyMatchId(m.id); }}
                          className="inline-flex items-center gap-1 text-nuffle-bronze hover:text-nuffle-gold transition-colors"
                          title={t.play?.copyId || "Copier l'ID"}
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                          </svg>
                          {copied === m.id ? (t.play?.copied || "Copie !") : (t.play?.copyIdLabel || "Copier ID")}
                        </button>
                      )}
                    </div>
                  </div>
                  <a
                    href={
                      m.status === "active" || m.status === "prematch" || m.status === "prematch-setup"
                        ? `/play/${m.id}`
                        : m.status === "pending"
                          ? `/waiting/${m.id}`
                          : "#"
                    }
                    className="px-4 py-2 rounded-lg bg-nuffle-gold hover:bg-nuffle-gold/90 text-nuffle-anthracite font-subtitle font-semibold text-sm shadow hover:shadow-md transition-all whitespace-nowrap"
                  >
                    {m.status === "pending"
                      ? (t.play?.seeWaiting || "Salle d'attente")
                      : (t.play?.continueMatch || "Continuer")}
                  </a>
                </div>
              </div>
            ))}
          </div>
          <div className="text-center">
            <a
              href="/me/matches"
              className="text-sm text-nuffle-bronze hover:text-nuffle-gold font-subtitle font-semibold hover:underline transition-colors"
            >
              {t.play?.seeAllMatches || "Voir tous mes matchs"} &rarr;
            </a>
          </div>
        </div>
      )}

      {/* Empty state */}
      {!training && !loadingMatches && activeMatches.length === 0 && (
        <div className="max-w-md mx-auto text-center py-6">
          <p className="text-sm text-nuffle-anthracite/50 font-body">
            {t.play?.noActiveMatches || "Aucun match en cours. Creez ou rejoignez une partie pour commencer !"}
          </p>
          <a
            href="/me/matches"
            className="inline-block mt-3 text-sm text-nuffle-bronze hover:text-nuffle-gold font-subtitle font-semibold hover:underline transition-colors"
          >
            {t.play?.seeMatchHistory || "Voir l'historique des matchs"} &rarr;
          </a>
        </div>
      )}
    </div>
  );
}

function TerrainChoice({value, change}: {value:string; change:(v:string)=>void}) {
  return <label className="block text-sm font-semibold">Terrain du match
    <select value={value} onChange={e=>change(e.target.value)} className="mt-1 w-full rounded-lg border bg-white p-3">
      <option value="grass">Herbe classique</option>
      <option value="ruins">Ruines antiques</option>
      <option value="snow">Toundra enneigée</option>
      <option value="goat">Nouvel An chinois · Chèvre de feu</option>
    </select>
    <small className="font-normal">Ce terrain sera commun aux deux coachs pour toute la partie.</small>
  </label>;
}
