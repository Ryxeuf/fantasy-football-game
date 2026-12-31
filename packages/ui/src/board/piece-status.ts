import {
  canPlayerContinueMoving,
  type GameState,
  type Player,
} from "@bb/game-engine";
import { getMiniaturePose } from "./miniature-layout";
import { resolveTeamFillColor } from "./team-color-resolver";

export function pieceStatus(state: GameState, player: Player) {
  const pose = getMiniaturePose(player);
  const current =
    state.gamePhase === "playing" && state.currentPlayer === player.team;
  const done =
    current &&
    !!state.playerActions?.[player.id] &&
    !canPlayerContinueMoving(state, player.id);
  const available = current && !done && pose !== "stunned";
  const mark =
    pose === "stunned" ? "Zz" : pose === "prone" ? "↓" : done ? "✓" : "";
  const description =
    pose === "stunned"
      ? "Sonné"
      : pose === "prone"
        ? "À terre"
        : done
          ? "Déjà activé"
          : available
            ? "Disponible"
            : "";
  return { pose, done, available, mark, description };
}

export function tokenColor(state: GameState, player: Player) {
  const color = resolveTeamFillColor(
    { team: player.team },
    state.teamRosters,
    state.teamColorOverrides,
  );
  return "#" + color.toString(16).padStart(6, "0");
}
