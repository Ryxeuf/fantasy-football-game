"use client";

export const BADGE_ICON_GROUPS = [
  { label: "Distinctions", icons: [
    ["🏅", "Médaille"], ["🏆", "Trophée"], ["🥇", "Or"], ["🥈", "Argent"], ["🥉", "Bronze"],
    ["👑", "Couronne"], ["⭐", "Étoile"], ["🌟", "Étoile brillante"], ["🎖️", "Décoration"], ["💎", "Diamant"],
  ] },
  { label: "Terrain et compétition", icons: [
    ["🏈", "Ballon"], ["⚔️", "Combat"], ["🛡️", "Bouclier"], ["🎲", "Dés"], ["🎯", "Précision"],
    ["💪", "Force"], ["⚡", "Vitesse"], ["🔥", "Exploit"], ["💥", "Impact"], ["🦴", "Os"], ["💀", "Crâne"], ["🏟️", "Stade"],
  ] },
  { label: "Communauté et soutien", icons: [
    ["☕", "Café Ko-fi"], ["❤️", "Cœur"], ["🤝", "Solidarité"], ["🙌", "Encouragement"], ["🎁", "Cadeau"],
    ["🪙", "Pièce"], ["🏴‍☠️", "Pirate"], ["⚓", "Ancre"], ["🫶", "Soutien"], ["📣", "Ambassadeur"],
  ] },
  { label: "Ancienneté et progression", icons: [
    ["🚀", "Pionnier"], ["🌱", "Débutant"], ["🎓", "Diplôme"], ["📚", "Savoir"], ["🧠", "Stratégie"],
    ["🧭", "Exploration"], ["⏳", "Ancienneté"], ["🗝️", "Clé"], ["🔮", "Oracle"], ["🏰", "Légende"],
  ] },
  { label: "Créatures et événements", icons: [
    ["🐀", "Rat"], ["👹", "Ogre"], ["👺", "Gobelin"], ["🐉", "Dragon"], ["🧙", "Sorcier"],
    ["🐺", "Loup"], ["🦅", "Aigle"], ["🎃", "Halloween"], ["🎄", "Noël"], ["🎉", "Événement"],
  ] },
] as const;

const CUSTOM = "__custom__";
const knownIcons = new Set<string>(BADGE_ICON_GROUPS.flatMap<string>(group => group.icons.map(([icon]) => icon)));

export default function BadgeIconSelect({ value, onChange, disabled = false, className }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const custom = !knownIcons.has(value);
  return (
    <div className="space-y-2 min-w-0">
      <label className="block">
        Icône du badge
        <select className={className} value={custom ? CUSTOM : value} disabled={disabled}
          onChange={event => onChange(event.target.value === CUSTOM ? "" : event.target.value)}>
          {BADGE_ICON_GROUPS.map(group => <optgroup key={group.label} label={group.label}>
            {group.icons.map(([icon, label]) => <option key={icon} value={icon}>{icon} {label}</option>)}
          </optgroup>)}
          <option value={CUSTOM}>Icône personnalisée…</option>
        </select>
      </label>
      {custom && <label className="block text-sm">
        Emoji ou texte personnalisé
        <input className={className} required maxLength={16} disabled={disabled} value={value}
          placeholder="Ex. ✨" onChange={event => onChange(event.target.value)}/>
      </label>}
    </div>
  );
}
