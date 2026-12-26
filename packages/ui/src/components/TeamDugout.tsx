/**
 * Composant pour afficher le dugout complet d'une equipe
 */

import React from "react";
import { TeamDugout, Player } from "@bb/game-engine";
import DugoutZoneComponent from "./DugoutZone";

interface TeamDugoutProps {
  dugout: TeamDugout;
  allPlayers: Player[];
  placedPlayers?: string[];
  onPlayerClick?: (playerId: string) => void;
  onDragStart?: (e: React.DragEvent, playerId: string) => void;
  teamName?: string;
  isSetupPhase?: boolean;
}

export default function TeamDugoutComponent({
  dugout,
  allPlayers,
  placedPlayers = [],
  onPlayerClick,
  onDragStart,
  teamName,
  isSetupPhase = false,
}: TeamDugoutProps) {
  const safePlacedPlayers = placedPlayers || [];
  const reservePlayers = allPlayers?.filter(
    (p) => p.team === dugout?.teamId &&
           !safePlacedPlayers.includes(p.id) &&
           p.pos && p.pos.x === -1 && p.state !== "knocked_out" && p.state !== "casualty" && p.state !== "sent_off",
  ) || [];

  const badgeClasses =
    dugout?.teamId === "A"
      ? "inline-flex items-center gap-2 px-2 py-0.5 rounded-full bg-red-950 text-red-100 border border-red-500"
      : "inline-flex items-center gap-2 px-2 py-0.5 rounded-full bg-blue-950 text-blue-100 border border-blue-500";

  return (
    <div className="w-full space-y-1.5 rounded-lg border border-stone-500 bg-[#514839] p-2 shadow-inner">
      {/* En-tete equipe */}
      <div className="mb-1 text-sm font-semibold text-stone-100">
        <span className={`${badgeClasses} max-w-full break-words`}>
          <span
            className="w-2 h-2 rounded-full"
            style={{
              backgroundColor: dugout?.teamId === "A" ? "#dc2626" : "#2563eb",
            }}
          ></span>
          {teamName || (dugout?.teamId === "A" ? "Equipe A" : "Equipe B")}
        </span>
      </div>
      {/* Zone Reserve */}
      <DugoutZoneComponent
        zone={{ type: "reserve", name: "Reserve" }}
        players={reservePlayers}
        teamColor={dugout?.teamId === "A" ? "red" : "blue"}
        onPlayerClick={onPlayerClick}
        onDragStart={onDragStart}
        isSetupPhase={isSetupPhase}
      />

      {/* Autres zones */}
      <DugoutZoneComponent
        zone={{ type: "ko", name: "KO" }}
        players={allPlayers?.filter(
          (p) => (p.state === "knocked_out" || p.pos.x === -2) && p.team === dugout?.teamId,
        ) || []}
        teamColor={dugout?.teamId === "A" ? "red" : "blue"}
        onPlayerClick={onPlayerClick}
        onDragStart={onDragStart}
        isSetupPhase={isSetupPhase}
      />

      <DugoutZoneComponent
        zone={{ type: "stunned", name: "Sonnes" }}
        players={allPlayers?.filter(
          (p) => p.state === "stunned" && p.pos.x >= 0 && p.team === dugout?.teamId,
        ) || []}
        teamColor={dugout?.teamId === "A" ? "red" : "blue"}
        onPlayerClick={onPlayerClick}
        onDragStart={onDragStart}
        isSetupPhase={isSetupPhase}
      />

      {/* Casualty si besoin */}
      {dugout?.zones?.casualty && (
        <DugoutZoneComponent
          zone={{ type: "casualty", name: "Blesses" }}
          players={allPlayers?.filter(
            (p) => (p.state === "casualty" || p.pos.x === -3) && p.team === dugout?.teamId,
          ) || []}
          teamColor={dugout?.teamId === "A" ? "red" : "blue"}
          onPlayerClick={onPlayerClick}
          onDragStart={onDragStart}
          isSetupPhase={isSetupPhase}
        />
      )}
      {dugout?.zones?.sentOff && (
        <DugoutZoneComponent
          zone={{ type: "sent_off", name: "Expulsés" }}
          players={allPlayers?.filter(p => p.state === "sent_off" && p.team === dugout?.teamId) || []}
          teamColor={dugout?.teamId === "A" ? "red" : "blue"}
          onPlayerClick={onPlayerClick}
        />
      )}
    </div>
  );
}
