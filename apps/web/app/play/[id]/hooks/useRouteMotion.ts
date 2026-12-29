import { playCue } from "../components/match-timeline";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ExtendedGameState } from "@bb/game-engine";
import { routeMotion, type RouteMotion } from "../utils/route-motion";
import { revision } from "../utils/run-route";

export function useRouteMotion(
  matchId: string,
  snapshot: ExtendedGameState | null,
) {
  const [motion, setMotion] = useState<RouteMotion>();
  const current = useRef<RouteMotion>();
  const latest = useRef(snapshot);
  useEffect(() => {
    latest.current = snapshot;
  }, [snapshot]);
  useEffect(() => {
    setMotion(undefined);
    return () => {
      current.current?.cancel();
      current.current = undefined;
    };
  }, [matchId]);

  const start = useCallback(
    (
      state: ExtendedGameState,
      id: string,
      steps: Parameters<typeof routeMotion>[2],
    ) => {
      const player = state.players.find((p) => p.id === id);
      if (
        !player ||
        !steps.length ||
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      )
        return;
      current.current?.cancel();
      const animation = routeMotion(
        id,
        player.pos,
        steps,
        () => {
          if (current.current === animation) {
            current.current = undefined;
            setMotion(undefined);
          }
        },
        revision(state),
        state,
        () => playCue("step", state.soundPack),
      );
      current.current = animation;
      setMotion(animation);
      return (ack?: ExtendedGameState) => {
        if (current.current !== animation) return;
        const server =
          latest.current && revision(latest.current) > revision(ack ?? state)
            ? latest.current
            : ack;
        const actual = server?.players?.find((p) => p.id === id)?.pos;
        if (actual && (actual.x < 0 || actual.y < 0)) {
          animation.cancel();
          current.current = undefined;
          setMotion(undefined);
          return;
        }
        const count = server ? revision(server) - revision(state) : 0;
        animation.finish(actual, server ? Math.max(0, count) : 0);
      };
    },
    [],
  );
  return { motion, start };
}
