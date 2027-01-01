"use client";
import { PushInset } from "./components/PushMarks";
import { FoulPreview } from "./components/FoulPreview";
import { PassPreview } from "./components/PassPreview";
import { ThrowPreview } from "./components/ThrowPreview";
import { foulPreview, passPreview, throwPreview } from "@bb/game-engine";
import { projectPush } from "./utils/push-preview";
import { blockForecast } from "./utils/block-preview";
import { blockConsequence } from "./utils/block-consequence";
import { BlockDialog } from "./components/BlockForecast";
import { useMemo, useState, useRef, useCallback, useEffect } from "react";
import {
  BlockDiceIcon,
  GameScoreboard,
  ToastProvider,
} from "@bb/ui";
import {
  BLOCK_DIE_FACES,
  canPlayerContinueMoving,
  canSecureBall,
  getLegalMoves,
  applyMove,
  makeRNG,
  type Position,
  type Move,
  type ExtendedGameState,
  type Player,
  type TeamId,
} from "@bb/game-engine";
import { API_BASE } from "../../auth-client";
import { webLog } from "../../lib/log";
import { useGameMoves } from "./hooks/useGameMoves";
// useGameSocket is now called only inside useGameState to avoid duplicate connections
import { useGameState } from "./hooks/useGameState";
import {
  computeBlockTargets,
} from "./hooks/useBlockPopups";
import { FormationGrid } from "./components/FormationGrid";
import { replaceStarter } from "./utils/replace-starter";
import { ReserveStrip } from "./components/ReserveStrip";
import { RollTheatre, type Step } from "./components/RollTheatre";
import PreMatchSummary from "../../components/PreMatchSummary";
import { BlockingOverlays } from "./components/BlockingOverlays";
import { InducementsPhaseUI } from "./components/InducementsPhaseUI";
import { KickoffSequencePanel } from "./components/KickoffSequencePanel";
import { PreMatchPanel } from "./components/PreMatchPanel";
import { RouteControls } from "./components/RouteControls";
import { useRouteMotion } from "./hooks/useRouteMotion";
import { revision } from "./utils/run-route";
import { useMovementPlanner, type RestoredRoute } from "./hooks/useMovementPlanner";
import { BoardSection } from "./components/BoardSection";
import { MatchLogAndSpp } from "./components/MatchLogAndSpp";
import { MatchOverlays } from "./components/MatchOverlays";
import {
  TurnStatusBanner,
  PreMatchSetupBanner,
} from "./components/TopStatusBanners";
import { decisionLabel } from "./utils/decision-label";
import { normalizeState } from "./utils/normalize-state";
import { CoachControls, formation } from "./components/CoachControls";
import * as kickoffActions from "./utils/kickoff-actions";
import { buildBlockChooseMove, buildPushChooseMove } from "./hooks/useBlockPopups";
import { applyOrSubmitMove } from "./utils/apply-or-submit-move";
import { handlePlayerClick } from "./utils/handle-player-click";
import { handleSetupDragStart } from "./utils/handle-drag-start";
import { handleSetupDrop } from "./utils/handle-drop";
import { handleSetupCellClick } from "./utils/handle-setup-cell-click";
import { handleThrowTeamMateClick } from "./utils/handle-throw-team-mate-click";
import { handleBlockClick } from "./utils/handle-block-click";
import { handleMoveClick } from "./utils/handle-move-click";
import { validateSetupPlacement } from "./utils/validate-setup";
import { getMySide, validatePlacement } from "./utils/setup-validation";
import { type LegalAction } from "./utils/legal-action";
import { ForfeitWarning } from "../../components/ForfeitWarning";
import {
  TurnNotificationListener,
  SoundEffectsListener,
  SoundToggleButton,
} from "./components/InGameListeners";
import GameChat from "../../components/GameChat";
import { useGameChat } from "./hooks/useGameChat";

/** Renders nothing — just fires turn notification side-effects inside ToastProvider. */

// `normalizeState` extracted to ./utils/normalize-state.ts (S26.0a refactor).

export default function PlayByIdPage({ params }: { params: { id: string } }) {
  return <MatchSession key={params.id} params={params} />;
}

function MatchSession({ params }: { params: { id: string } }) {
  const matchId = params.id;

  // État du jeu centralisé via hook
  const {
    state: snapshot, stateSource, matchStatus, matchMode, aiTeamSide, myTeamSide, isMyTurn,
    teamNameA, teamNameB, userName,
    opponentDisconnected, opponentDisconnectedAt,
    turnTimerDeadline, turnTimerSeconds,
    wsConnected, wsReconnecting, wsReconnectAttempt,
    recover, wsSubmitMove, gameSocket,
    setState, setMatchStatus, setMyTeamSide, setIsMyTurn,
  } = useGameState(matchId);

  // The inspected miniature and a socket snapshot's selection cannot replace the mover.
  const state = useMemo(() => {
    if (!snapshot || snapshot.isTurnover || snapshot.gamePhase !== "playing") return snapshot;
    const mover = snapshot.players.find(p => snapshot.playerActions?.[p.id] === "MOVE" &&
      canPlayerContinueMoving(snapshot, p.id));
    return mover && mover.id !== snapshot.selectedPlayerId
      ? { ...snapshot, selectedPlayerId: mover.id } : snapshot;
  }, [snapshot]);

  const [portraits, setPortraits] = useState<Record<string, string>>({});
  const [rolls, setRolls] = useState<Step[]>([]);
  const [logTimes, setLogTimes] = useState<{ id: string; timestamp: number }[]>([]);
  const [showDicePopup, setShowDicePopup] = useState(false);
  const [currentAction, setCurrentAction] = useState<
    | "SECURE_BALL"
    | "MOVE"
    | "BLOCK"
    | "BLITZ"
    | "PASS"
    | "HANDOFF"
    | "FOUL"
    | "THROW_TEAM_MATE"
    | null
  >(null);
  const [throwTeamMateThrownId, setThrowTeamMateThrownId] = useState<string | null>(null);
  const createRNG = () => makeRNG(`ui-seed-${Date.now()}-${Math.random()}`);

  // Move submission uses the single WebSocket from useGameState (no duplicate connection)
  const {motion, start} = useRouteMotion(matchId, snapshot);
  const { submitMove: sendMove, submitting: singleSubmitting, error: moveError } = useGameMoves(matchId, {
    wsSubmitMove,
  });

  const [restored, setRestored] = useState<RestoredRoute>();
  const [seenRevision, setSeenRevision] = useState<number>();
  // Hold outcome messages and sounds until the associated dice have been read.
  const shown = useRef({ matchId, state, rolls });
  const waitForResults = !!motion || !!(state && myTeamSide && revision(state) > 0 &&
    seenRevision !== revision(state) && state.gamePhase === "playing" && !state.preMatch);
  useEffect(() => {
    if (!waitForResults || !shown.current.state || shown.current.matchId !== matchId)
      shown.current = { matchId, state, rolls };
  }, [waitForResults, matchId, state, rolls]);
  const [answerReceipt, setAnswerReceipt] = useState<{ matchId: string; revision: number }>();
  const rerolled = answerReceipt?.matchId === matchId ? answerReceipt.revision : undefined;
  const submitMove = useCallback<typeof sendMove>(async move => {
    if (move.type !== "MOVE" || !snapshot) {
      const result = await sendMove(move);
      const answer = move as unknown as { type: string; optionId?: string };
      if (result?.success && result.isMyTurn && result.gameState &&
          ((move.type === "REROLL_CHOOSE" && move.useReroll) ||
           (answer.type === "ANSWER_DECISION" && answer.optionId === "accept-reroll"))) {
        setAnswerReceipt({ matchId, revision: revision(result.gameState) });
      }
      return result;
    }
    const finish = start(snapshot,move.playerId,[move.to]);
    try {
      const result = await sendMove(move);
      finish?.(result?.success ? result.gameState : undefined);
      return result;
    } catch (error) {
      finish?.();
      throw error;
    }
  },[snapshot,sendMove,start,matchId]);

  // In-game chat
  const { messages: chatMessages, sendMessage: sendChatMessage } = useGameChat({
    socket: gameSocket,
    matchId,
  });

  // Extract current user ID from JWT for chat display
  const currentUserId = useMemo(() => {
    try {
      const token = localStorage.getItem("auth_token");
      if (!token) return undefined;
      const payload = JSON.parse(atob(token.split(".")[1]));
      return payload.sub as string | undefined;
    } catch {
      return undefined;
    }
  }, []);

  // Helper : est-ce que le match est en phase active (coups envoyés au serveur) ?
  const isActiveMatch = matchStatus === "active" || (stateSource === "server" && state?.gamePhase === "playing" && state.half > 0 && !state.preMatch);

  // B1.7 — suivi local de l'acknowledgement de la mi-temps. Le composant
  // HalftimeTransition s'affiche tant que gamePhase === 'halftime' et que le
  // joueur n'a pas cliqué sur le CTA pour la mi-temps courante.
  const [halftimeDismissedHalf, setHalftimeDismissedHalf] = useState<number | null>(null);

  // Ajouter state pour selectedFromReserve (pour setup)
  const [selectedFromReserve, setSelectedFromReserve] = useState<string | null>(
    null,
  );

  // Ajouter state après selectedFromReserve
  const [draggedPlayerId, setDraggedPlayerId] = useState<string | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [currentCellSize, setCurrentCellSize] = useState(28);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupSubmitting, setSetupSubmitting] = useState(false);
  const [kickoffError, setKickoffError] = useState<string | null>(null);
  const [kickoffBusy, setKickoffBusy] = useState(false);
  const kickoffLock = useRef(false);
  const runKickoff = async (action: () => Promise<void>) => {
    if (kickoffLock.current) return;
    kickoffLock.current = true;
    setKickoffBusy(true);
    setKickoffError(null);
    try { await action(); } catch (error) {
      setKickoffError(error instanceof Error ? error.message : "Le coup d’envoi a échoué. Réessayez.");
    } finally { kickoffLock.current = false; setKickoffBusy(false); }
  };

  // `getMySide` and `validatePlacement` extracted to ./utils/setup-validation.ts (S26.0c).
  function showSetupError(msg: string) {
    setSetupError(msg);
    setTimeout(() => setSetupError(null), 2500);
  }

  const answering = useRef(false);
  const legal = useMemo<LegalAction[]>(() => {
    if (!state) return [];
    const extState = state as ExtendedGameState;
    if (extState.preMatch?.phase === "setup") {
      // En setup, legal moves = positions pour placer selectedFromReserve
      if (selectedFromReserve) {
        return extState.preMatch.legalSetupPositions.map<LegalAction>(
          (p) => ({
            type: "PLACE",
            playerId: selectedFromReserve,
            to: p,
          }),
        );
      }
      return []; // Pas de moves sans sélection
    }
    if ("asyncDecision" in state && state.asyncDecision) return [];
    return getLegalMoves(state);
  }, [state, selectedFromReserve]);
  const isMove = (m: LegalAction, pid: string): m is Extract<Move, { type: "MOVE" }> =>
    m.type === "MOVE" && m.playerId === pid;
  const selected = state?.players.find(p => p.id === state.selectedPlayerId);
  const declareMove = selected && !state?.playerActions?.[selected.id] &&
    selected.skills?.includes("bone-head") && legal.some(m => isMove(m, selected.id));
  const started = Boolean(selected && state?.playerActions?.[selected.id]);
  const canStand = legal.some(m => m.type === "STAND_UP" && m.playerId === selected?.id);
  function startMove() {
    if (currentAction === "BLITZ" && selected) {
      const move: Move = { type: canStand ? "STAND_UP" : "DECLARE_MOVE", playerId: selected.id, blitz: true };
      applyOrSubmitMove({ move, isActiveMatch, submitMove, setState, setIsMyTurn, createRNG });
      return;
    }
    const stand = legal.find(m => m.type === "STAND_UP" && m.playerId === selected?.id);
    if (stand?.type === "STAND_UP") {
      applyOrSubmitMove({ move: currentAction === "SECURE_BALL" ? { ...stand, secureBall: true } : stand, isActiveMatch, submitMove, setState, setIsMyTurn, createRNG });
    } else if (declareMove && selected) {
      applyOrSubmitMove({ move: { type: "DECLARE_MOVE", playerId: selected.id },
        isActiveMatch, submitMove, setState, setIsMyTurn, createRNG });
    }
  }
  const movesForSelected = useMemo(() => {
    if (!state || !state.selectedPlayerId) return [];
    if (currentAction === "THROW_TEAM_MATE" && throwTeamMateThrownId) {
      return legal.flatMap(m => m.type === "THROW_TEAM_MATE" && m.playerId === state.selectedPlayerId &&
        m.thrownPlayerId === throwTeamMateThrownId ? [m.targetPos] : []);
    }
    if (!started && currentAction === "SECURE_BALL" && selected) {
      return legal.flatMap(m => m.type === "MOVE" && m.playerId === selected.id &&
        canSecureBall(state, selected, m.to) ? [m.to] : []);
    }
    if (declareMove || (!started && currentAction !== "MOVE" && currentAction !== "SECURE_BALL")) return [];
    return legal
      .filter((m) => isMove(m, state.selectedPlayerId!))
      .map((m) => m.to);
  }, [legal, state, selected, declareMove, currentAction, started, throwTeamMateThrownId]);
  const plan = useMovementPlanner(matchId, state, movesForSelected,
    !!(isActiveMatch && isMyTurn && !singleSubmitting && !motion && selected &&
      (started ? state?.playerActions?.[selected.id] === "MOVE" : currentAction === "MOVE")),
    (next, mine) => {
      setState(normalizeState(next));
      setIsMyTurn(mine);
      if (next.gamePhase === "ended") setMatchStatus("ended");
    }, start, rerolled, seenRevision, restored, recover);
  const moveSubmitting = singleSubmitting || plan.busy || !!motion;


  const blockTargets = useMemo(() => {
    if (!state || !state.selectedPlayerId) return [];
    if (!started && currentAction !== "BLOCK") {
      const ids = new Set(legal.flatMap(m => "targetId" in m && "playerId" in m &&
        m.playerId === state.selectedPlayerId && m.type === currentAction && m.type !== "BLITZ" ? [m.targetId] : []));
      return state.players.filter(p => ids.has(p.id)).map(p => p.pos);
    }
    // computeBlockTargets ignore les PLACE synthetiques (S26.0f).
    const realMoves = legal.filter((m): m is Move => m.type !== "PLACE");
    return computeBlockTargets(state.selectedPlayerId, realMoves, state.players);
  }, [state?.selectedPlayerId, legal, state?.players, started, currentAction]);

  // Drag handlers (S26.0n — handleDragStart extracted to ./utils/handle-drag-start.ts).
  const handleDragStart = (e: React.DragEvent, playerId: string) =>
    handleSetupDragStart({
      e,
      playerId,
      state: state as ExtendedGameState | null,
      teamNameA,
      teamNameB,
      setupSubmitting,
      setDraggedPlayerId,
    });

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault(); // Permettre drop
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!state) return;
    handleSetupDrop({
      e,
      state: state as ExtendedGameState,
      draggedPlayerId,
      boardEl: boardRef.current,
      teamNameA,
      teamNameB,
      currentCellSize,
      showSetupError,
      setState,
      setDraggedPlayerId,
    });
  };

  // Kickoff handlers extracted to ./utils/kickoff-actions.ts (S26.0d).
  const handlePlaceKickoffBall = (position: Position) =>
    runKickoff(() => kickoffActions.handlePlaceKickoffBall(matchId, setState, position));
  const handleCalculateDeviation = () =>
    runKickoff(() => kickoffActions.handleCalculateDeviation(matchId, setState));
  const handleResolveKickoffEvent = () =>
    runKickoff(() => kickoffActions.handleResolveKickoffEvent(matchId, setState));

  // Fonction pour valider le placement et sauvegarder en base (S26.0e — extracted)
  const handleValidatePlacement = async () => {
    if (!state || setupSubmitting) return;
    const extState = state as ExtendedGameState;

    setSetupSubmitting(true);
    try {
      await validateSetupPlacement({
        matchId,
        extState,
        setState,
        setIsMyTurn,
        setMyTeamSide,
      });
    } catch (error) {
      console.error("Erreur lors de la validation du placement:", error);
      showSetupError("Erreur lors de la sauvegarde du placement");
    } finally {
      setSetupSubmitting(false);
    }
  };

  // Modifier onCellClick pour ignorer si dragging (déjà géré par drop)
  type ThrowMove = Extract<Move, { type: "THROW_TEAM_MATE" }>;
  const [throwIntent,setThrowIntent] = useState<{move:ThrowMove;rev:number}>();
  const throwInfo = state && throwIntent && isMyTurn && !moveSubmitting &&
    currentAction === "THROW_TEAM_MATE" && throwTeamMateThrownId === throwIntent.move.thrownPlayerId &&
    state.selectedPlayerId === throwIntent.move.playerId && revision(state) === throwIntent.rev &&
    legal.some(m => m.type === "THROW_TEAM_MATE" && m.playerId === throwIntent.move.playerId &&
      m.thrownPlayerId === throwIntent.move.thrownPlayerId && m.targetPos.x === throwIntent.move.targetPos.x &&
      m.targetPos.y === throwIntent.move.targetPos.y)
    ? throwPreview(state, throwIntent.move) : undefined;
  useEffect(() => {
    if (throwIntent && !throwInfo) setThrowIntent(undefined);
  }, [throwIntent,throwInfo]);
  type TargetMove = Extract<Move, { type: "PASS" | "HANDOFF" | "FOUL" }>;
  const [targetIntent, setTargetIntent] = useState<{move:TargetMove; rev:number}>();
  function previewTarget(move:TargetMove) {
    if (state && !moveSubmitting && isMyTurn) setTargetIntent({move, rev:revision(state)});
  }
  const validTarget = state && targetIntent && isMyTurn && !moveSubmitting &&
    revision(state) === targetIntent.rev && state.selectedPlayerId === targetIntent.move.playerId &&
    legal.some(m => m.type === targetIntent.move.type && m.playerId === targetIntent.move.playerId && m.targetId === targetIntent.move.targetId)
    ? targetIntent.move : undefined;
  const passInfo = state && validTarget && validTarget.type !== "FOUL"
    ? passPreview(state, validTarget.playerId, validTarget.targetId, validTarget.type === "HANDOFF") : undefined;
  const foulInfo = state && validTarget?.type === "FOUL"
    ? foulPreview(state, validTarget.playerId, validTarget.targetId) : undefined;
  useEffect(() => {
    if (targetIntent && !passInfo && !foulInfo) setTargetIntent(undefined);
  }, [targetIntent,passInfo,foulInfo]);
  const [pushPick,setPushPick] = useState<{decision:string;option:string}>();
  const [blockIntent, setBlockIntent] = useState<{ move: Extract<Move, { type: "BLOCK" }>; rev: number }>();
  const candidate = blockIntent?.move;
  const forecast = state && blockIntent && candidate && plan.showBlockPreview && isMyTurn && !moveSubmitting &&
    revision(state) === blockIntent.rev && state.selectedPlayerId === candidate.playerId &&
    legal.some(m => m.type === "BLOCK" && m.playerId === candidate.playerId && m.targetId === candidate.targetId)
    ? blockForecast(state, candidate) : undefined;
  useEffect(() => {
    if (blockIntent && !forecast) setBlockIntent(undefined);
  }, [blockIntent, forecast]);

  function onCellClick(pos: Position, confirmed = false) {
    if (draggedPlayerId) return; // Ignorer clic si dragging en cours
    if (!state) return;
    const extState = state as ExtendedGameState;

    // Phase kickoff-sequence : placement du ballon par l'équipe qui frappe
    if (extState.preMatch?.phase === "kickoff-sequence" && extState.preMatch?.kickoffStep === "place-ball") {
      if (myTeamSide === extState.preMatch?.kickingTeam) {
        handlePlaceKickoffBall(pos);
      }
      return;
    }

    if (extState.preMatch?.phase === "kickoff-sequence") return;

    if (plan.busy || motion) return;
    if (plan.enabled && !state.players.some(p => p.pos.x === pos.x && p.pos.y === pos.y)) {
      plan.pick(pos);
      return;
    }
    // An empty square outside the selected action clears the local choice.
    if (extState.preMatch?.phase !== "setup" && !state.players.some(p => p.pos.x === pos.x && p.pos.y === pos.y)
        && ((isActiveMatch && !isMyTurn) || !movesForSelected.some(p => p.x === pos.x && p.y === pos.y))) {
      if (started && isMyTurn && movesForSelected.length) return;
      setState(s => s ? { ...s, selectedPlayerId: null } : s);
      setCurrentAction(null);
      setThrowTeamMateThrownId(null);
      return;
    }
    // Bloquer si match actif et pas mon tour (ou soumission en cours)
    if (isActiveMatch && (!isMyTurn || moveSubmitting)) return;
    // Phase setup : delegue au util S26.0p
    if (
      handleSetupCellClick({
        pos,
        state: extState,
        myTeamSide,
        teamNameA,
        teamNameB,
        setupSubmitting,
        selectedFromReserve,
        showSetupError,
        setState,
        setSelectedFromReserve,
      })
    ) {
      return;
    }
    // Logique normale pour match en cours (seulement si pas en phase setup)
    const player = state.players.find(
      (p) => p.pos.x === pos.x && p.pos.y === pos.y,
    );
    if (player && plan.blitz && player.team !== state.currentPlayer &&
        (plan.route || !legal.some(m => m.type === "BLOCK" && m.playerId === state.selectedPlayerId &&
          m.targetId === player.id)) && plan.approach(player.id)) return;
    if ((!started || currentAction === "FOUL") && state.selectedPlayerId && player &&
        (currentAction === "PASS" ||
         currentAction === "HANDOFF" || currentAction === "FOUL")) {
      const command = legal.find(m => "playerId" in m && "targetId" in m &&
        m.type === currentAction && m.playerId === state.selectedPlayerId && m.targetId === player.id);
      if ((command?.type === "PASS" || command?.type === "HANDOFF" || command?.type === "FOUL") && plan.showBlockPreview) return previewTarget(command);
      if (command && command.type !== "PLACE") {
        applyOrSubmitMove({ move: command, isActiveMatch, submitMove, setState, setIsMyTurn, createRNG });
      }
      return;
    }
    webLog.debug("onCellClick - player found:", {
      player: !!player,
      playerId: player?.id,
      team: player?.team,
      currentPlayer: state.currentPlayer,
      phase: extState.preMatch?.phase,
    });
    if (
      player &&
      player.team === state.currentPlayer &&
      (!extState.preMatch || (extState.preMatch.phase as string) !== "setup") &&
      // En mode THROW_TEAM_MATE, ne PAS re-selectionner un coequipier : il sera traite comme cible a lancer ci-dessous
      !(currentAction === "THROW_TEAM_MATE" && player.id !== state.selectedPlayerId)
    ) {
      webLog.debug("Setting selectedPlayerId from onCellClick:", player.id);
      setState((s) => (s ? { ...s, selectedPlayerId: player.id } : null));
      setCurrentAction(null);
      setThrowTeamMateThrownId(null);
      setSelectedFromReserve(null);
      return;
    }
    if (
      state.selectedPlayerId &&
      (!extState.preMatch || (extState.preMatch.phase as string) !== "setup")
    ) {
      // Handle THROW_TEAM_MATE: 2-click flow (S26.0q — extracted)
      if (
        handleThrowTeamMateClick({
          previewThrow: plan.showBlockPreview ? move => setThrowIntent({ move, rev:revision(extState) }) : undefined,
          pos,
          state: extState,
          legal,
          currentAction,
          throwTeamMateThrownId,
          isActiveMatch,
          submitMove,
          setState,
          setIsMyTurn,
          setShowDicePopup,
          setThrowTeamMateThrownId,
          setCurrentAction,
          createRNG,
        })
      ) {
        return;
      }

      if (!confirmed && plan.showBlockPreview && player && isActiveMatch &&
          (currentAction === "BLOCK" || currentAction === "BLITZ" || state.declaredBlitzId === state.selectedPlayerId)) {
        const move = legal.find((m): m is Extract<Move, {type:"BLOCK"}> =>
          m.type === "BLOCK" && m.playerId === state.selectedPlayerId && m.targetId === player.id);
        if (move && blockForecast(extState, move)) {
          setBlockIntent({ move, rev: revision(extState) });
          return;
        }
      }
      // Handle BLOCK action: clicking an opponent to initiate a block (S26.0r — extracted)
      if (
        handleBlockClick({
          pos,
          state: extState,
          legal,
          currentAction: state.declaredBlitzId === state.selectedPlayerId ? "BLITZ" : currentAction,
          isActiveMatch,
          submitMove,
          setState,
          setIsMyTurn,
          setShowDicePopup,
          createRNG,
        })
      ) {
        return;
      }

      // Handle MOVE: clicking a cell to move the selected player (S26.0s — extracted)
      if (declareMove || (!started && !currentAction)) return;
      handleMoveClick({
        pos,
        state: extState,
        legal,
        currentAction: started ? "MOVE" : currentAction,
        isActiveMatch,
        submitMove,
        setState,
        setIsMyTurn,
        setShowDicePopup,
        setSelectedFromReserve,
        createRNG,
      });
    }
  }

  // Modifier onPlayerClick pour sélection en setup
  const handleEndTurn = useMemo(() => {
    if (!state || state.half <= 0) return undefined; // Changé <= 0 pour cacher en prematch
    if (isActiveMatch) {
      // Match actif : envoyer END_TURN au serveur
      return () => {
        submitMove({ type: "END_TURN" }).then((result) => {
          if (result?.success && result.gameState) {
            setState(normalizeState(result.gameState));
            setIsMyTurn(result.isMyTurn);
          }
        });
      };
    }
    return () =>
      setState((s) =>
        s
          ? (applyMove(
              s,
              { type: "END_TURN" },
              createRNG(),
            ) as ExtendedGameState)
          : null,
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, isActiveMatch, submitMove, setState, setIsMyTurn]);



  const localSide = useMemo(() => {
    if (!state || !teamNameA || !teamNameB || !state.teamNames) {
      return undefined;
    }
    return teamNameA === state.teamNames.teamA ? "A" : "B";
  }, [state, teamNameA, teamNameB]);

  if (!state) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center space-y-3"><p>Chargement de la partie…</p><button className="rounded border px-3 py-2" onClick={() => window.location.reload()}>Réessayer la connexion</button></div>
      </div>
    );
  }

  const simple = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("terrain") === "simple";
  const kickoff = state.preMatch?.phase === "kickoff-sequence";
  const decision = (state as ExtendedGameState & {asyncDecision?: {
    id:string; rule:string; coach:string;
    options:{id:string; dieId?:string; kind:string; position?:{x:number;y:number}; playerId?:string}[];
  }}).asyncDecision;
  async function answer(pendingId: string, optionId: string) {
    if (answering.current) return;
    answering.current = true;
    try {
      const result = await submitMove({
        type: "ANSWER_DECISION", decisionId: pendingId, optionId,
      } as unknown as Move);
      if (result?.success) {
        setState(normalizeState(result.gameState));
        setIsMyTurn(result.isMyTurn);
      }
    } finally {
      answering.current = false;
    }
  }
  function chooseDie(step: Step, index: number) {
    if (decision) {
      if (decision.coach !== myTeamSide || decision.rule !== "block-die-choice") return;
      const option = decision.options.find(o => o.kind === "die" && o.dieId &&
        "die-" + o.dieId === step.rollIds?.[index]);
      if (option) return () => void answer(decision.id, option.id);
      return;
    }
    const pending = state?.pendingBlock;
    if (!pending || !isMyTurn || pending.attackerId !== step.playerId ||
        pending.options.length !== step.dice.length ||
        !pending.options.every((face, i) => face === BLOCK_DIE_FACES[step.dice[i].value - 1])) return;
    return () => applyOrSubmitMove({
      move: buildBlockChooseMove(pending, pending.options[index]),
      isActiveMatch, submitMove, setState, setIsMyTurn, createRNG,
    });
  }
  const pushDecision = decision && ["push-direction", "chain-push-direction", "push-skill", "on-the-ball-square"].includes(decision.rule)
    ? decision : undefined;
  const pendingPush = decision ? undefined : state.pendingPushChoice;
  const victim = state.players.find(p => p.id === pendingPush?.targetId);
  const pushSquares = pushDecision
    ? pushDecision.options.flatMap(o => o.position ? [o.position] : [])
    : pendingPush && victim ? pendingPush.availableDirections.map(d => ({
        x: victim.pos.x + d.x, y: victim.pos.y + d.y,
      })) : [];
  const selectedPush = decision && decision.coach === myTeamSide && pushPick?.decision === decision.id
    ? decision.options.find(o => o.id === pushPick.option) : undefined;
  const preview = selectedPush && decision && !motion ? projectPush(state,decision.rule,selectedPush) : undefined;
  function selectOption(id:string) {
    if (!state || !decision || decision.coach !== myTeamSide || moveSubmitting) return;
    const option = decision.options.find(o => o.id === id);
    if (!option) return;
    if (projectPush(state,decision.rule,option)) {
      setPushPick({decision:decision.id,option:id});
    } else void answer(decision.id,id);
  }
  function boardClick(pos: Position) {
    if (!decision && !pendingPush) return onCellClick(pos);
    if (moveSubmitting || (isActiveMatch && !isMyTurn)) return;
    if (decision) {
      const option = pushDecision?.options.find(o => o.position?.x === pos.x && o.position.y === pos.y);
      if (option) selectOption(option.id);
    } else if (pendingPush && victim) {
      const direction = pendingPush.availableDirections.find(d =>
        victim.pos.x + d.x === pos.x && victim.pos.y + d.y === pos.y);
      if (direction) applyOrSubmitMove({ move: buildPushChooseMove(pendingPush, direction),
        isActiveMatch, submitMove, setState, setIsMyTurn, createRNG });
    }
  }
  const prompts: Record<string,string> = {
    "pro-reroll":"Tenter Pro (3+) pour relancer ce dé ?",
    "pass-reroll":"Utiliser Passe pour relancer ce dé ?",
    "on-the-ball-player":"Sur le ballon : choisissez un joueur ou refusez la réaction",
    "on-the-ball-square":"Sur le ballon : choisissez la case de destination",
    "sure-feet-reroll":"Utiliser Équilibre sans dépenser de relance d’équipe ?",
    "dodge-reroll":"Utiliser Esquive sans dépenser de relance d’équipe ?",
    "block-skill-reroll":"Relancer un dé ou conserver le jet ?",
    "team-reroll":"Utiliser une relance d’équipe ?", "block-die-choice":"Choisissez un dé de blocage",
    "push-direction":"Choisissez la case de recul", "chain-push-direction":"Choisissez la case du prochain recul",
    "follow-up":"Poursuivre après le blocage ?", "block-apothecary":"Utiliser l’apothicaire ?",
    "crowd-apothecary":"Utiliser l’apothicaire ?", "push-fend":"Utiliser Parade ?",
    "dump-off":"Choisissez un receveur ou refusez la passe", "trickster":"Choisissez une case de déplacement",
    "push-skill":"Choisissez une compétence", "block-reaction-order":"Choisissez la première réaction",
    "sure-hands-reroll":"Utiliser Prise sûre pour relancer le ramassage ?",
    "trickster-pickup":"Ramasser le ballon ?",
  };

  return (
    <ToastProvider>
    {throwInfo && throwIntent && !decision && <ThrowPreview info={throwInfo}
      cancel={()=>setThrowIntent(undefined)}
      confirm={()=>{
        setThrowIntent(undefined);
        applyOrSubmitMove({move:throwIntent.move,isActiveMatch,submitMove,setState,setIsMyTurn,createRNG,withDicePopup:true,setShowDicePopup});
        setThrowTeamMateThrownId(null);
        setCurrentAction(null);
      }}/>}
    {foulInfo && targetIntent && !decision && <FoulPreview info={foulInfo}
      cancel={() => setTargetIntent(undefined)}
      confirm={() => {
        setTargetIntent(undefined);
        applyOrSubmitMove({ move:targetIntent.move, isActiveMatch, submitMove, setState, setIsMyTurn, createRNG });
      }}/>}
    {passInfo && targetIntent && !decision && <PassPreview state={state} info={passInfo}
      cancel={() => setTargetIntent(undefined)}
      confirm={() => {
        setTargetIntent(undefined);
        applyOrSubmitMove({ move:targetIntent.move, isActiveMatch, submitMove, setState, setIsMyTurn, createRNG });
      }}/>}
    {forecast && !decision && <BlockDialog info={forecast} ruleset={state.ruleset}
      cancel={() => setBlockIntent(undefined)}
      confirm={() => { setBlockIntent(undefined); onCellClick(forecast.target.pos, true); }} />}
    {decision && !motion && <div role="dialog" aria-label="Décision en cours" className="fixed inset-x-3 bottom-5 z-[9999] mx-auto max-h-[60dvh] overflow-y-auto max-w-lg rounded-xl border border-amber-400 bg-slate-950 p-5 text-white shadow-xl">
      <p className="text-sm text-amber-300">{decision.coach === "A" ? state.teamNames.teamA : state.teamNames.teamB} · {decision.coach === myTeamSide ? "À vous de choisir" : "En attente de l’autre coach"}</p>
      <h2 className="my-2 text-lg font-bold">{prompts[decision.rule] ?? decision.rule}</h2>
      {decision.coach === myTeamSide && state.pendingReroll?.proFallback && <p className="text-sm">Refuser permet de proposer Pro.</p>}
      {decision.coach === myTeamSide && <div className="flex flex-wrap gap-2">
        {decision.options.map((option, index) => {
          const face = option.kind === "die" && BLOCK_DIE_FACES.find(f => f === option.id.split("/")[0]);
          return <button key={option.id} disabled={moveSubmitting}
          className={"rounded-lg bg-amber-400 px-3 py-2 font-semibold text-slate-950 disabled:opacity-50 aria-pressed:ring-2 aria-pressed:ring-white" + (face ? " flex w-full items-center gap-3 text-left" : "")}
          aria-pressed={selectedPush ? selectedPush.id === option.id : undefined}
          onClick={() => selectOption(option.id)}>
          {face ? <>
            <BlockDiceIcon result={face} size={42} />
            <span>Dé {index+1} · {decisionLabel(option,state)}
              <span className="block text-sm font-medium">{blockConsequence(state,option.id)}</span>
            </span>
          </> : decisionLabel(option,state)}
        </button>})}
      </div>}
      {preview && selectedPush && <div className="mt-2">
        <div className="flex items-center gap-3"><PushInset preview={preview}/><p aria-live="polite" className="text-sm">{preview.notes.join(" · ")}</p></div>
        <div className="mt-2 flex gap-2">
          <button disabled={moveSubmitting} className="min-h-11 flex-1 rounded-lg bg-slate-700" onClick={()=>setPushPick(undefined)}>Annuler</button>
          <button disabled={moveSubmitting} className="min-h-11 flex-1 rounded-lg bg-emerald-400 font-bold text-slate-950" onClick={()=>void answer(decision.id,selectedPush.id)}>Confirmer</button>
        </div>
      </div>}
      {moveError && <p role="alert">{moveError}</p>}
    </div>}
    <div ref={node => { if (node) node.toggleAttribute("inert", Boolean(decision && !motion && !pushSquares.length)); }}>
    <TurnNotificationListener isMyTurn={isMyTurn} isActiveMatch={isActiveMatch} />
    <SoundEffectsListener key={matchId} state={state} animatedMove={!!motion} theatre={!!myTeamSide} waitForResults={waitForResults} />
    {/* End-of-match results overlay + Halftime transition (S26.0x — extracted) */}
    <BlockingOverlays
      state={state as ExtendedGameState}
      matchStatus={matchStatus}
      matchId={matchId}
      myTeamSide={myTeamSide}
      halftimeDismissedHalf={halftimeDismissedHalf}
      onAcknowledgeHalftime={setHalftimeDismissedHalf}
    />
    <div
      className="min-h-screen min-w-0 max-w-full bg-slate-100"
      data-testid="game-view"
      data-coach={state.preMatch?.phase === "setup" ? state.preMatch.currentCoach : kickoff ? state.preMatch?.kickingTeam : decision?.coach ?? state.currentPlayer}
      data-half={state.half}
      data-revision={(state as ExtendedGameState & {commandRevision?:number}).commandRevision ?? 0}
      data-turn={state.turn}
      data-kick={kickoff ? state.preMatch?.kickoffStep : undefined}
      data-match-status={matchStatus}
      data-game-phase={state?.gamePhase}
      data-terrain={state.terrainSkin ?? "grass"}
      data-prematch-phase={state?.preMatch?.phase}
      data-my-team-side={myTeamSide}
      data-is-my-turn={isMyTurn ? "true" : "false"}
    >
      {!simple && <div className="hidden lg:block [&>div]:!relative">
      <GameScoreboard
        state={state}
        leftTeamName={state.teamNames?.teamA}
        rightTeamName={state.teamNames?.teamB}
        localSide={myTeamSide ?? localSide}
        userName={userName}
        wsConnected={wsConnected}
        wsReconnecting={wsReconnecting}
        wsReconnectAttempt={wsReconnectAttempt}
        turnTimerDeadline={turnTimerDeadline ?? undefined}
        turnTimerSeconds={turnTimerSeconds}
        {...(matchMode !== "async" && state?.half > 0 && (!isActiveMatch || isMyTurn) ? { onEndTurn: handleEndTurn } : {})}
      />
      </div>}
      <header className={(simple ? "" : "lg:hidden ")+"bg-slate-950 text-white rounded-b-xl px-3 py-2"}>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 font-bold">
          <span className="truncate text-red-300">{state.teamNames?.teamA}</span>
          <span className="text-xl tabular-nums">{state.score.teamA} – {state.score.teamB}</span>
          <span className="truncate text-right text-blue-300">{state.teamNames?.teamB}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span>{state.half ? `Mi-temps ${state.half} · Tour ${state.turn}` : "Avant-match"} · {wsConnected ? "Connecté" : "Reconnexion…"}</span>
          {matchMode !== "async" && state.half > 0 && isMyTurn && !state.preMatch && <button className="rounded bg-amber-400 px-3 py-2 font-bold text-slate-950" disabled={moveSubmitting} onClick={handleEndTurn}>Fin du tour</button>}
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 px-2 py-1">
        {!decision && <GameChat messages={chatMessages} sendMessage={sendChatMessage} currentUserId={currentUserId} />}
        <RollTheatre asyncReturn={matchMode === "async" && isMyTurn && !decision && !state.preMatch} onRestore={setRestored} onComplete={setSeenRevision} motion={motion} onPortraits={setPortraits} chooseDie={chooseDie} busy={moveSubmitting} onSteps={setRolls} onLogTimes={setLogTimes} matchId={matchId} side={myTeamSide} state={state as ExtendedGameState} />
        <SoundToggleButton key={matchId} musicEnabled={state.musicEnabled !== false} />
      </div>
      {isActiveMatch && matchMode !== "async" && matchMode !== null && (
        <ForfeitWarning
          opponentDisconnected={opponentDisconnected}
          disconnectedAt={opponentDisconnectedAt}
        />
      )}
      {matchMode === "async" && !decision && <>
        {moveError && <p role="alert" className="text-center text-red-800">{moveError}</p>}
        {state.preMatch?.phase === "setup" && myTeamSide && state.preMatch.currentCoach === myTeamSide &&
          <div className="my-2 flex justify-center gap-2">{[false,true].map(deep =>
            <button type="button" key={String(deep)} disabled={setupSubmitting}
              className="rounded-lg bg-slate-900 px-4 py-3 font-semibold text-white"
              onClick={()=>{
                const draft = formation(state,myTeamSide,deep);
                if (!draft) return showSetupError("Formation indisponible pour cette équipe.");
                setSelectedFromReserve(null);
                setState(draft);
              }}>{deep ? "Défense profonde" : "Formation équilibrée"}</button>)}</div>}
        {kickoff && state.preMatch?.kickoffStep === "place-ball" && myTeamSide === state.preMatch.kickingTeam &&
          <button disabled={kickoffBusy} className="mx-auto block rounded-lg bg-slate-900 p-3 text-white"
            onClick={()=>handlePlaceKickoffBall({x:myTeamSide==="A"?20:5,y:7})}>Viser le centre adverse</button>}
        {isActiveMatch && isMyTurn && state.half>0 && !kickoff && state.preMatch?.phase !== "setup" && state.gamePhase !== "ended" &&
          <CoachControls previewTarget={plan.showBlockPreview ? previewTarget : undefined} showBlockPreview={plan.showBlockPreview} planMove={plan.enabled ? plan.pick : undefined} key={JSON.stringify([state.selectedPlayerId, currentAction, started])}
            state={state} busy={moveSubmitting} moves={legal.filter((m): m is Move =>
              m.type !== "PLACE" && (started || !("playerId" in m) || m.playerId !== selected?.id ||
                (m.type === currentAction && m.type !== "BLITZ") || (m.type === "STAND_UP" && currentAction === "MOVE") ||
                (currentAction === "SECURE_BALL" && (m.type === "STAND_UP" ||
                  (m.type === "MOVE" && movesForSelected.some(p => p.x === m.to.x && p.y === m.to.y))))))}
            select={id => {
              setCurrentAction(state.playerActions?.[id] ? "MOVE" : null);
              setThrowTeamMateThrownId(null);
              setState({ ...state, selectedPlayerId: id });
            }}
            play={async move=>{
              const result=await submitMove(!started && currentAction === "SECURE_BALL" &&
                (move.type === "MOVE" || move.type === "STAND_UP") ? { ...move, secureBall: true } : move);
              if(result?.success){
                setState(normalizeState(result.gameState));
                setIsMyTurn(result.isMyTurn);
                if(result.gameState.gamePhase==="ended") setMatchStatus("ended");
              }
            }}/>}
      </>}
      {/* Bandeau de statut de tour (match actif) */}
      {isActiveMatch && !kickoff && (
        <TurnStatusBanner
          state={state as ExtendedGameState | null}
          isMyTurn={isMyTurn}
          moveSubmitting={moveSubmitting}
        />
      )}
      {/* Bandeau de statut pré-match (setup) */}
      {!isActiveMatch && matchStatus === "prematch-setup" && state?.preMatch?.phase === "setup" && (
        <PreMatchSetupBanner state={state as ExtendedGameState} isMyTurn={isMyTurn} />
      )}
      {/* Wrapper pour éléments pré-match, à l'intérieur du container principal */}
      <div className="w-full min-w-0">
        {" "}
        {/* Augmenté de pt-24 à pt-32 pour espace bouton */}
        <div className="mx-auto w-full max-w-screen-2xl min-w-0 px-1 py-2 sm:px-4">
          <div className="flex flex-col items-center space-y-2 mb-2">
            {" "}
            {/* Wrapper centralisé pour pré-match */}
            {/* Pre-match loading (idle phase, server is running automation) */}
            {state && state.half === 0 && state.preMatch?.phase === "idle" && (
              <div className="w-full max-w-md mx-auto text-center p-6 bg-white border border-gray-200 shadow-sm rounded-lg">
                <div className="text-lg font-bold text-gray-700 mb-2">Preparation du match...</div>
                <p className="text-sm text-gray-500">
                  La sequence pre-match est en cours (fans, meteo, journeymen).
                </p>
                <div className="mt-3 flex justify-center">
                  <div className="animate-spin h-6 w-6 border-2 border-gray-300 border-t-blue-500 rounded-full" />
                </div>
              </div>
            )}
            {/* Pre-match summary (fan factor, weather, journeymen) */}
            {state && state.half === 0 && state.preMatch?.fanFactor && (
              <details className="w-full max-w-md text-sm"><summary className="cursor-pointer p-2">Résumé de l’avant-match</summary><PreMatchSummary state={state as ExtendedGameState} /></details>
            )}
            {/* Phase inducements */}
            {state && state.half === 0 && state.preMatch?.phase === "inducements" && (
              <InducementsPhaseUI
                matchId={matchId}
                state={state as ExtendedGameState}
                stateSource={stateSource}
                setState={setState}
                myTeamSide={myTeamSide}
                gameSocket={gameSocket}
              />
            )}
            {/* Statut pré-match (si half=0) */}
            {state && (state.half === 0 || state.preMatch?.phase === "setup" || state.preMatch?.phase === "kickoff-sequence") && stateSource === "server" && state.preMatch?.phase !== "inducements" && !kickoff && (
              <PreMatchPanel
                state={state as ExtendedGameState}
                myTeamSide={myTeamSide}
                teamNameA={teamNameA}
                teamNameB={teamNameB}
                setupError={setupError}
                setupSubmitting={setupSubmitting}
                onValidatePlacement={handleValidatePlacement}
                onCalculateDeviation={handleCalculateDeviation}
                onResolveKickoffEvent={handleResolveKickoffEvent}
              />
            )}
            {/* Phase idle: le serveur gère la transition vers setup automatiquement */}
          </div>
          {kickoff && <div className="sticky top-0 z-30 mx-auto max-w-md"><KickoffSequencePanel
            state={state} myTeamSide={myTeamSide} busy={kickoffBusy} error={kickoffError}
            allowOtherCoach={aiTeamSide !== null && aiTeamSide === state.preMatch.kickingTeam}
            onCalculateDeviation={handleCalculateDeviation} onResolveKickoffEvent={handleResolveKickoffEvent} />
          </div>}
          <ReserveStrip state={state as ExtendedGameState} myTeamSide={myTeamSide}
            selectedFromReserve={selectedFromReserve} setSelectedFromReserve={setSelectedFromReserve}
            onReplace={(incoming, outgoing) => {
              if (setupSubmitting || !myTeamSide) return;
              const draft = replaceStarter(state, myTeamSide, incoming, outgoing);
              if (!draft) return showSetupError("Remplacement indisponible.");
              setSelectedFromReserve(null);
              setState(draft);
            }}
            setupSubmitting={setupSubmitting} />
          {state.preMatch?.phase === "setup" && myTeamSide === state.preMatch.currentCoach && (
            <div className="lg:hidden">
              <FormationGrid state={state as ExtendedGameState} selected={selectedFromReserve}
                pick={id => setSelectedFromReserve(id === selectedFromReserve ? null : id)}
                place={onCellClick} />
            </div>
          )}
          <div className={state.preMatch?.phase === "setup" && myTeamSide === state.preMatch.currentCoach ? "hidden lg:block" : ""}>
          <RouteControls plan={plan} />
          <BoardSection
            throwInfo={throwInfo}
            passInfo={passInfo}
            preview={preview}
            tactics={!decision && !motion && isMyTurn && plan.showBlockPreview ? forecast ?? plan.forecast : undefined}
            motion={motion}
            path={plan.route?.steps}
            portraits={portraits}
            state={state as ExtendedGameState}
            onCellClick={boardClick}
            movesForSelected={pushSquares.length ? pushSquares : kickoff && state.preMatch.kickoffStep === "place-ball" && myTeamSide === state.preMatch.kickingTeam
              ? Array.from({ length: state.width * state.height }, (_, n) => ({ x: Math.floor(n / state.height), y: n % state.height }))
                .filter(p => state.preMatch.receivingTeam === "A" ? p.x >= 1 && p.x <= 12 : p.x >= 13 && p.x <= state.width - 2)
              : plan.enabled ? plan.targets : movesForSelected}
            blockTargets={pushSquares.length ? [] : blockTargets}
            draggedPlayerId={draggedPlayerId}
            selectedFromReserve={selectedFromReserve}
            onPlayerClick={(playerId) => {
              if (plan.busy || motion) return;
              if (!state) return;
              if (decision || pendingPush) {
                const target = state.players.find(p => p.id === playerId);
                if (target) boardClick(target.pos);
                return;
              }
              if (kickoff) {
                const player = state.players.find(p => p.id === playerId);
                if (player && state.preMatch.kickoffStep === "place-ball") onCellClick(player.pos);
                return;
              }
              if (currentAction === "PASS" || currentAction === "HANDOFF" || (currentAction === "THROW_TEAM_MATE" && throwTeamMateThrownId)) {
                const target = state.players.find(p => p.id === playerId);
                if (target) onCellClick(target.pos);
                return;
              }
              if (started && state.declaredBlitzId === state.selectedPlayerId) {
                const target = state.players.find(p => p.id === playerId);
                if (target && target.team !== state.currentPlayer) {
                  onCellClick(target.pos);
                  return;
                }
              }
              if (started && movesForSelected.length && currentAction !== "BLITZ" && currentAction !== "BLOCK") return;
              handlePlayerClick({
                state: state as ExtendedGameState,
                playerId,
                draggedPlayerId,
                currentAction,
                setState,
                setCurrentAction,
                setThrowTeamMateThrownId,
                setSelectedFromReserve,
                onCellClick,
              });
            }}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            boardContainerRef={boardRef}
            onCellSizeChange={setCurrentCellSize}
          />

          </div>
          {/* Match log + post-match SPP (S26.0w — extracted) */}
          <MatchLogAndSpp rolls={waitForResults && shown.current.matchId === matchId ? shown.current.rolls : rolls} logTimes={logTimes}
            state={(waitForResults && shown.current.matchId === matchId ? shown.current.state ?? state : state) as ExtendedGameState}
            teamNameA={teamNameA}
            teamNameB={teamNameB}
          />
        </div>
      </div>
      {/* Match overlays: dice popup, action picker, indicator, activation bar,
          choice popups, in-game chat (S26.0x — extracted) */}
      {!decision && !motion && <MatchOverlays
        state={state as ExtendedGameState}
        legal={legal}
        isMyTurn={isMyTurn}
        isActiveMatch={isActiveMatch}
        myTeamSide={myTeamSide}
        showDicePopup={showDicePopup && stateSource !== "server"}
        currentAction={currentAction}
        throwTeamMateThrownId={throwTeamMateThrownId}
        submitMove={submitMove}
        setState={setState}
        setIsMyTurn={setIsMyTurn}
        setShowDicePopup={setShowDicePopup}
        setCurrentAction={setCurrentAction}
        busy={moveSubmitting}
        startMove={declareMove || canStand || currentAction === "BLITZ" ? startMove : undefined}
        setThrowTeamMateThrownId={setThrowTeamMateThrownId}
        createRNG={createRNG}
      />}
    </div>
    </div>
    </ToastProvider>
  );
}

