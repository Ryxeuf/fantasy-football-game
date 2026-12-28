import {
  calculateOffensiveAssists,
  calculateDefensiveAssists,
  calculateBlockDiceCount,
  getBlockDiceChooser,
  type ExtendedGameState,
  type Move,
} from "@bb/game-engine";

export function blockPreview(state: ExtendedGameState, move?: Move) {
  if (move?.type !== "BLOCK") return;
  const attacker = state.players.find((p) => p.id === move.playerId);
  const target = state.players.find((p) => p.id === move.targetId);
  if (!attacker || !target || attacker.team === target.team) return;
  if (
    attacker.pos.x < 0 ||
    target.pos.x < 0 ||
    Math.max(
      Math.abs(attacker.pos.x - target.pos.x),
      Math.abs(attacker.pos.y - target.pos.y),
    ) !== 1
  ) return;

  const offense = calculateOffensiveAssists(state, attacker, target);
  const defense = calculateDefensiveAssists(state, attacker, target);
  const attack = attacker.st + offense;
  const defend = target.st + defense;
  const dice = calculateBlockDiceCount(attack, defend);
  const chooser = getBlockDiceChooser(attack, defend);
  const result = dice === 1
    ? "1 dé"
    : dice + " dés · " + (chooser === "attacker" ? "Tu choisis" : "L’adversaire choisit");
  return `Force ${attacker.st} (+${offense}) contre ${target.st} (+${defense}) · ${result}`;
}
