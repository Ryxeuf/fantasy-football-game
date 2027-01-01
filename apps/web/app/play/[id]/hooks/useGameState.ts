"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import type { ExtendedGameState, Move } from "@bb/game-engine";
import { API_BASE } from "../../../auth-client";
import { apiRequest, ApiClientError } from "../../../lib/api-client";
import { submitMoveHttp } from "./submitMoveHttp";
import { useGameSocket } from "./useGameSocket";
import { deriveIsMyTurn } from "./deriveSetupTurn";
import { computePollDelay } from "./pollDelay";
import type { StateUpdatedPayload, MatchEndedPayload, PlayerConnectionPayload, MatchForfeitedPayload, TurnTimerStartedPayload } from "./useGameSocket";

function revisionOf(state: unknown) {
  return (state as {commandRevision?: number} | null)?.commandRevision ?? 0;
}

import { normalizeState } from "../utils/normalize-state";

export interface GameStateInfo {
  state: ExtendedGameState | null;
  stateSource: "server" | "fallback" | null;
  matchStatus: string | null;
  matchMode: string | null;
  aiTeamSide: "A" | "B" | null;
  myTeamSide: "A" | "B" | null;
  isMyTurn: boolean;
  teamNameA: string | undefined;
  teamNameB: string | undefined;
  userName: string | undefined;
  /** True when the opponent has disconnected from the match. */
  opponentDisconnected: boolean;
  /** Timestamp (ms) when the opponent disconnected, or null. */
  opponentDisconnectedAt: number | null;
  /** Turn timer deadline (ms epoch) from server, or null if no timer active. */
  turnTimerDeadline: number | null;
  /** Turn timer total duration in seconds (from server). */
  turnTimerSeconds: number;
  /** WebSocket connection status */
  wsConnected: boolean;
  wsReconnecting: boolean;
  wsReconnectAttempt: number;
  /** WebSocket submitMove function */
  recover: () => void;
  wsSubmitMove: ReturnType<typeof useGameSocket>["submitMove"];
  /** Raw socket reference for chat */
  gameSocket: ReturnType<typeof useGameSocket>["socket"];
  setState: (s: ExtendedGameState | ((prev: ExtendedGameState | null) => ExtendedGameState | null)) => void;
  setMatchStatus: (s: string | null) => void;
  setMyTeamSide: (s: "A" | "B" | null) => void;
  setIsMyTurn: (s: boolean) => void;
}

/**
 * Hook pour gérer l'état du jeu : chargement initial, polling, normalisation
 */
export function useGameState(matchId: string): GameStateInfo {
  const [state, replaceState] = useState<ExtendedGameState | null>(null);
  const setState = useCallback<typeof replaceState>((update) => {
    replaceState(previous => {
      let next = typeof update === "function" ? update(previous) : update;
      // Socket snapshots can lag a change made from the administration page.
      if (next && previous?.ambianceVersion && previous.ambianceVersion > (next.ambianceVersion ?? "")) {
        const {terrainSkin, soundPack, musicEnabled, ambianceVersion} = previous;
        next = {...next, terrainSkin, soundPack, musicEnabled, ambianceVersion};
      }
      if (typeof update !== "function" && previous?.selectedPlayerId && next &&
          revisionOf(next) === revisionOf(previous) && next.currentPlayer === previous.currentPlayer &&
          next.turn === previous.turn && next.half === previous.half && next.gamePhase === previous.gamePhase &&
          next.preMatch?.phase === previous.preMatch?.phase && !next.isTurnover &&
          next.players.some(p => p.id === previous.selectedPlayerId && p.pos.x >= 0)) {
        return { ...next, selectedPlayerId: previous.selectedPlayerId };
      }
      return next && revisionOf(next) < revisionOf(previous) ? previous : next;
    });
  }, []);
  const [stateSource, setStateSource] = useState<"server" | "fallback" | null>(null);
  const [matchStatus, setMatchStatus] = useState<string | null>(null);
  const [matchMode, setMatchMode] = useState<string | null>(null);
  const [aiTeamSide, setAiTeamSide] = useState<"A" | "B" | null>(null);
  const [myTeamSide, setMyTeamSide] = useState<"A" | "B" | null>(null);
  const [isMyTurn, setIsMyTurn] = useState(false);
  const [teamNameA, setTeamNameA] = useState<string | undefined>(undefined);
  const [teamNameB, setTeamNameB] = useState<string | undefined>(undefined);
  const [userName, setUserName] = useState<string | undefined>(undefined);
  const [opponentDisconnected, setOpponentDisconnected] = useState(false);
  const [opponentDisconnectedAt, setOpponentDisconnectedAt] = useState<number | null>(null);
  const [turnTimerDeadline, setTurnTimerDeadline] = useState<number | null>(null);
  const [turnTimerSeconds, setTurnTimerSeconds] = useState(0);

  const [refresh, setRefresh] = useState(0);
  const recover = useCallback(() => setRefresh(n => n + 1), []);
  const latest = useRef(0);
  latest.current = Math.max(latest.current, revisionOf(state));
  const acceptSnapshot = useCallback((snapshot: ExtendedGameState) => {
    const revision = revisionOf(snapshot);
    if (revision < latest.current) return false;
    latest.current = revision;
    setState(snapshot);
    setStateSource("server");
    return true;
  }, [setState]);

  // A dropped request or a restarting server says nothing about membership.
  useEffect(() => {
    let cancelled = false;
    const token = localStorage.getItem("auth_token");
    if (!token) { window.location.href = "/lobby"; return; }
    if (!localStorage.getItem("match_token")) {
      void apiRequest<{matchToken:string}>("/match/join", {
        method:"POST", body:JSON.stringify({matchId})
      }).then(data=>{
        if (!cancelled && data.matchToken) localStorage.setItem("match_token",data.matchToken);
      }).catch(()=>{ /* The authenticated summary decides whether to leave. */ });
    }
    void apiRequest<{status?:string}>(`/match/${matchId}/summary`).then(({status})=>{
      if(cancelled || !status || latest.current > 0) return;
      setMatchStatus(previous=>previous ?? status);
      if(!["active","prematch","prematch-setup","ended"].includes(status))
        window.location.href = `/waiting/${matchId}`;
    }).catch(error=>{
      if(cancelled || !(error instanceof ApiClientError) || error.status !== 404) return;
      localStorage.removeItem("match_token");
      window.location.href="/play";
    });
    return ()=>{cancelled=true};
  }, [matchId]);

  // Load team names
  useEffect(() => {
    (async () => {
      try {
        const token = localStorage.getItem("auth_token");
        if (!token) return;
        const matchToken = localStorage.getItem("match_token");
        if (matchToken) {
          try {
            const data = await apiRequest<{
              local: { teamName?: string };
              visitor: { teamName?: string };
            }>("/match/details", {
              headers: { "X-Match-Token": matchToken },
            });
            setTeamNameA(data?.local?.teamName || undefined);
            setTeamNameB(data?.visitor?.teamName || undefined);
            return;
          } catch {
            // fallthrough vers /match/:id/details
          }
        }
        const data = await apiRequest<{
          local: { teamName?: string };
          visitor: { teamName?: string };
        }>(`/match/${matchId}/details`);
        setTeamNameA(data?.local?.teamName || undefined);
        setTeamNameB(data?.visitor?.teamName || undefined);
      } catch {
        setTeamNameA("Équipe Locale");
        setTeamNameB("Équipe Visiteuse");
      }
    })();
  }, [matchId]);

  // WebSocket — single connection for real-time game state updates + move submission + chat
  const {
    connected: wsConnected,
    reconnecting: wsReconnecting,
    reconnectAttempt: wsReconnectAttempt,
    submitMove: sendMove,
    socket: gameSocket,
  } = useGameSocket(matchId, {
    onStateUpdate: (data: StateUpdatedPayload) => {
      if (!data.gameState) return;
      const gs = normalizeState(data.gameState);
      if (data.matchId !== matchId || !acceptSnapshot(gs)) return;
      if (gs.preMatch) setIsMyTurn(deriveIsMyTurn(gs, myTeamSide));
      if (gs.gamePhase === "playing" && gs.half >= 1)
        setMatchStatus(previous => previous === "ended" ? previous : "active");
    },
    onResyncState: data => {
      if (data.success && data.gameState && (!data.matchId || data.matchId === matchId))
        acceptSnapshot(normalizeState(data.gameState));
      recover();
    },
    onMatchEnded: useCallback((data: MatchEndedPayload) => {
      if (data.gameState) {
        setState(normalizeState(data.gameState));
        setStateSource("server");
        setMatchStatus("ended");
      }
    }, []),
    onMatchForfeited: useCallback((data: MatchForfeitedPayload) => {
      if (data.gameState) {
        setState(normalizeState(data.gameState));
        setStateSource("server");
      }
      setMatchStatus("ended");
      setOpponentDisconnected(false);
      setOpponentDisconnectedAt(null);
    }, []),
    onPlayerDisconnected: useCallback((_data: PlayerConnectionPayload) => {
      setOpponentDisconnected(true);
      setOpponentDisconnectedAt(Date.now());
    }, []),
    onPlayerConnected: useCallback((_data: PlayerConnectionPayload) => {
      setOpponentDisconnected(false);
      setOpponentDisconnectedAt(null);
    }, []),
    onTurnTimerStarted: useCallback((data: TurnTimerStartedPayload) => {
      setTurnTimerDeadline(data.deadline);
      setTurnTimerSeconds(data.turnTimerSeconds);
    }, []),
  });

  // Fallback polling (S24.5):
  //   - 30 s heartbeat when WebSocket is healthy.
  //   - 10 s base when WS is degraded, with exponential backoff up to 60 s
  //     on consecutive failures to avoid stampeding the API at scale.
  //   - During setup only explicit recovery may replace local placement.
  const isMySetupTurn = state?.preMatch?.phase === "setup" && state?.preMatch?.currentCoach === myTeamSide;
  const handledRefresh = useRef(0);
  useEffect(() => {
    if (isMySetupTurn && handledRefresh.current === refresh) return;
    handledRefresh.current = refresh;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failureCount = 0;
    let active: AbortController | undefined;

    const tick = async () => {
      const controller = new AbortController();
      active = controller;
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const token = localStorage.getItem("auth_token");
        if (!token) {
          // No-op: keep polling cadence; treat as transient failure.
          failureCount = Math.min(failureCount + 1, 30);
          return;
        }
        const data = await apiRequest<{
          gameState?: unknown;
          matchStatus?: string;
          matchMode?: string;
          aiTeamSide?: "A" | "B" | null;
          myTeamSide?: "A" | "B";
          isMyTurn?: boolean;
        }>(`/match/${matchId}/state`, {signal: controller.signal});
        if (!cancelled && data?.gameState) {
          const accepted = acceptSnapshot(normalizeState(data.gameState));
          if (accepted && data.matchStatus) setMatchStatus(previous => previous === "ended" ? previous : data.matchStatus!);
          if (data.matchMode) setMatchMode(data.matchMode);
          if (data.aiTeamSide !== undefined) setAiTeamSide(data.aiTeamSide);
          if (data.myTeamSide) setMyTeamSide(data.myTeamSide);
          if (accepted && typeof data.isMyTurn === "boolean") setIsMyTurn(data.isMyTurn);
        }
        failureCount = 0;
      } catch {
        failureCount = Math.min(failureCount + 1, 30);
      } finally {
        clearTimeout(timeout);
      }
    };

    const schedule = () => {
      if (cancelled) return;
      const delay = computePollDelay({ wsConnected, failureCount });
      timer = setTimeout(async () => {
        await tick();
        schedule();
      }, delay);
    };

    void tick().then(() => { if (!isMySetupTurn) schedule(); });
    return () => {
      cancelled = true;
      active?.abort();
      if (timer) clearTimeout(timer);
    };
  }, [matchId, isMySetupTurn, wsConnected, refresh, acceptSnapshot]);

  useEffect(() => {
    const wake = () => { if (!document.hidden) recover(); };
    window.addEventListener("online", recover);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.removeEventListener("online", recover);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [recover]);

  // The versioned snapshot already contains score, half and turn. A late
  // unversioned summary must never overwrite a resumed decision.
  // Load user name
  useEffect(() => {
    (async () => {
      try {
        const token = localStorage.getItem("auth_token");
        if (!token) return;
        const res = await fetch(`${API_BASE}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => ({}) as any);
        if (res.ok && data?.user?.name) setUserName(data.user.name);
        else if (res.ok && data?.user?.email) setUserName(data.user.email);
      } catch {}
    })();
  }, []);

  const revision = revisionOf(state);
  const wsSubmitMove = useCallback(async (move: Move) => {
    try {
      const command = {requestId: crypto.randomUUID(), expectedRevision: revision};
      // A returning async coach can act before the socket has rejoined.
      const result = matchMode === "async"
        ? await submitMoveHttp(API_BASE,matchId,move,command)
        : await sendMove(move, command);
      if (!result || (!result.success && ["NETWORK_ERROR","SERVER_ERROR","STALE_REVISION","REQUEST_CONFLICT"].includes(result.code ?? ""))) recover();
      return result;
    } catch {
      recover();
      // Both transports failed. Never retry as an unversioned legacy move.
      return { success: false, error: "Envoi incertain. Actualisez le plateau." };
    }
  }, [sendMove, revision, matchMode, matchId, recover]);

  // A stale summary or socket update must not give control to the wrong side.
  const decisionCoach = (state as (ExtendedGameState & {asyncDecision?:{coach:string}}) | null)?.asyncDecision?.coach;
  const snapshotTurn = state && myTeamSide && (matchMode === "async" || (state.gamePhase === "playing" && !state.preMatch))
    ? matchStatus !== "ended" && state.gamePhase !== "ended" && (decisionCoach ? decisionCoach === myTeamSide : deriveIsMyTurn(state,myTeamSide))
    : isMyTurn;

  return {
    state, stateSource, matchStatus, matchMode, aiTeamSide, myTeamSide, isMyTurn: snapshotTurn,
    teamNameA, teamNameB, userName,
    opponentDisconnected, opponentDisconnectedAt,
    turnTimerDeadline, turnTimerSeconds,
    wsConnected, wsReconnecting, wsReconnectAttempt,
    recover, wsSubmitMove, gameSocket,
    setState, setMatchStatus, setMyTeamSide, setIsMyTurn,
  };
}
