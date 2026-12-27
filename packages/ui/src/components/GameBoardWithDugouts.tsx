/**
 * Composant principal du terrain avec les zones de dugout
 * Layout responsive : sur mobile le terrain est plein écran avec dugouts en accordéon
 */

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { canPlayerContinueMoving, GameState, Player, calculateTackleZoneHeatmap, getReachableCells, getPassRangeBands, type TeamColors } from "@bb/game-engine";
import PixiBoard from "../board/PixiBoard";
import { resolveTeamRostersFromState } from "../board/team-color-resolver";
import { TERRAIN_SKINS, type TerrainSkinId } from "../board/terrain-skins";
import TeamDugoutComponent from "./TeamDugout";
import PlayerDetails, { type PlayerDetailsProps } from "./PlayerDetails";

interface GameBoardWithDugoutsProps {
  portraits?: Record<string, string>;
  resolveSkill?: PlayerDetailsProps["resolveSkill"];
  state: GameState | null | undefined;
  onCellClick?: (pos: { x: number; y: number }) => void;
  onPlayerClick?: (playerId: string) => void;
  legalMoves?: { x: number; y: number }[];
  blockTargets?: { x: number; y: number }[];
  selectedPlayerId?: string | null;
  showDiceOverlay?: boolean;
  selectedForRepositioning?: string | null;
  onDragStart?: (e: React.DragEvent, playerId: string) => void;
  placedPlayers?: string[];
  boardContainerRef?: React.RefObject<HTMLDivElement>;
  isSetupPhase?: boolean;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  /** Called when the responsive cell size changes (for drop coordinate math) */
  onCellSizeChange?: (cellSize: number) => void;
  /** H.6 — roster slugs for team A / team B, used for per-team visual colors. */
  teamRosters?: {
    teamA?: string;
    teamB?: string;
  };
  /** H.6 — optional explicit color overrides per team. */
  teamColorOverrides?: {
    teamA?: TeamColors;
    teamB?: TeamColors;
  };
  /** H.7 — initial terrain skin (from match options). */
  initialTerrainSkin?: TerrainSkinId;
  /**
   * Optionnel : largeur max du board (utilisé sur la page replay pour
   * permettre un rendu pleine largeur dans un container scrollable).
   * Défaut : 600px (legacy compact embed).
   */
  boardMaxWidth?: string;
  /**
   * Overlay rendu absolument sur le Stage Pixi (mêmes dimensions). Sert
   * notamment aux annotations on-pitch du replay (flèches, halos block,
   * ligne pass). Le pass-through laisse PixiBoard gérer l'alignement.
   */
  overlay?: React.ReactNode;
}

export default function GameBoardWithDugouts({
  state,
  portraits,
  resolveSkill,
  onCellClick,
  onPlayerClick,
  legalMoves = [],
  blockTargets = [],
  selectedPlayerId,
  showDiceOverlay = true,
  selectedForRepositioning,
  onDragStart,
  placedPlayers = [],
  boardContainerRef,
  isSetupPhase = false,
  onDragOver,
  onDrop,
  onCellSizeChange,
  teamRosters,
  teamColorOverrides,
  initialTerrainSkin,
  boardMaxWidth,
  overlay,
}: GameBoardWithDugoutsProps) {
  const [showDugoutA, setShowDugoutA] = useState(false);
  const [zoomedBoard, setZoomedBoard] = useState(false);
  const [showDugoutB, setShowDugoutB] = useState(false);
  const [inspectedPlayerId, setInspectedPlayerId] = useState<string | null>(selectedPlayerId ?? null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  useEffect(() => {
    setInspectedPlayerId(selectedPlayerId ?? null);
    setDetailsOpen(false);
  }, [selectedPlayerId, state?.currentPlayer]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const viewportRef = boardContainerRef ?? scrollRef;
  const inspectedPlayer: Player | null = state?.players?.find(p => p.id === inspectedPlayerId) ?? null;
  const [showTackleZones, setShowTackleZones] = useState(false);
  const [showReachability, setShowReachability] = useState(false);
  const [showPassRange, setShowPassRange] = useState(false);
  const [terrainSkin, setTerrainSkin] = useState<TerrainSkinId>(initialTerrainSkin || "grass");

  // H.6 — merge per-side rosters from state + prop override.
  // Prop override wins per side; falls back to state.teamRosters; undefined triggers
  // the legacy red/blue fallback inside PixiBoard.
  const effectiveTeamRosters = useMemo(
    () => resolveTeamRostersFromState(state, teamRosters),
    [state, teamRosters],
  );

  const tackleZoneHeatmap = useMemo(
    () => (showTackleZones && state ? calculateTackleZoneHeatmap(state) : undefined),
    [showTackleZones, state],
  );

  const reachableCells = useMemo(
    () => (showReachability && state && selectedPlayerId ? getReachableCells(state, selectedPlayerId) : []),
    [showReachability, state, selectedPlayerId],
  );

  const passRangeBands = useMemo(() => {
    if (!showPassRange || !state || !selectedPlayerId) return [];
    const player = state.players?.find(p => p.id === selectedPlayerId);
    if (!player?.hasBall) return [];
    return getPassRangeBands(player.pos, state.width, state.height);
  }, [showPassRange, state, selectedPlayerId]);

  // Keyboard shortcuts for tactical overlays
  const toggleTackleZones = useCallback(() => setShowTackleZones((v) => !v), []);
  const toggleReachability = useCallback(() => setShowReachability((v) => !v), []);
  const togglePassRange = useCallback(() => setShowPassRange((v) => !v), []);
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Ignore if user is typing in an input/textarea
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "t" || e.key === "T") {
        toggleTackleZones();
      } else if (e.key === "r" || e.key === "R") {
        toggleReachability();
      } else if (e.key === "p" || e.key === "P") {
        togglePassRange();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleTackleZones, toggleReachability, togglePassRange]);

  useEffect(() => {
    // Zoom is a user action; center the scrollable pitch once, never on a scroll or turn update.
    const viewport = viewportRef.current;
    if (viewport) viewport.scrollLeft = zoomedBoard ? Math.max(0, (viewport.scrollWidth - viewport.clientWidth) / 2) : 0;
  }, [zoomedBoard, viewportRef]);

  if (!state) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] bg-gray-100">
        <div className="text-gray-600">Chargement du terrain...</div>
      </div>
    );
  }

  const card = inspectedPlayer && {
    player: inspectedPlayer, resolveSkill, ruleset: state.ruleset,
    roster: inspectedPlayer.team === "A" ? effectiveTeamRosters?.teamA : effectiveTeamRosters?.teamB,
    portrait: portraits?.[inspectedPlayer.id + ":" + inspectedPlayer.position],
  };
  const activation = inspectedPlayer && !isSetupPhase && state.gamePhase !== "ended" &&
    inspectedPlayer.pos.x >= 0 && inspectedPlayer.state !== "stunned"
    ? inspectedPlayer.team !== state.currentPlayer ? "En attente du tour de son équipe"
      : state.playerActions?.[inspectedPlayer.id]
        ? canPlayerContinueMoving(state, inspectedPlayer.id) ? "Activation en cours" : "Activation terminée"
        : undefined
    : undefined;

  const handlePlayerClick = (playerId: string) => {
    // Selecting a player must not summon a modal over legal moves.
    if (!isSetupPhase) {
      setInspectedPlayerId(playerId);
      setDetailsOpen(false);
    }
    onPlayerClick?.(playerId);
  };

  const dugoutA = (
    <TeamDugoutComponent
      dugout={state.dugouts?.teamA}
      allPlayers={state.players}
      placedPlayers={placedPlayers}
      onPlayerClick={handlePlayerClick}
      onDragStart={onDragStart}
      teamName={state.teamNames?.teamA}
      isSetupPhase={isSetupPhase}
    />
  );

  const dugoutB = (
    <TeamDugoutComponent
      dugout={state.dugouts?.teamB}
      allPlayers={state.players}
      placedPlayers={placedPlayers}
      onPlayerClick={handlePlayerClick}
      onDragStart={onDragStart}
      teamName={state.teamNames?.teamB}
      isSetupPhase={isSetupPhase}
    />
  );

  return (
    <div className="relative w-full min-w-0 max-w-full rounded-xl border border-stone-700 bg-[#332f27] shadow-md">
      {/* Mobile: dugout toggle buttons (hidden on desktop) */}
      <div className="lg:hidden flex gap-2 px-2 pt-2 pb-1">
        <button
          aria-expanded={showDugoutA}
          onClick={() => { setShowDugoutA(!showDugoutA); setShowDugoutB(false); }}
          className={`min-w-0 truncate flex-1 px-2 py-2 rounded-lg text-sm font-semibold transition-colors ${
            showDugoutA
              ? "bg-red-600 text-white"
              : "bg-red-100 text-red-800 border border-red-300"
          }`}
        >
          Banc · {state.teamNames?.teamA || "Equipe A"}
        </button>
        <button
          aria-expanded={showDugoutB}
          onClick={() => { setShowDugoutB(!showDugoutB); setShowDugoutA(false); }}
          className={`min-w-0 truncate flex-1 px-2 py-2 rounded-lg text-sm font-semibold transition-colors ${
            showDugoutB
              ? "bg-blue-600 text-white"
              : "bg-blue-100 text-blue-800 border border-blue-300"
          }`}
        >
          Banc · {state.teamNames?.teamB || "Equipe B"}
        </button>
      </div>

      {/* Mobile: collapsible dugout panels (hidden on desktop) */}
      {showDugoutA && (
        <div className="lg:hidden px-3 pb-2">{dugoutA}</div>
      )}
      {showDugoutB && (
        <div className="lg:hidden px-3 pb-2">{dugoutB}</div>
      )}

      {/* Tactical indicator toggle buttons */}
      {!isSetupPhase && <details className="text-center text-sm text-stone-100">
        <summary className="cursor-pointer py-2">Affichage du terrain</summary>
      <div className="flex justify-center gap-1.5 px-3 pb-1 flex-wrap">
        <button
          onClick={toggleTackleZones}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            showTackleZones
              ? "bg-purple-600 text-white"
              : "bg-purple-100 text-purple-800 border border-purple-300"
          }`}
          title="Toggle tackle zones (T)"
        >
          Zones de tacle
        </button>
        <button
          onClick={toggleReachability}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            showReachability
              ? "bg-cyan-600 text-white"
              : "bg-cyan-100 text-cyan-800 border border-cyan-300"
          }`}
          title="Toggle movement range (R)"
        >
          Déplacement
        </button>
        <button
          onClick={togglePassRange}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
            showPassRange
              ? "bg-amber-600 text-white"
              : "bg-amber-100 text-amber-800 border border-amber-300"
          }`}
          title="Toggle pass range bands (P)"
        >
          Passes
        </button>
        <select
          value={terrainSkin}
          onChange={(e) => setTerrainSkin(e.target.value as TerrainSkinId)}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-100 text-green-800 border border-green-300 cursor-pointer"
          title="Terrain skin"
        >
          {Object.values(TERRAIN_SKINS).map((skin) => (
            <option key={skin.id} value={skin.id}>
              {skin.name}
            </option>
          ))}
        </select>
      </div>

      </details>}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-2 py-2 text-stone-100">
        {!isSetupPhase && inspectedPlayer && (
          <button type="button" onClick={() => setDetailsOpen(true)}
            className="min-w-0 flex-1 truncate rounded-md bg-stone-700 px-2 py-2 text-left text-xs font-semibold"
            aria-label={`Fiche de ${inspectedPlayer.name} (#${inspectedPlayer.number})`}>
            #{inspectedPlayer.number} · {inspectedPlayer.name} · Fiche
          </button>
        )}
        {!boardMaxWidth && (
          <button type="button" aria-pressed={zoomedBoard} onClick={() => setZoomedBoard(value => !value)}
            className="ml-auto rounded-md border border-stone-400 bg-stone-100 px-3 py-2 text-xs font-semibold text-stone-900">
            {zoomedBoard ? "Vue complète" : "🔎 Agrandir le terrain"}
          </button>
        )}
      </div>
      {/* Main layout: desktop side-by-side, mobile board-only */}
      <div className="flex flex-col items-start gap-2 p-2 lg:flex-row lg:gap-3">
        {/* Dugout A - desktop only */}
        <div className="hidden lg:block lg:w-36 xl:w-48 shrink-0">{dugoutA}</div>

        {/* Board - single instance, always rendered */}
        <div
          data-testid="game-board"
          className="w-full min-w-0 lg:flex-1 overflow-x-auto touch-auto rounded-md bg-[#211f1a] px-2 py-2"
          ref={viewportRef}
          onDragOver={onDragOver}
          onDrop={onDrop}
        >
          <div style={zoomedBoard && !boardMaxWidth ? { minWidth: state.height * 60 } : undefined}>
          <PixiBoard
            showDiceOverlay={showDiceOverlay}
            state={state}
            cellSize={zoomedBoard && !boardMaxWidth ? 60 : 40}
            onCellClick={pos => {
              if (!isSetupPhase) {
                setInspectedPlayerId(null);
                setDetailsOpen(false);
              }
              onCellClick?.(pos);
            }}
            onPlayerClick={handlePlayerClick}
            legalMoves={legalMoves}
            blockTargets={blockTargets}
            selectedPlayerId={isSetupPhase || (selectedPlayerId && state.playerActions?.[selectedPlayerId] &&
              canPlayerContinueMoving(state, selectedPlayerId)) ? selectedPlayerId : inspectedPlayer?.id}
            inspectedPlayerId={inspectedPlayer?.id}
            onInspect={!isSetupPhase && inspectedPlayer ? () => setDetailsOpen(true) : undefined}
            selectedForRepositioning={selectedForRepositioning}
            onCellSizeChange={onCellSizeChange}
            tackleZoneHeatmap={tackleZoneHeatmap}
            showTackleZones={showTackleZones}
            reachableCells={reachableCells}
            showReachability={showReachability}
            passRangeBands={passRangeBands}
            showPassRange={showPassRange}
            teamRosters={effectiveTeamRosters}
            teamColorOverrides={teamColorOverrides}
            terrainSkin={terrainSkin}
            maxWidth={zoomedBoard && !boardMaxWidth ? '100%' : boardMaxWidth}
            overlay={overlay}
          />
          </div>
        </div>

        {/* Dugout B - desktop only */}
        <div className="hidden lg:block lg:w-36 xl:w-48 shrink-0">{dugoutB}</div>
      </div>

      {/* Player info bottom sheet (mobile) / floating panel (desktop) */}
      {card && detailsOpen && !isSetupPhase && (
        <>
          {/* Mobile: bottom sheet overlay */}
          <div className="lg:hidden fixed inset-0 z-[200]" onClick={() => setDetailsOpen(false)}>
            <div className="absolute inset-0 bg-black/30" />
            <div
              className="absolute bottom-0 left-0 right-0 max-h-[70vh] overflow-y-auto rounded-t-2xl bg-white shadow-2xl animate-in slide-in-from-bottom"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drag handle */}
              <div className="flex justify-center pt-3 pb-1">
                <div className="w-10 h-1 rounded-full bg-gray-300" />
              </div>
              <PlayerDetails
                {...card} activation={activation}
                onClose={() => setDetailsOpen(false)}
                variant="sidebar"
                usedStarPlayerRules={state.usedStarPlayerRules}
              />
            </div>
          </div>
          {/* Desktop: floating panel */}
          <div className="hidden lg:block">
            <PlayerDetails
              {...card} activation={activation}
              onClose={() => setDetailsOpen(false)}
              variant="floating"
              usedStarPlayerRules={state.usedStarPlayerRules}
            />
          </div>
        </>
      )}
    </div>
  );
}
