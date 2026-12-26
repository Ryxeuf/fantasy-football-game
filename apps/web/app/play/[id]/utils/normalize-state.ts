/**
 * Normalise un etat de jeu recu du serveur en garantissant la presence
 * des champs optionnels et des dimensions par defaut. Retourne un nouvel
 * objet (immutable, pas de mutation in-place).
 *
 * Extrait de `play/[id]/page.tsx` dans le cadre du refactor S26.0a.
 */

import {
  computeLegalSetupPositions,
  type ExtendedGameState,
} from "@bb/game-engine";

export function normalizeState(state: any): ExtendedGameState {
  if (!state) return state;
  return {
    ...state,
    ...(state.preMatch?.phase === "setup" &&
    ["A", "B"].includes(state.preMatch.currentCoach)
      ? {
          preMatch: {
            ...state.preMatch,
            placedPlayers: state.preMatch.placedPlayers ?? [],
            legalSetupPositions:
              state.preMatch.legalSetupPositions ??
              computeLegalSetupPositions(
                state.preMatch.currentCoach,
                state.height ?? 15,
              ),
          },
        }
      : {}),
    teamNames: {
      teamA: state.teamNames?.teamA ?? "Équipe A",
      teamB: state.teamNames?.teamB ?? "Équipe B",
    },
    score: { teamA: state.score?.teamA ?? 0, teamB: state.score?.teamB ?? 0 },
    players:
      state.players?.map((p: { skills?: unknown }) =>
        Array.isArray(p.skills)
          ? p
          : {
              ...p,
              skills:
                typeof p.skills === "string"
                  ? p.skills
                      .split(",")
                      .map((skill) => skill.trim())
                      .filter(Boolean)
                  : [],
            },
      ) ?? [],
    playerActions: state.playerActions ?? {},
    teamBlitzCount: state.teamBlitzCount ?? {},
    teamFoulCount: state.teamFoulCount ?? {},
    matchStats: state.matchStats ?? {},
    width: typeof state.width === "number" ? state.width : 26,
    height: typeof state.height === "number" ? state.height : 15,
    selectedPlayerId:
      state.preMatch?.phase === "setup" ? null : state.selectedPlayerId,
  } as ExtendedGameState;
}
