export const BADGE_RARITY_LABELS = {
  common: "Commun", rare: "Rare", epic: "Épique", legendary: "Légendaire",
} as const;
export type BadgeRarity = keyof typeof BADGE_RARITY_LABELS;
const ENGLISH_RARITY_LABELS: Record<BadgeRarity, string> = {
  common: "Common", rare: "Rare", epic: "Epic", legendary: "Legendary",
};
export function badgeRarityLabel(value?: string, language: "fr" | "en" = "fr"): string {
  const labels = language === "en" ? ENGLISH_RARITY_LABELS : BADGE_RARITY_LABELS;
  return labels[value as BadgeRarity] ?? labels.common;
}
export function badgeRarityClass(value?: string): string {
  switch (value) {
    case "rare": return "bg-blue-100 text-blue-900";
    case "epic": return "bg-purple-100 text-purple-900";
    case "legendary": return "bg-amber-100 text-amber-900";
    default: return "bg-gray-100 text-gray-800";
  }
}
