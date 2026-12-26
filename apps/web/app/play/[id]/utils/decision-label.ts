import {
  BLOCK_DIE_FACES,
  blockResultNameFr,
  type ExtendedGameState,
} from "@bb/game-engine";

const actions: Record<string, string> = {
  "reaction-trickster": "Utiliser Filou",
  "reaction-dump-off": "Passe rapide",
  "stand-firm": "Utiliser Stabilité",
  fend: "Utiliser Parade",
  "use-apothecary": "Utiliser l’apothicaire",
  "accept-reroll": "Relancer",
  follow: "Poursuivre",
  stay: "Rester sur place",
  "trickster-pick-up": "Ramasser le ballon",
};
export function decisionLabel(
  option: {
    id: string;
    kind: string;
    position?: { x: number; y: number };
    playerId?: string;
  },
  state: ExtendedGameState,
) {
  if (option.position)
    return "Case " + (option.position.x + 1) + ", " + (option.position.y + 1);
  if (option.playerId) {
    const player = state.players.find((p) => p.id === option.playerId);
    if (player) return "#" + player.number + " · " + player.name;
  }
  if (option.kind === "die") {
    const face = BLOCK_DIE_FACES.find((f) => f === option.id.split("/")[0]);
    if (face) return blockResultNameFr(face);
  }
  return (
    actions[option.id] ??
    (option.kind === "decline"
      ? "Refuser"
      : option.kind === "accept"
        ? "Accepter"
        : option.id)
  );
}
