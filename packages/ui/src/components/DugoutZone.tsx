/**
 * Composant pour afficher une zone de dugout
 */

import React from "react";
import { getDisplayName, type Player } from "@bb/game-engine";

interface ZoneDescriptor {
  type: string;
  name: string;
}

interface DugoutZoneProps {
  zone: ZoneDescriptor;
  players: Player[];
  teamColor: string;
  onPlayerClick?: (playerId: string) => void;
  onDragStart?: (e: React.DragEvent, playerId: string) => void;
  isSetupPhase?: boolean;
}

/** Extract initials from player name */
function getInitials(player: Player): string {
  if (!player.name) return String(player.number);
  const parts = player.name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return player.name.slice(0, 2).toUpperCase();
}

export default function DugoutZoneComponent({
  zone,
  players,
  teamColor,
  onPlayerClick,
  onDragStart,
  isSetupPhase = false,
}: DugoutZoneProps) {
  const zoneType = zone?.type || "zone";
  const zoneName =
    zone?.name || zoneType.charAt(0).toUpperCase() + zoneType.slice(1);

  return (
    <div
      className={`dugout-zone ${zoneType} p-1.5 border rounded-md bg-stone-900/30 ${teamColor === "red" ? "border-red-500/60" : "border-blue-500/60"}`}
    >
      <h4 className="mb-1 flex justify-between text-xs font-bold text-stone-100 capitalize">
        {zoneName}<span className="tabular-nums text-stone-300">{players.length}</span>
      </h4>
      <div className="flex flex-wrap gap-1.5">
        {players.map((player, index) => (
          <button
            type="button"
            key={`${player.id}-${zoneType}-${index}`}
            className={`player-token h-10 w-10 rounded-md flex flex-col items-center justify-center text-[10px] leading-none font-bold cursor-pointer border-2 shadow-md transition-transform active:scale-95 ${
              player.stunned
                ? "bg-gray-400 text-white border-gray-500"
                : teamColor === "red"
                  ? "bg-red-500 text-white border-red-600"
                  : "bg-blue-500 text-white border-blue-600"
            } ${player.hasBall ? "ring-2 ring-yellow-400 ring-offset-1" : ""}`}
            onClick={() => onPlayerClick?.(player.id)}
            draggable={
              zoneType === "reserve" && isSetupPhase
            }
            onDragStart={(e) => onDragStart?.(e, player.id)}
            title={`${player.name} (#${player.number}) - ${getDisplayName(player.position)}`}
            aria-label={`${player.name} (#${player.number}) - ${getDisplayName(player.position)}`}
          >
            <span className="text-xs">{getInitials(player)}</span>
            <span className="mt-1 text-[9px]">#{player.number}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
