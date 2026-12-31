"use client";
import { TacticalMarks, type Tactics } from "./TacticalMarks";
import { ThrowLine, type ThrowInfo } from "./ThrowPreview";
import { PassLine, type PassInfo } from "./PassPreview";
import { PushMarks } from "./PushMarks";
import type { Projection } from "../utils/push-preview";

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

import { useState, useSyncExternalStore } from "react";
import type { RouteMotion } from "../utils/route-motion";
import { getSkillDescription } from "../../../me/teams/skills-data";
import { useSkillsCacheReady } from "../../../me/teams/use-skills-cache";
import { LitePitch, PitchBoundary } from "./LitePitch";
import dynamic from "next/dynamic";
import {
  type ExtendedGameState,
  type Position,
  type MovementRoute,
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

const idle = () => () => {};
const noPosition = () => undefined;

interface BoardSectionProps {
  tactics?: Tactics;
  throwInfo?: ThrowInfo;
  passInfo?: PassInfo;
  preview?: Projection;
  motion?: RouteMotion;
  path?: MovementRoute["steps"];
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
  tactics,
  throwInfo,
  passInfo,
  preview,
  path,
  motion,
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
  const [simple,setSimple] = useState(false);
  const moving = useSyncExternalStore(motion?.subscribe ?? idle, motion?.getSnapshot ?? noPosition, noPosition);
  state = motion?.board() ?? state;
  const lite = <LitePitch throwInfo={throwInfo} passInfo={passInfo} preview={preview} tactics={tactics} moving={moving} path={path} state={state} portraits={portraits}
    resolveSkill={slug => getSkillDescription(slug, "fr", state.ruleset)} selected={selectedFromReserve ?? state.selectedPlayerId ?? null}
    targets={selectedFromReserve && state.preMatch?.phase==="setup" ? state.preMatch.legalSetupPositions : [...movesForSelected,...blockTargets]}
    cell={onCellClick} player={onPlayerClick}/>;
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("terrain")==="simple") return lite;
  return (
    <div className="w-full min-w-0">
    <button type="button" className="mb-1 min-h-11 rounded-lg bg-slate-900 px-3 text-sm font-bold text-white" onClick={()=>setSimple(!simple)}>
      {simple ? "Afficher les figurines" : "Terrain simplifié"}
    </button>
    {simple ? lite : <PitchBoundary fallback={lite}>
    <div
      className="flex flex-col lg:flex-row items-start gap-6 mb-6"
    >
      {/* Board et sidebar */}
      <div className="w-full min-w-0 flex-1 flex justify-center">
        <GameBoardWithDugouts
          moving={moving}
          overlay={throwInfo || passInfo || preview || tactics || path?.length ? <svg width="100%" height="100%" viewBox={`0 0 ${state.height*10} ${state.width*10}`}>
            <polyline fill="none" stroke="#fbbf24" strokeWidth="1.5" points={path?.map(p => (p.y*10+5)+","+(p.x*10+5)).join(" ")} />
            {path?.map((p,i)=><g key={i} transform={`translate(${p.y*10+5} ${p.x*10+5})`}>
              {p.rolls.length ? <rect x="-3.8" y="-3.8" width="7.6" height="7.6" rx=".8" fill="#9f1239" stroke="#fff" strokeWidth=".6"/> :
                <circle r="3.6" fill="#0f172a" stroke="#fbbf24" strokeWidth=".6"/>}
              <text y="1.6" fontSize="4.6" textAnchor="middle" fill="white">{i+1}</text>
            </g>)}
            {tactics && <TacticalMarks info={tactics}/>}
            {throwInfo && <ThrowLine info={throwInfo}/>}{passInfo && <PassLine info={passInfo}/>}{preview && <PushMarks preview={preview}/>}
          </svg> : undefined}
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
    </PitchBoundary>}
    </div>
  );
}
