"use client";

/**
 * Tous les overlays "actifs pendant le match" affiches au-dessus du
 * board : DiceResultPopup, ActionPickerPopup, ThrowTeamMateIndicator,
 * PlayerActivationBar, ChoicePopups (5 popups), GameChat.
 *
 * Centralise la condition "match en cours" (state.gamePhase / preMatch
 * phase) et les guards pour reduire la duplication dans page.tsx.
 *
 * Extrait de `play/[id]/page.tsx` dans le cadre du refactor S26.0x.
 */

import {
  type ExtendedGameState,
  type Move,
  type RNG,
  clearDiceResult,
  hasPlayerActed,
} from "@bb/game-engine";
import { DiceResultPopup, ActionPickerPopup } from "@bb/ui";
import GameChat from "../../../components/GameChat";
import type { ChatMessage, ChatAck } from "../hooks/useGameChat";
import { ThrowTeamMateIndicator } from "./ThrowTeamMateIndicator";
import { PlayerActivationBar } from "./PlayerActivationBar";
import { ChoicePopups } from "./ChoicePopups";
import { getAvailableActions, type ActivationAction } from "../utils/available-actions";
import type { LegalAction } from "../utils/legal-action";

interface MatchOverlaysProps {
  state: ExtendedGameState;
  legal: readonly LegalAction[];
  isMyTurn: boolean;
  isActiveMatch: boolean;
  myTeamSide: "A" | "B" | null;
  showDicePopup: boolean;
  currentAction: ActivationAction | null;
  throwTeamMateThrownId: string | null;
  chatMessages: ChatMessage[];
  sendChatMessage: (text: string) => Promise<ChatAck>;
  currentUserId: string | undefined;
  submitMove: (move: Move) => Promise<
    | { success?: boolean; gameState?: ExtendedGameState; isMyTurn?: boolean }
    | null
    | undefined
  >;
  setState: (
    s:
      | ExtendedGameState
      | ((prev: ExtendedGameState | null) => ExtendedGameState | null),
  ) => void;
  setIsMyTurn: (v: boolean) => void;
  setShowDicePopup: (v: boolean) => void;
  setCurrentAction: (a: ActivationAction | null) => void;
  setThrowTeamMateThrownId: (id: string | null) => void;
  createRNG: () => RNG;
}

export function MatchOverlays({
  state,
  legal,
  isMyTurn,
  isActiveMatch,
  myTeamSide,
  showDicePopup,
  currentAction,
  throwTeamMateThrownId,
  chatMessages,
  sendChatMessage,
  currentUserId,
  submitMove,
  setState,
  setIsMyTurn,
  setShowDicePopup,
  setCurrentAction,
  setThrowTeamMateThrownId,
  createRNG,
}: MatchOverlaysProps) {
  const selected = state.players.find(p => p.id === state.selectedPlayerId);
  const stand = legal.some(m => m.type === "STAND_UP" && m.playerId === selected?.id);
  return (
    <>
      {showDicePopup && state.lastDiceResult && (
        <DiceResultPopup
          result={state.lastDiceResult}
          onClose={() => {
            setShowDicePopup(false);
            setState((s) =>
              s ? (clearDiceResult(s) as ExtendedGameState) : null,
            );
          }}
        />
      )}
      {state.selectedPlayerId &&
        (isMyTurn || !isActiveMatch) && selected?.team === state.currentPlayer &&
        (!selected.stunned || stand) && selected.state !== "stunned" &&
        currentAction === null &&
        !hasPlayerActed(state, state.selectedPlayerId) &&
        state.preMatch?.phase !== "setup" && (
          <ActionPickerPopup
            playerName={stand
              ? selected.name + " · À terre · " + (selected.skills.includes("jump-up")
                ? "Rétablissement, relevage gratuit"
                : "Relevage en début de mouvement −" + Math.min(3, selected.pm) + " PM")
              : selected.name || "Joueur"}
            available={stand ? ["MOVE"] : getAvailableActions(state, legal, state.selectedPlayerId)}
            onPick={(a) => {
              setThrowTeamMateThrownId(null);
              setCurrentAction(a);
            }}
            onClose={() => setState(s => s ? { ...s, selectedPlayerId: null } : s)}
          />
        )}
      {currentAction === "THROW_TEAM_MATE" && state.selectedPlayerId && (
        <ThrowTeamMateIndicator
          thrownPlayerId={throwTeamMateThrownId}
          onCancel={() => {
            setThrowTeamMateThrownId(null);
            setCurrentAction(null);
          }}
        />
      )}
      {state.selectedPlayerId &&
        isMyTurn &&
        state.preMatch?.phase !== "setup" &&
        !state.pendingBlock &&
        !state.pendingPushChoice &&
        !state.pendingFollowUpChoice && (
          <PlayerActivationBar
            state={state}
            isActiveMatch={isActiveMatch}
            submitMove={submitMove}
            setState={setState}
            setIsMyTurn={setIsMyTurn}
            createRNG={createRNG}
          />
        )}
      <ChoicePopups
        state={state}
        isMyTurn={isMyTurn}
        myTeamSide={myTeamSide}
        isActiveMatch={isActiveMatch}
        submitMove={submitMove}
        setState={setState}
        setIsMyTurn={setIsMyTurn}
        setShowDicePopup={setShowDicePopup}
        createRNG={createRNG}
      />
      {/* Le chat est dispo des qu'on est sur la page /play, y compris
          en pre-match (coordination coin toss / inducements). Gater
          sur isActiveMatch empechait les coachs de communiquer pendant
          la phase setup et cassait `chat.spec.ts` (E2E). */}
      <GameChat
        messages={chatMessages}
        sendMessage={sendChatMessage}
        currentUserId={currentUserId}
      />
    </>
  );
}
