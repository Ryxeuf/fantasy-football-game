import React from "react";
import type { Player } from "@bb/game-engine";
import { getPlayerStarRules, getDisplayName, getSkillBySlug, getTeamSpriteManifest, resolveTabletopMiniatureFrame, TABLETOP_MINIATURE_ROSTERS } from "@bb/game-engine";

export interface PlayerDetailsProps {
  portrait?: string;
  roster?: string;
  ruleset?: "season_2" | "season_3";
  resolveSkill?: (slug: string) => { name: string; description: string } | null;
  player: Player | null;
  activation?: string;
  onClose: () => void;
  variant?: "floating" | "sidebar";
  usedStarPlayerRules?: Record<string, boolean>;
}

export function playerCondition(player: Player) {
  switch (player.state) {
    case "knocked_out": return ["KO", "Au banc. Un jet de récupération permet de revenir en réserve entre les phases de jeu."];
    case "casualty": return ["Blessé", "Sorti du terrain après une blessure. Consultez le journal pour connaître les conséquences."];
    case "sent_off": return ["Expulsé", "Ce joueur ne peut plus participer au match."];
    case "stunned": return ["Sonné", "Zz · Face cachée, sans zone de tacle. Il ne peut pas agir. Après un tour complet de son équipe, il passe à terre."];
  }
  if (player.pos.x < 0) return ["En réserve", "Disponible pour le prochain placement."];
  if (player.stunned) return ["À terre", "↓ · Face visible, sans zone de tacle. Choisissez Mouvement pour le relever " +
    (player.skills.includes("jump-up") ? "gratuitement grâce à Rétablissement." : "en dépensant 3 PM, ou tous ses PM s’il en a moins.")];
  return ["Debout", "Les PM indiquent le mouvement restant. Une activation terminée ne peut pas reprendre ce tour."];
}

/** Extract initials from player name */
function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function Portrait({ player, roster, portrait }: { player: Player; roster?: string; portrait?: string }) {
  const [failed, setFailed] = React.useState<string>();
  const team = roster ?? TABLETOP_MINIATURE_ROSTERS.find(r => resolveTabletopMiniatureFrame(r, player.position));
  const manifest = getTeamSpriteManifest(team);
  const role = resolveTabletopMiniatureFrame(team, player.position);
  const frame = manifest && role && manifest.frames[role];
  if (portrait && failed !== portrait) {
    return <img className="h-full w-full rounded-full object-cover" alt={player.name}
      src={portrait} onError={() => setFailed(portrait)} />;
  }
  if (!frame || !manifest) return <>{getInitials(player.name)}</>;
  return <span role="img" aria-label={"Figurine de " + player.name} className="h-full w-full"
    style={{ backgroundImage: 'url("' + manifest.atlasUrl + '")', backgroundRepeat: "no-repeat",
      backgroundSize: "auto 100%", backgroundPosition: "-" + (frame.x / frame.w * 3.5) + "rem 0" }} />;
}

function readable(value: string) {
  const words = value.replace(/[_-]+/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export default function PlayerDetails({
  portrait, roster, ruleset, resolveSkill,
  player,
  activation,
  onClose,
  variant = "floating",
  usedStarPlayerRules,
}: PlayerDetailsProps) {
  const [expanded, setExpanded] = React.useState<string>();
  if (!player) return null;
  const [condition, help] = playerCondition(player);

  const teamBg = player.team === "A" ? "bg-red-500" : "bg-blue-500";
  const teamBgLight = player.team === "A" ? "bg-red-50 text-red-700" : "bg-blue-50 text-blue-700";

  const starRules = getPlayerStarRules(player, usedStarPlayerRules);
  const starRuleSlugs = new Set(starRules.map(r => r.slug));
  const regularSkills = player.skills.filter(s => !starRuleSlugs.has(s));

  return (
    <div
      className={
        variant === "floating"
          ? "fixed right-4 top-4 w-80 max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-xl p-5 z-[200]"
          : "w-full bg-white p-4 sm:p-5"
      }
    >
      {/* Header: avatar + name + close */}
      <div className="flex items-center gap-3 mb-4">
        {/* Avatar circle with initials */}
        <div className={`${teamBg} w-14 h-14 rounded-full flex items-center justify-center text-white font-bold text-lg flex-shrink-0`}>
          <Portrait player={player} portrait={portrait} roster={roster} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-base font-bold text-gray-900 truncate">
            {player.name}
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span>#{player.number}</span>
            <span className="text-gray-300">|</span>
            <span>{readable(getDisplayName(player.position || "", ruleset))}</span>
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-600 p-1 -mr-1"
          aria-label="Fermer"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Status badges row */}
      <div className="flex flex-wrap gap-2 mb-4">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${
          player.stunned ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"
        }`}>
          <span className={`w-1.5 h-1.5 rounded-full ${player.stunned ? "bg-red-500" : "bg-green-500"}`} />
          {condition}
        </span>
        {player.hasBall && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">
            <span className="w-1.5 h-1.5 rounded-full bg-yellow-500" />
            Ballon
          </span>
        )}
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${teamBgLight}`}>
          Equipe {player.team}
        </span>
      </div>

      {activation && <p className="mb-1 text-sm font-bold text-slate-900">{activation}</p>}
      <p className="mb-3 text-sm text-slate-700">{help}</p>
      {/* Stats grid - compact 3-column */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { label: "MA", value: player.ma, color: "text-blue-600", bg: "bg-blue-50", plus: false },
          { label: "ST", value: player.st, color: "text-red-600", bg: "bg-red-50", plus: false },
          { label: "AG", value: player.ag, color: "text-green-600", bg: "bg-green-50", plus: true },
          { label: "PA", value: player.pa, color: "text-purple-600", bg: "bg-purple-50", plus: true },
          { label: "AV", value: player.av, color: "text-yellow-600", bg: "bg-yellow-50", plus: true },
          { label: "PM", value: `${player.pm}/${player.ma}`, color: "text-teal-600", bg: "bg-teal-50", plus: false },
        ].map(({ label, value, color, bg, plus }) => (
          <div key={label} className={`${bg} rounded-lg p-2 text-center`}>
            <div className="text-[10px] text-gray-500 uppercase tracking-wider font-medium">{label}</div>
            {/* AG/PA/AV suffixés d'un "+" (notation BB des jets de dé). */}
            <div className={`text-lg font-bold ${color}`}>
              {plus && value != null ? `${value}+` : value}
            </div>
          </div>
        ))}
      </div>

      {/* Skills */}
      {regularSkills.length > 0 && (
        <div className="mb-3">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
            Compétences
          </div>
          <div className="flex flex-wrap gap-1.5">
            {regularSkills.map((skill, i) => {
              const slug = skill.trim().toLowerCase().replace(/_/g, "-");
              const entry = resolveSkill?.(slug);
              const local = getSkillBySlug(slug);
              const label = entry?.name ?? local?.nameFr ?? readable(skill);
              const description = entry?.description || local?.description;
              const id = player.id + ":" + i;
              return <React.Fragment key={id}>
                <button type="button" aria-expanded={expanded === id}
                  className="rounded-full border border-stone-300 bg-stone-100 px-3 py-2 text-sm text-slate-900 aria-expanded:bg-amber-200"
                  onClick={() => setExpanded(expanded === id ? undefined : id)}>
                  {label}
                </button>
                {expanded === id && <p className="basis-full whitespace-pre-line rounded-lg bg-amber-50 p-3 text-sm text-slate-800">
                  {description || "Description indisponible pour cette compétence."}
                </p>}
              </React.Fragment>;
            })}
          </div>
        </div>
      )}

      {/* Star Player Special Rules */}
      {starRules.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
            Règle spéciale
          </div>
          {starRules.map((rule) => (
            <div
              key={rule.slug}
              className={`rounded-lg p-3 border ${
                rule.isUsed
                  ? "bg-gray-50 border-gray-300"
                  : "bg-yellow-50 border-yellow-300"
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className={`text-sm font-bold ${
                  rule.isUsed ? "text-gray-500" : "text-yellow-800"
                }`}>
                  {rule.nameFr}
                </span>
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  rule.isUsed
                    ? "bg-gray-200 text-gray-600"
                    : "bg-green-100 text-green-700"
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${
                    rule.isUsed ? "bg-gray-400" : "bg-green-500"
                  }`} />
                  {rule.isUsed ? "Utilisée" : "Disponible"}
                </span>
              </div>
              <p className={`text-xs leading-relaxed ${
                rule.isUsed ? "text-gray-400" : "text-yellow-700"
              }`}>
                {rule.description}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
