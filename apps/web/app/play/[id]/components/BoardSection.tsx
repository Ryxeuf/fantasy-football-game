"use client";

/**
 * Section principale "board" — wrap `<GameBoardWithDugouts>` (Pixi.js)
 * avec ses 12 props injectees. Calcule en interne :
 *  - `legalMoves` : positions legales pour le drag setup ou le move
 *    courant
 *  - `placedPlayers` : depuis preMatch.placedPlayers
 *  - `isSetupPhase` : depuis preMatch.phase
 *
 * Extrait de `play/[id]/page.tsx` dans le cadre du refactor S26.0v.
 */

import { getSkillDescription } from "../../../me/teams/skills-data";
import { useSkillsCacheReady } from "../../../me/teams/use-skills-cache";
import { LitePitch, PitchBoundary } from "./LitePitch";
import dynamic from "next/dynamic";
import {
  type ExtendedGameState,
  type Position,
} from "@bb/game-engine";
import { type TerrainSkinId } from "@bb/ui";

// GameBoardWithDugouts pulls in the entire Pixi.js + @pixi/react bundle.
// It uses Canvas APIs that don't exist on the server, so disable SSR and
// let Next.js emit it as a separate chunk that only ships when the user
// actually opens an online match.
const GameBoardWithDugouts = dynamic(
  () => import("@bb/ui").then((m) => m.GameBoardWithDugouts),
  {
    ssr: false,
    loading: () => (
      <div className="w-full aspect-[2/1] bg-gray-900 text-gray-400 flex items-center justify-center rounded-lg">
        Chargement du plateau…
      </div>
    ),
  },
);

interface BoardSectionProps {
  portraits?: Record<string, string>;
  state: ExtendedGameState;
  onCellClick: (pos: Position) => void;
  movesForSelected: Position[];
  blockTargets: Position[];
  draggedPlayerId: string | null;
  selectedFromReserve: string | null;
  onPlayerClick: (playerId: string) => void;
  onDragStart: (e: React.DragEvent, playerId: string) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  boardContainerRef: React.RefObject<HTMLDivElement>;
  onCellSizeChange: (size: number) => void;
}

export function BoardSection({
  state,
  portraits,
  onCellClick,
  movesForSelected,
  blockTargets,
  draggedPlayerId,
  selectedFromReserve,
  onPlayerClick,
  onDragStart,
  onDragOver,
  onDrop,
  boardContainerRef,
  onCellSizeChange,
}: BoardSectionProps) {
  useSkillsCacheReady("fr", state.ruleset);
  const lite = <LitePitch state={state} portraits={portraits}
    resolveSkill={slug => getSkillDescription(slug, "fr", state.ruleset)} selected={selectedFromReserve ?? state.selectedPlayerId ?? null}
    targets={selectedFromReserve && state.preMatch?.phase==="setup" ? state.preMatch.legalSetupPositions : [...movesForSelected,...blockTargets]}
    cell={onCellClick} player={onPlayerClick}/>;
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("terrain")==="simple") return lite;
  return (
    <PitchBoundary fallback={lite}>
    <div
      className="flex flex-col lg:flex-row items-start gap-6 mb-6"
    >
      {/* Board et sidebar */}
      <div className="w-full min-w-0 flex-1 flex justify-center">
        <GameBoardWithDugouts
          showDiceOverlay={false}
          state={state}
          portraits={portraits}
          resolveSkill={slug => getSkillDescription(slug, "fr", state.ruleset)}
          onCellClick={onCellClick}
          legalMoves={
            (draggedPlayerId || selectedFromReserve) && state.preMatch?.phase === "setup"
              ? state.preMatch.legalSetupPositions
              : movesForSelected
          }
          blockTargets={blockTargets}
          selectedPlayerId={state.selectedPlayerId || undefined}
          selectedForRepositioning={selectedFromReserve}
          placedPlayers={state.preMatch?.placedPlayers || []}
          onPlayerClick={onPlayerClick}
          onDragStart={onDragStart}
          boardContainerRef={boardContainerRef}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onCellSizeChange={onCellSizeChange}
          isSetupPhase={state.preMatch?.phase === "setup"}
          initialTerrainSkin={state.terrainSkin as TerrainSkinId | undefined}
        />
      </div>
      {/* PlayerDetails is now integrated in GameBoardWithDugouts */}
    </div>
    </PitchBoundary>
  );
}
