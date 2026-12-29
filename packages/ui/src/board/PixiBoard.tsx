"use client";
import * as React from "react";
import { Stage, Container, Graphics, Text, Sprite } from "@pixi/react";
import type { Graphics as PixiGraphics } from "@pixi/graphics";
import { canPlayerContinueMoving, isTabletopMiniatureRoster, resolveTabletopMiniatureFrame } from "@bb/game-engine";
import type { GameState, Position, Player, TackleZoneHeatmap, ReachableCell, PassRangeBand } from "@bb/game-engine";
import {
  resolveTeamFillColor,
  resolveTeamOutlineColor,
  type TeamRostersMap,
  type TeamColorOverridesMap,
} from "./team-color-resolver";
import { useAnimatedPositions } from "./useAnimatedPositions";
import { useBlockEffects } from "./useBlockEffects";
import { useTouchdownEffects } from "./useTouchdownEffects";
import { useInjuryEffects } from "./useInjuryEffects";
import { useDiceEffects } from "./useDiceEffects";
import { useSpriteTextures } from "./useSpriteTextures";
import { resolvePlayerSpriteFrame } from "./sprite-frame-resolver";
import { resolveTeamSpriteManifest } from "./team-color-resolver";
import { getTerrainSkin, type TerrainSkinId } from "./terrain-skins";
import { isPitchTap, pitchCellAt, pitchEndzoneLabel } from "./pitch-layout";
import { drawTabletopPitch, drawTabletopBall } from "./tabletop-pitch";
import { getBoardCellSize, getHumanMiniatureFrame, getMiniatureNameplate, getMiniaturePose } from "./miniature-layout";
import { getBlockDisplayFace } from "./diceEffects";
import { useDiceSkin } from "../dice/DiceSkinContext";
import { Texture } from "@pixi/core";
import {
  DICE_FACE_OUTCOMES,
  OUTCOME_BY_BLOCK_RESULT,
  blockFaceSrc,
  hexColorToNumber,
  isSingleD6Roll,
} from "../dice/skins";

/** Extract up to 2 initials from a player's name (e.g. "Grim Ironjaw" -> "GI") */
function getInitials(player: Player): string {
  if (!player.name) return String(player.number);
  const parts = player.name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  // Single word: take first 2 letters
  return player.name.slice(0, 2).toUpperCase();
}


type Props = {
  replayPose?: { fall: Record<string, number>; impact?: Position; pulse: number };
  moving?: Position & {id:string};
  state: GameState;
  onCellClick?: (pos: Position) => void;
  onPlayerClick?: (playerId: string) => void;
  cellSize?: number;
  legalMoves?: Position[];
  blockTargets?: Position[];
  inspectedPlayerId?: string;
  selectedPlayerId?: string | null;
  showDiceOverlay?: boolean;
  onInspect?: () => void;
  selectedForRepositioning?: string | null;
  ref?: React.RefObject<HTMLDivElement>;
  /** Called when the responsive cell size changes (for drop coordinate math) */
  onCellSizeChange?: (cellSize: number) => void;
  /** Tackle zone heatmap data */
  tackleZoneHeatmap?: TackleZoneHeatmap;
  /** Whether to show the tackle zone overlay */
  showTackleZones?: boolean;
  /** Reachable cells for the selected player (movement range) */
  reachableCells?: ReachableCell[];
  /** Whether to show the movement range overlay */
  showReachability?: boolean;
  /** Pass range bands for the ball carrier */
  passRangeBands?: PassRangeBand[];
  /** Whether to show the pass range overlay */
  showPassRange?: boolean;
  /**
   * H.6 — optional per-team roster slugs used to look up team-specific
   * colors (and, in a later sub-task, sprite sheets). When omitted, players
   * fall back to the legacy red/blue team A/B palette.
   */
  teamRosters?: TeamRostersMap;
  /** H.6 — optional explicit color override per team (bypasses rosterSlug lookup). */
  teamColorOverrides?: TeamColorOverridesMap;
  /** H.7 — terrain skin variant (grass/ruins/snow). Defaults to grass. */
  terrainSkin?: TerrainSkinId;
  /**
   * Si fourni, override la largeur max du wrapper. Par défaut `max-w-[600px]`
   * (mode embedded compact). La page replay passe `"100%"` pour utiliser
   * toute la largeur disponible.
   */
  maxWidth?: string;
  /**
   * Slot pour overlay positionné absolument sur le Stage Pixi (mêmes
   * dimensions en pixels que le canvas). Utilisé par la page replay pour
   * afficher annotations on-pitch (flèches, halos block, ligne pass)
   * parfaitement alignées sur les cases du terrain.
   */
  overlay?: React.ReactNode;
};

export default function PixiBoard({
  state,
  moving,
  replayPose,
  onCellClick,
  onPlayerClick,
  cellSize = 40,
  legalMoves = [],
  blockTargets = [],
  selectedPlayerId,
  inspectedPlayerId,
  showDiceOverlay = true,
  onInspect,
  selectedForRepositioning,
  ref,
  onCellSizeChange,
  tackleZoneHeatmap,
  showTackleZones = false,
  reachableCells = [],
  showReachability = false,
  passRangeBands = [],
  showPassRange = false,
  teamRosters,
  teamColorOverrides,
  terrainSkin: terrainSkinId,
  maxWidth,
  overlay,
}: Props) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [responsiveCellSize, setResponsiveCellSize] = React.useState(cellSize);

  /* ── H.7 — Terrain skin ──────────────────────────────────────────── */
  const skin = getTerrainSkin(terrainSkinId);
  const effectiveColors = { ...state.teamColorOverrides, ...teamColorOverrides };

  /* ── Viewport: scale is explicit; the surrounding scroll area handles pan. ── */

  // Orientation verticale : largeur devient hauteur et vice versa
  const safeWidth = typeof state.width === "number" && !isNaN(state.width) ? state.width : 26;
  const safeHeight = typeof state.height === "number" && !isNaN(state.height) ? state.height : 15;

  // Width-only sizing: hiding the mobile address bar changes innerHeight
  // but must not resize the board or invalidate pointer/drop coordinates.
  React.useEffect(() => {
    function updateSize() {
      const containerWidth = containerRef.current?.clientWidth ?? 0;
      if (containerWidth > 0) setResponsiveCellSize(getBoardCellSize(containerWidth, safeHeight, cellSize));
    }
    updateSize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateSize);
    if (containerRef.current) observer?.observe(containerRef.current);
    window.addEventListener("resize", updateSize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateSize);
    };
  }, [cellSize, safeHeight]);
  const onCellSizeChangeRef = React.useRef(onCellSizeChange);
  onCellSizeChangeRef.current = onCellSizeChange;
  React.useEffect(() => {
    onCellSizeChangeRef.current?.(responsiveCellSize);
  }, [responsiveCellSize]);

  const cs = responsiveCellSize;
  const focus = onInspect && state.players?.find(p => p.id === (inspectedPlayerId ?? selectedPlayerId) && p.pos.x >= 0);
  const width = safeHeight * cs;
  const height = safeWidth * cs;

  /* ── Animation tweens ────────────────────────────────────────────── */
  const anim = useAnimatedPositions(replayPose ? [] : state.players ?? [], replayPose ? undefined : state.ball, moving?.id);
  const blockFx = useBlockEffects(replayPose ? [] : state.players ?? []);
  const tdFx = useTouchdownEffects(state.gameLog ?? [], safeWidth, safeHeight);
  const injuryFx = useInjuryEffects(replayPose ? [] : state.players ?? [], state.casualtyResults ?? {});
  const diceFx = useDiceEffects(showDiceOverlay ? state.gameLog ?? [] : []);
  // Dé animé dessiné dans le thème de dés du coach (dé original sinon).
  const diceSkin = useDiceSkin();
  const diceBodyColor = hexColorToNumber(diceSkin.palette.background);
  const diceSymbolColor = hexColorToNumber(diceSkin.palette.symbol);
  const diceAccentColor = hexColorToNumber(diceSkin.palette.accent);
  // Précharge les 5 faces de blocage du thème : sans quoi le premier blocage
  // d'un match défile sur des textures pas encore chargées.
  React.useEffect(() => {
    for (const outcome of DICE_FACE_OUTCOMES) {
      Texture.from(blockFaceSrc(diceSkin, outcome, 128));
    }
  }, [diceSkin]);

  /* ── H.6 sub-task 5/5: sprite textures ───────────────────────────── */
  const spriteTextures = useSpriteTextures(teamRosters);

  const paintPitch = React.useCallback((g: PixiGraphics) => {
    drawTabletopPitch(g, safeWidth, safeHeight, cs, skin);
  }, [safeWidth, safeHeight, cs, skin]);

  // Pointer-down alone is not a game action: a touch may start a scroll/pan.
  const touchStart = React.useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);
  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!event.isPrimary || event.button !== 0) { touchStart.current = null; return; }
    touchStart.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
  };
  const cancelTap = () => { touchStart.current = null; };
  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const start = touchStart.current;
    if (start && start.pointerId === event.pointerId && !isPitchTap(start, event)) cancelTap();
  };
  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const start = touchStart.current;
    cancelTap();
    if (!start || start.pointerId !== event.pointerId || !isPitchTap(start, event)) return;
    const rect = containerRef.current?.querySelector("canvas")?.getBoundingClientRect();
    if (!rect) return;
    const position = pitchCellAt(rect, event.clientX, event.clientY, safeWidth, safeHeight);
    if (!position) return;

    const playerAtPosition = state.players?.find(
      (p) => p.pos.x === position.x && p.pos.y === position.y,
    );
    if (playerAtPosition && onPlayerClick) onPlayerClick(playerAtPosition.id);
    else onCellClick?.(position);
  };

  return (
    <div
      ref={(el: HTMLDivElement | null) => {
        // Merge both refs
        (containerRef as any).current = el;
        if (ref && typeof ref === "object") (ref as any).current = el;
      }}
      className="w-full mx-auto relative [&_canvas]:mx-auto [&_canvas]:block [&_canvas]:!touch-auto [&_canvas]:rounded-sm [&_canvas]:shadow-[0_0_0_2px_#bfa676,0_0_0_5px_#37352c,0_8px_12px_#0008]"
      style={maxWidth ? { maxWidth } : { maxWidth: "600px" }}
      data-moving-player={moving?.id}
      data-moving-cell={moving && [moving.x,moving.y].join(",")}
      onContextMenu={(e: React.MouseEvent) => e.preventDefault()}
    >
      <Stage
        width={width}
        height={height}
        options={{ backgroundColor: skin.fieldColor }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelTap}
        onPointerLeave={cancelTap}
      >
        <Container>
          <Graphics draw={paintPitch} />
          {([[state.teamNames?.teamA, cs / 2], [state.teamNames?.teamB, height - cs / 2]] as const).map(([name, y]) => (
            <Text key={y} x={width / 2} y={y} text={pitchEndzoneLabel(name, safeHeight)} anchor={{ x: 0.5, y: 0.5 }}
              alpha={0.78} style={{ fill: 0xfff2d8, fontFamily: "Arial", fontWeight: "bold", fontSize: Math.max(4, cs * .48), letterSpacing: cs * .045, stroke: 0x251e15, strokeThickness: Math.max(.5, cs * .025) } as any} />
          ))}

          {/* Tackle zone heatmap overlay */}
          {showTackleZones && tackleZoneHeatmap && (
            <Graphics
              draw={(g: PixiGraphics) => {
                g.clear();
                const hm = tackleZoneHeatmap;
                for (let x = 0; x < hm.width; x++) {
                  for (let y = 0; y < hm.height; y++) {
                    const cell = hm.cells[x][y];
                    if (cell.teamA === 0 && cell.teamB === 0) continue;

                    let color: number;
                    let intensity: number;
                    if (cell.contested) {
                      // Purple for contested zones
                      color = 0x9933ff;
                      intensity = Math.max(cell.teamA, cell.teamB);
                    } else if (cell.teamA > 0) {
                      // Red for team A
                      color = 0xff3333;
                      intensity = cell.teamA;
                    } else {
                      // Blue for team B
                      color = 0x3366ff;
                      intensity = cell.teamB;
                    }

                    const alpha = Math.min(0.7, intensity * 0.15);
                    g.beginFill(color, alpha);
                    g.drawRect(y * cs, x * cs, cs, cs);
                    g.endFill();
                  }
                }
              }}
            />
          )}

          {/* Movement range overlay (reachability) */}
          {showReachability && reachableCells.length > 0 && (
            <Graphics
              draw={(g: PixiGraphics) => {
                g.clear();
                // Find max cost to normalize alpha
                let maxCost = 1;
                for (const cell of reachableCells) {
                  if (cell.cost > maxCost) maxCost = cell.cost;
                }
                for (const cell of reachableCells) {
                  // Cyan for normal, yellow for GFI cells
                  const color = cell.needsGfi ? 0xffaa00 : 0x00ccff;
                  // Alpha fades with distance (closer = brighter)
                  const alpha = 0.15 + 0.25 * (1 - cell.cost / (maxCost + 1));
                  g.beginFill(color, alpha);
                  g.drawRect(cell.pos.y * cs, cell.pos.x * cs, cs, cs);
                  g.endFill();
                }
              }}
            />
          )}

          {/* Pass range bands overlay */}
          {showPassRange && passRangeBands.length > 0 && (
            <Graphics
              draw={(g: PixiGraphics) => {
                g.clear();
                const bandColors: Record<string, { color: number; alpha: number }> = {
                  quick: { color: 0x00cc44, alpha: 0.18 },
                  short: { color: 0xffcc00, alpha: 0.14 },
                  long: { color: 0xff6600, alpha: 0.12 },
                  bomb: { color: 0xff2222, alpha: 0.10 },
                };
                for (const band of passRangeBands) {
                  const style = bandColors[band.range];
                  if (!style) continue;
                  g.beginFill(style.color, style.alpha);
                  for (const pos of band.positions) {
                    g.drawRect(pos.y * cs, pos.x * cs, cs, cs);
                  }
                  g.endFill();
                  // Draw subtle border lines between bands
                  g.lineStyle(1, style.color, style.alpha * 1.5);
                  for (const pos of band.positions) {
                    g.drawRect(pos.y * cs, pos.x * cs, cs, cs);
                  }
                }
              }}
            />
          )}

          {/* Mouvements legaux */}
          <Graphics
            draw={(g: PixiGraphics) => {
              g.clear();
              g.lineStyle(2, 0x00ff00, 1);
              g.beginFill(0x00ff00, 0.3);
              legalMoves.forEach((move) => {
                g.drawRect(move.y * cs, move.x * cs, cs, cs);
              });
              g.endFill();
            }}
          />

          {/* Cibles de blocage */}
          <Graphics
            draw={(g: PixiGraphics) => {
              g.clear();
              g.lineStyle(2, 0xff0000, 1);
              g.beginFill(0xff0000, 0.25);
              blockTargets.forEach((pos) => {
                g.drawRect(pos.y * cs, pos.x * cs, cs, cs);
              });
              g.endFill();
            }}
          />

          {/* Joueurs */}
          {state.players?.map((player) => {
            const isSelected = player.id === selectedPlayerId;
            const isSelectedForRepositioning = player.id === selectedForRepositioning;
            const isCurrentTeam = player.team === state.currentPlayer;
            const done = isCurrentTeam && !!state.playerActions?.[player.id] &&
              !canPlayerContinueMoving(state, player.id);
            const initials = getInitials(player);
            // Use animated position if available, else actual position
            const animPos = moving?.id === player.id ? moving : anim.players[player.id];
            const posX = animPos ? animPos.x : player.pos.x;
            const posY = animPos ? animPos.y : player.pos.y;

            // Block effect overlay (shake + flash)
            const fx = blockFx.overlays[player.id];
            const shakeX = fx ? fx.shakeX : 0;
            const shakeY = fx ? fx.shakeY : 0;

            // H.6 sub-task 5/5: sprite vs circle rendering decision
            const manifest = resolveTeamSpriteManifest(player, teamRosters);
            const rosterSlug =
              player.team === "A" ? teamRosters?.teamA : teamRosters?.teamB;
            const frameTextures =
              rosterSlug && manifest ? spriteTextures[rosterSlug] : undefined;
            const isTabletop = isTabletopMiniatureRoster(rosterSlug);
            const spriteFrame = isTabletop
              ? resolveTabletopMiniatureFrame(rosterSlug, player.position ?? "") ?? (rosterSlug === "human" ? getHumanMiniatureFrame(player.position ?? "") : undefined)
              : manifest ? resolvePlayerSpriteFrame(player, manifest) : undefined;
            const spriteTexture = spriteFrame ? frameTextures?.[spriteFrame] ?? (!isTabletop ? frameTextures?.idle : undefined) : undefined;
            const useSpritePath = !!spriteTexture;
            const layered = !!manifest?.primaryMaskUrl;
            const nameplate = getMiniatureNameplate(player.name ?? "", cs);
            const pose = isTabletop && useSpritePath ? getMiniaturePose(player) : "standing";
            const grounded = pose !== "standing";
            const jerseyPlayer = grounded ? { ...player, stunned: false } : player;

            const resolvedPlayerColor = resolveTeamFillColor(
              jerseyPlayer,
              teamRosters,
              effectiveColors,
            );
            const resolvedOutlineColor = resolveTeamOutlineColor(
              jerseyPlayer,
              teamRosters,
              effectiveColors,
            );

            // A mirror match must remain distinguishable even without custom jerseys.
            const mirrorAway = isTabletop && player.team === "B" && teamRosters?.teamA === rosterSlug && !effectiveColors.teamB && !jerseyPlayer.stunned;
            const playerColor = mirrorAway ? 0x8c2639 : resolvedPlayerColor;
            const outlineColor = mirrorAway ? 0xe9ddd0 : resolvedOutlineColor;

            return (
              <React.Fragment key={player.id}>
                {/* A neutral miniature and independent fabric/armor layers. */}
                {useSpritePath && spriteTexture && (
                  <Container x={posY * cs + shakeX} y={posX * cs + shakeY}>
                    <Container
                      x={cs / 2} y={grounded ? cs * .37 : cs / 2}
                      pivot={{ x: cs / 2, y: cs / 2 }}
                      rotation={(replayPose?.fall[player.id] ?? 1) * (pose === "prone" ? Math.PI / 2 : pose === "stunned" ? -Math.PI / 2 : 0)}
                      scale={{ x: grounded ? .72 : 1, y: grounded ? .72 : 1 }}
                      alpha={pose === "stunned" ? .68 : 1}
                    >
                    <Sprite texture={spriteTexture} x={0} y={grounded ? 0 : -cs * .08} width={cs} height={cs} tint={layered ? 0xffffff : manifest?.tint ?? playerColor} />
                    {spriteFrame && frameTextures?.["primary:" + spriteFrame] && (
                      <Sprite texture={frameTextures["primary:" + spriteFrame]} x={0} y={grounded ? 0 : -cs * .08} width={cs} height={cs} tint={playerColor} />
                    )}
                    {spriteFrame && frameTextures?.["secondary:" + spriteFrame] && (
                      <Sprite texture={frameTextures["secondary:" + spriteFrame]} x={0} y={grounded ? 0 : -cs * .08} width={cs} height={cs} tint={outlineColor} />
                    )}
                    </Container>
                  </Container>
                )}

                {/* Player body (circle fallback) + selection/state overlays */}
                <Graphics
                  draw={(g: PixiGraphics) => {
                    g.clear();
                    const x = posY * cs + cs / 2 + shakeX;
                    const y = posX * cs + cs / 2 + shakeY;
                    const radius = Math.max(1, cs / 2 - 2);

                    // Circle fill: only when not using a sprite
                    if (!useSpritePath || !spriteTexture) {
                      g.beginFill(playerColor);
                      g.drawCircle(x, y, radius);
                      g.endFill();
                    }

                    if (isSelected) {
                      g.lineStyle(Math.max(3, cs * .14), 0x412800, 1);
                      g.drawRoundedRect(x - cs * .49, y - cs * .49, cs * .98, cs * .98, cs * .13);
                      g.lineStyle(Math.max(2, cs * .09), 0xffda28, 1);
                      g.drawRoundedRect(x - cs * .47, y - cs * .47, cs * .94, cs * .94, cs * .13);
                    } else if (isSelectedForRepositioning) {
                      g.lineStyle(Math.max(1.5, cs * .07), 0xff9f43, 1);
                      g.drawRoundedRect(x - cs * .47, y - cs * .47, cs * .94, cs * .94, cs * .13);
                    } else if (!useSpritePath) {
                      // H.6 sub-task 3/5: outline uses the per-roster secondary
                      // color so teams are distinguished beyond the jersey fill.
                      g.lineStyle(2, outlineColor, 0.9);
                      g.drawCircle(x, y, radius);
                    }

                    if (!done && isCurrentTeam && !isSelected && !isSelectedForRepositioning) {
                      g.lineStyle(Math.max(.8, cs * .035), 0xa2eaa5, .85);
                      if (useSpritePath) {
                        // Side rail stays visible above the cartouche even at fit-to-screen size.
                        g.moveTo(x - cs * .44, y - cs * .20);
                        g.lineTo(x - cs * .44, y + cs * .18);
                      } else g.drawCircle(x, y, radius + 1);
                    }

                    if (done) {
                      g.lineStyle(0);
                      g.beginFill(0x111827, .52);
                      g.drawRoundedRect(x-cs*.45, y-cs*.45, cs*.9, cs*.9, cs*.12);
                      g.endFill();
                      g.lineStyle(Math.max(2, cs*.065), 0xffffff, 1);
                      g.moveTo(x-cs*.4, y-cs*.27);
                      g.lineTo(x-cs*.30, y-cs*.16);
                      g.lineTo(x-cs*.11, y-cs*.39);
                    }
                    if (player.hasBall) drawTabletopBall(g, x - cs * .30, y + cs * .05, cs, true);

                    // Block impact flash ring
                    if (fx && fx.flashAlpha > 0) {
                      g.lineStyle(3, fx.flashColor, fx.flashAlpha);
                      g.drawCircle(x, y, radius + 4);
                      g.beginFill(fx.flashColor, fx.flashAlpha * 0.3);
                      g.drawCircle(x, y, radius);
                      g.endFill();
                    }
                  }}
                />

                {/* The plate is runtime text, never baked into the image. */}
                {useSpritePath ? (
                  <Container x={posY * cs + shakeX} y={posX * cs + shakeY}>
                    <Graphics draw={(g: PixiGraphics) => {
                      g.clear();
                      g.beginFill(0x171b1e, 0.98);
                      g.lineStyle(Math.max(0.6, cs * .035), player.team === "A" ? 0xf28b82 : 0x8bc4ff);
                      g.drawRoundedRect(cs * .04, cs * .72, cs * .92, cs * .27, cs * .04);
                      g.endFill();
                    }} />
                    {cs >= 44 ? <>
                      <Text x={cs / 2} y={cs * .79} anchor={{ x: 0.5, y: 0.5 }} text={String(player.number)}
                        style={{ fill: 0xffffff, fontFamily: "Arial", fontSize: Math.min(12, cs * .15), fontWeight: "bold" } as any} />
                      <Text x={cs / 2} y={cs * .91} anchor={{ x: 0.5, y: 0.5 }} text={nameplate}
                        style={{ fill: 0xf3ecd4, fontFamily: "Arial", fontSize: Math.min(11, cs * .15), fontWeight: "bold" } as any} />
                    </> : (
                      <Text x={cs / 2} y={cs * .855} anchor={{ x: 0.5, y: 0.5 }}
                        text={`${player.number} ${getMiniatureNameplate(player.name ?? "", Math.max(8, cs - 13))}`}
                        style={{ fill: 0xf3ecd4, fontFamily: "Arial", fontSize: Math.max(5, Math.min(8, cs * .19)), fontWeight: "bold" } as any} />
                    )}
                  </Container>
                ) : (
                <Text
                  x={posY * cs + cs / 2 + shakeX}
                  y={posX * cs + cs / 2 + shakeY}
                  text={initials}
                  anchor={{ x: 0.5, y: 0.5 }}
                  style={
                    {
                      align: "center",
                      fill: player.stunned ? 0x333333 : 0xffffff,
                      fontFamily: "Arial",
                      fontSize: Math.max(9, cs * 0.32),
                      fontWeight: "bold",
                      stroke: player.stunned ? 0xcccccc : 0x000000,
                      strokeThickness: Math.max(1, cs * 0.06),
                      letterSpacing: 0,
                    } as any
                  }
                />

                )}

                {/* Badge PM (points de mouvement) */}
                <Graphics
                  draw={(g: PixiGraphics) => {
                    g.clear();
                    const r = cs * 0.2;
                    const bx = posY * cs + cs - r + shakeX;
                    const by = posX * cs + r + shakeY;
                    g.beginFill(
                      pose === "stunned" ? 0xffc857 : player.stunned ? 0xeeeeee : 0x111111,
                      0.85,
                    );
                    g.drawCircle(bx, by, r);
                    g.endFill();
                  }}
                />
                <Text
                  x={posY * cs + cs - cs * 0.2 + shakeX}
                  y={posX * cs + cs * 0.2 + shakeY}
                  text={pose === "stunned" ? "Zz" : pose === "prone" ? "↓" : String(player.pm)}
                  anchor={{ x: 0.5, y: 0.5 }}
                  style={
                    {
                      fill: player.stunned ? 0x333333 : 0xffffff,
                      fontSize: Math.max(8, cs * 0.22),
                      fontFamily: "Arial",
                      fontWeight: "bold",
                    } as any
                  }
                />
              </React.Fragment>
            );
          })}

          {replayPose?.impact && replayPose.pulse > 0 && (
            <Graphics draw={(g: PixiGraphics) => {
              const { impact, pulse } = replayPose;
              g.clear();
              if (!impact) return;
              g.lineStyle(cs * .08, 0xffd66b, pulse);
              g.drawCircle((impact.y + .5) * cs, (impact.x + .5) * cs, cs * (.45 + .32 * pulse));
            }} />
          )}
          {/* Loose ball only. A carrier has its own moving leather-ball marker. */}
          {state.ball && !state.players?.some(player => player.hasBall) && (
            <Graphics
              draw={(g: PixiGraphics) => {
                g.clear();
                const ballPos = anim.ball ?? state.ball!;
                drawTabletopBall(g, ballPos.y * cs + cs / 2, ballPos.x * cs + cs / 2, cs, false);
              }}
            />
          )}

          {/* Touchdown flash + particles */}
          {tdFx.overlay && (
            <>
              {/* Endzone flash overlay */}
              <Graphics
                draw={(g: PixiGraphics) => {
                  g.clear();
                  const alpha = tdFx.overlay!.flashAlpha;
                  if (alpha <= 0) return;
                  const flashColor = tdFx.overlay!.scoringTeam === "A" ? 0xffd700 : 0xffd700;
                  // Flash the scoring endzone
                  if (tdFx.overlay!.scoringTeam === "A") {
                    // Team A endzone is at the bottom (y = height - cs)
                    g.beginFill(flashColor, alpha);
                    g.drawRect(0, height - cs, width, cs);
                    g.endFill();
                  } else {
                    // Team B endzone is at the top (y = 0)
                    g.beginFill(flashColor, alpha);
                    g.drawRect(0, 0, width, cs);
                    g.endFill();
                  }
                  // Also flash the full board very subtly
                  g.beginFill(flashColor, alpha * 0.15);
                  g.drawRect(0, 0, width, height);
                  g.endFill();
                }}
              />
              {/* Particles */}
              <Graphics
                draw={(g: PixiGraphics) => {
                  g.clear();
                  for (const p of tdFx.overlay!.particles) {
                    if (p.alpha <= 0) continue;
                    const px = p.y * cs + cs / 2;
                    const py = p.x * cs + cs / 2;
                    g.beginFill(p.color, p.alpha);
                    g.drawCircle(px, py, p.size);
                    g.endFill();
                  }
                }}
              />
            </>
          )}

          {/* Injury icons (KO / casualty / dead) */}
          {injuryFx.icons.map((icon) => (
            <React.Fragment key={`injury-${icon.playerId}`}>
              {/* Icon background circle */}
              <Graphics
                draw={(g: PixiGraphics) => {
                  g.clear();
                  if (icon.alpha <= 0) return;
                  const x = icon.posY * cs + cs / 2;
                  const y = icon.posX * cs + cs / 2 + icon.offsetY * cs;
                  const radius = cs * 0.35;
                  g.beginFill(0x000000, icon.alpha * 0.6);
                  g.drawCircle(x, y, radius);
                  g.endFill();
                  g.lineStyle(2, icon.color, icon.alpha);
                  g.drawCircle(x, y, radius);
                }}
              />
              {/* Icon label text */}
              <Text
                x={icon.posY * cs + cs / 2}
                y={icon.posX * cs + cs / 2 + icon.offsetY * cs}
                text={icon.label}
                anchor={{ x: 0.5, y: 0.5 }}
                alpha={icon.alpha}
                style={
                  {
                    align: "center",
                    fill: icon.color,
                    fontFamily: "Arial",
                    fontSize: icon.iconType === "ko" ? Math.max(10, cs * 0.35) : Math.max(12, cs * 0.45),
                    fontWeight: "bold",
                    stroke: 0x000000,
                    strokeThickness: Math.max(2, cs * 0.08),
                  } as any
                }
              />
            </React.Fragment>
          ))}

          {/* Animated dice overlay */}
          {diceFx.dice.map((die, idx) => {
            if (die.alpha <= 0) return null;
            const dieSize = Math.max(28, cs * 1.4);
            const dieX = width / 2 - dieSize / 2 + idx * (dieSize + 8);
            const dieY = cs * 1.5;
            const cornerRadius = dieSize * 0.15;
            const pipRadius = dieSize * 0.08;
            const borderColor = die.success === true ? 0x00cc44 : die.success === false ? 0xff3333 : diceAccentColor;
            const v = die.displayValue;
            // Face du Dé de Blocage : l'image du thème (défile pendant le roulé).
            const blockFace = die.blockResult
              ? getBlockDisplayFace(die.blockResult, v, die.isTumbling)
              : null;

            return (
              <React.Fragment key={`dice-${idx}`}>
                {/* Die body: rounded rectangle with shadow */}
                <Graphics
                  draw={(g: PixiGraphics) => {
                    g.clear();
                    // Shadow
                    g.beginFill(0x000000, die.alpha * 0.3);
                    g.drawRoundedRect(dieX + 2, dieY + 2, dieSize, dieSize, cornerRadius);
                    g.endFill();
                    // Die body (fond du thème) — aussi sous une face de blocage,
                    // qui le recouvre une fois sa texture chargée.
                    g.beginFill(diceBodyColor, die.alpha);
                    g.drawRoundedRect(dieX, dieY, dieSize, dieSize, cornerRadius);
                    g.endFill();
                    // Border (success = green, fail = red, neutral = liseré du thème)
                    g.lineStyle(2, borderColor, die.alpha);
                    g.drawRoundedRect(dieX, dieY, dieSize, dieSize, cornerRadius);
                    if (blockFace) return;
                    // Total de 2D6 (cible > 6+, ou valeur > 6) : écrit, pas pointé.
                    if (!isSingleD6Roll(v, die.targetNumber)) return;

                    // Draw pips based on display value
                    g.lineStyle(0);
                    g.beginFill(diceSymbolColor, die.alpha);
                    const cx = dieX + dieSize / 2;
                    const cy = dieY + dieSize / 2;
                    const off = dieSize * 0.25; // offset from center for pip placement

                    // Center pip (1, 3, 5)
                    if (v === 1 || v === 3 || v === 5) {
                      g.drawCircle(cx, cy, pipRadius);
                    }
                    // Top-left + bottom-right (2, 3, 4, 5, 6)
                    if (v >= 2) {
                      g.drawCircle(cx - off, cy - off, pipRadius);
                      g.drawCircle(cx + off, cy + off, pipRadius);
                    }
                    // Top-right + bottom-left (4, 5, 6)
                    if (v >= 4) {
                      g.drawCircle(cx + off, cy - off, pipRadius);
                      g.drawCircle(cx - off, cy + off, pipRadius);
                    }
                    // Middle-left + middle-right (6)
                    if (v === 6) {
                      g.drawCircle(cx - off, cy, pipRadius);
                      g.drawCircle(cx + off, cy, pipRadius);
                    }

                    g.endFill();
                  }}
                />
                {blockFace && (
                  <Sprite
                    image={blockFaceSrc(diceSkin, OUTCOME_BY_BLOCK_RESULT[blockFace], 128)}
                    x={dieX}
                    y={dieY}
                    width={dieSize}
                    height={dieSize}
                    alpha={die.alpha}
                  />
                )}
                {!blockFace && !isSingleD6Roll(v, die.targetNumber) && (
                  <Text
                    x={dieX + dieSize / 2}
                    y={dieY + dieSize / 2}
                    text={String(v)}
                    anchor={{ x: 0.5, y: 0.5 }}
                    alpha={die.alpha}
                    style={
                      {
                        align: "center",
                        fill: diceSymbolColor,
                        fontFamily: "Arial",
                        fontSize: Math.max(12, dieSize * 0.5),
                        fontWeight: "bold",
                      } as any
                    }
                  />
                )}
                {/* Roll description text below die */}
                {!die.isTumbling && (
                  <Text
                    x={dieX + dieSize / 2}
                    y={dieY + dieSize + 6}
                    text={die.message.length > 30 ? die.message.slice(0, 30) + "..." : die.message}
                    anchor={{ x: 0.5, y: 0 }}
                    alpha={die.alpha}
                    style={
                      {
                        align: "center",
                        fill: borderColor,
                        fontFamily: "Arial",
                        fontSize: Math.max(8, cs * 0.28),
                        fontWeight: "bold",
                        stroke: 0x000000,
                        strokeThickness: Math.max(2, cs * 0.08),
                      } as any
                    }
                  />
                )}
              </React.Fragment>
            );
          })}
        </Container>
      </Stage>

      {focus && focus.id !== moving?.id && (
        <button type="button" onClick={onInspect}
          aria-label={"Ouvrir la fiche de " + focus.name}
          className="absolute z-10 rounded-full border-2 border-amber-200 bg-slate-950 px-3 py-2 text-xs font-bold text-amber-200 shadow-lg"
          style={{
            left: "calc(50% + " + ((focus.pos.y + .5) * cs - width / 2) + "px)",
            top: (focus.pos.x < 5 ? focus.pos.x + 2 : focus.pos.x - 1) * cs,
            transform: "translate(" + (focus.pos.y < 3 ? "-10%" : focus.pos.y >= safeHeight - 3 ? "-90%" : "-50%") +
              ", " + (focus.pos.x < 5 ? "0" : "-100%") + ")",
          }}>#{focus.number} · Fiche</button>
      )}

      {overlay ? (
        <div
          className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2"
          style={{ width, height }}
          data-testid="pixi-board-overlay"
        >
          {overlay}
        </div>
      ) : null}
    </div>
  );
}
