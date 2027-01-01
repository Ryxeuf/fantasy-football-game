import { routeRerolls } from "../utils/reroll-forecast";
import { blockForecast } from "../utils/block-preview";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getGfiCap,
  getWeatherModifiers,
  hasFrenzy,
  movementRoutes,
  squareKey,
  type ExtendedGameState,
  type MovementRoute,
  type Position,
} from "@bb/game-engine";
import { API_BASE } from "../../../auth-client";
import { useFeatureFlagOrOff } from "../../../hooks/useFeatureFlag";
import { MOVEMENT_PLANNER_FLAG } from "../../../lib/featureFlagKeys";
import { blitzApproach } from "../utils/blitz-approach";
import { revision, runRoute } from "../utils/run-route";
import { submitMoveHttp } from "./submitMoveHttp";

import type { useRouteMotion } from "./useRouteMotion";

export type RestoredRoute = {
  matchId: string;
  revision: number;
  playerId: string;
  steps: Position[];
};

type Mode = "safe" | "short" | "manual";
export function useMovementPlanner(
  matchId: string,
  state: ExtendedGameState | null,
  legal: Position[],
  allowed: boolean,
  accept: (s: ExtendedGameState, mine: boolean) => void,
  startMotion?: ReturnType<typeof useRouteMotion>["start"],
  rerolled?: number,
  seenRevision?: number,
  restored?: RestoredRoute,
  recover?: () => void,
) {
  const flag = useFeatureFlagOrOff(MOVEMENT_PLANNER_FLAG);
  const player = state?.players.find((p) => p.id === state.selectedPlayerId);
  const enabled = !!(
    flag &&
    allowed &&
    player &&
    legal.length &&
    state?.gamePhase === "playing"
  );
  const key =
    enabled && state && player
      ? JSON.stringify([matchId, player.id, player.pos, revision(state)])
      : "";
  const [mode, change] = useState<Mode>("safe");
  const [draft, setDraft] = useState<{
    key: string;
    route: MovementRoute;
    opponent?: string;
    targetId?: string;
    /** Explicitly plotted waypoints, before automatic approach to a target. */
    approachPrefix?: MovementRoute;
    segmentStart?: MovementRoute;
    alternatives?: { path: MovementRoute; label: string }[];
    recovered?: boolean;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const consumed = useRef("");
  const paused = useRef<{
    at: number;
    id: string;
    cell: Position;
    remaining: MovementRoute["steps"];
    turn: number;
    half: number;
    coach: ExtendedGameState["currentPlayer"];
  }>();
  const generation = useRef(0);
  useEffect(() => {
    setError("");
    setDraft(undefined);
    return () => {
      consumed.current = "";
      paused.current = undefined;
      generation.current++;
    };
  }, [matchId]);
  useEffect(() => {
    setDraft(undefined);
  }, [key]);
  const route = draft && draft.key === key ? draft.route : undefined;
  const prefix = route;
  const routes = useMemo(
    () =>
      enabled && !busy && state && player
        ? movementRoutes(state, player, legal, mode, prefix)
        : new Map<string, MovementRoute>(),
    [enabled, busy, state, player, legal, mode, prefix],
  );
  function cancel() {
    setDraft(undefined);
    setError("");
  }
  function pick(p: Position) {
    if (!enabled) return false;
    const path = routes.get(squareKey(p));
    if (path && !lock.current) {
      setDraft({ key, route: path, segmentStart: prefix });
      setError("");
    } else if (!path) setError("Case inaccessible. Modifie le trajet.");
    return true;
  }
  const blitz = !!(enabled && player && state?.declaredBlitzId === player.id);
  const frenzyHint = blitz && state && player && route && draft?.opponent && hasFrenzy(player)
    ? route.steps.length + 1 < player.pm
      ? "Frénésie · 1 PM de plus si un second blocage est nécessaire."
      : (player.gfiUsed ?? 0) + Math.max(0, route.steps.length + 1 - player.pm) < getGfiCap(state, player)
        ? `Frénésie · sprint ${2 - getWeatherModifiers(state.weatherCondition).gfiModifier}+ si un second blocage est nécessaire.`
        : "Frénésie · aucun sprint disponible pour un second blocage."
    : undefined;
  function approach(id: string) {
    if (!blitz || !player || !state || lock.current) return false;
    const target = state.players.find((p) => p.id === id);
    if (!target || target.team === player.team) return false;
    if (target.stunned || target.pos.x < 0 || (target.state && target.state !== "active")) {
      setError("Choisis un adversaire debout.");
      return true;
    }
    // Re-target from the coach's waypoints, not the automatically appended
    // approach of the previously selected opponent.
    const approachPrefix = draft?.key === key && draft.targetId ? draft.approachPrefix : prefix;
    const budget = player.pm + Math.max(0, getGfiCap(state, player) - (player.gfiUsed ?? 0));
    const contact = approachPrefix && approachPrefix.steps.length < budget
      ? blitzApproach([approachPrefix], target.pos, mode === "short")
      : undefined;
    const path = contact ?? blitzApproach(
      movementRoutes(state, player, legal, mode, approachPrefix, true).values(),
      target.pos,
      mode === "short",
    );
    if (!path) {
      setError(
        mode === "manual"
          ? "Approche-toi case par case en gardant 1 PM ou sprint."
          : "Hors de portée avec 1 PM ou sprint réservé au blocage.",
      );
      return true;
    }
    setDraft({
      key,
      route: path,
      targetId: id,
      approachPrefix,
      opponent: "#" + target.number + " " + target.name,
    });
    setError("");
    return true;
  }
  async function confirm() {
    if (route) await send(route.steps);
  }
  async function send(steps: MovementRoute["steps"]) {
    if (!state || !player || !steps.length || lock.current || !enabled) return;
    paused.current = undefined;
    const session = generation.current;
    lock.current = true;
    const finish = startMotion?.(state, player.id, steps);
    let confirmed: ExtendedGameState | undefined;
    setBusy(true);
    cancel();
    try {
      const message = await runRoute(
        state,
        steps,
        (steps, expectedRevision) =>
          submitMoveHttp(
            API_BASE,
            matchId,
            { type: "MOVE", playerId: player.id, to: steps[0] },
            { requestId: crypto.randomUUID(), expectedRevision },
            steps,
          ),
        (next, mine) => {
          confirmed = next;
          const count = revision(next) - revision(state);
          if (mine && count < steps.length && next.pendingReroll?.playerId === player.id) {
            paused.current = {
              at: revision(next), id: player.id, cell: steps[count - 1],
              remaining: steps.slice(count), turn: state.turn,
              half: state.half, coach: state.currentPlayer,
            };
          }
          accept(next, mine);
        },
        () => generation.current === session,
      );
      if (session === generation.current && message) {
        setError(message);
        recover?.();
      }
    } catch {
      if (session === generation.current) {
        setError("Trajet interrompu. Vérifie le plateau.");
        recover?.();
      }
    } finally {
      finish?.(confirmed);
      lock.current = false;
      setBusy(false);
    }
  }
  // Only a local accepted reroll can release this exact suffix. Socket
  // refreshes and replaying the dice must never dispatch a second command.
  useEffect(() => {
    const saved = paused.current;
    if (!saved || !state) return;
    const rev = revision(state);
    if (rev <= saved.at) return;
    const mover = state.players.find(p => p.id === saved.id);
    if (rev !== saved.at + 1 || state.turn !== saved.turn || state.half !== saved.half ||
        state.currentPlayer !== saved.coach || state.isTurnover || state.preMatch ||
        state.gamePhase !== "playing" || !mover || mover.stunned ||
        mover.pos.x !== saved.cell.x || mover.pos.y !== saved.cell.y) {
      paused.current = undefined;
      return;
    }
    // Declining a skill can offer Pro, then a team reroll. Keep the
    // checkpoint through these decisions without authorizing any move.
    if (state.pendingReroll?.playerId === saved.id) {
      saved.at = rev;
      return;
    }
    if (rerolled !== rev || seenRevision !== rev || busy || lock.current) return;
    paused.current = undefined;
    const first = saved.remaining[0];
    if (enabled && player?.id === saved.id && state.playerActions?.[saved.id] === "MOVE" &&
        state.lastDiceResult?.success && state.lastDiceResult.playerId === saved.id &&
        !Object.entries(state).some(([k,v]) => (k === "asyncDecision" || k.startsWith("pending")) && v) &&
        legal.some(p => p.x === first.x && p.y === first.y)) {
      consumed.current = key;
      void send(saved.remaining);
    }
  });
  useEffect(() => {
    if (!restored || !enabled || !player || !state || busy || lock.current ||
        restored.matchId !== matchId || restored.playerId !== player.id ||
        restored.revision !== revision(state) || seenRevision !== restored.revision ||
        state.playerActions?.[player.id] !== "MOVE" || consumed.current === key) return;
    consumed.current = key;
    if (route) return;
    // Validate every saved edge in order. Never substitute a different path.
    let rebuilt: MovementRoute | undefined;
    for (const cell of restored.steps) {
      rebuilt = movementRoutes(state, player, legal, "manual", rebuilt).get(squareKey(cell));
      if (!rebuilt) {
        setError("Le trajet enregistré n’est plus disponible. Choisis un nouveau chemin.");
        return;
      }
    }
    if (!rebuilt) return;
    // Only the device which just answered the decision may auto-continue.
    if (rerolled === restored.revision) void send(rebuilt.steps);
    else setDraft({ key, route: rebuilt, recovered: true });
  });
  // Search only on request. Comparison never commits a move or replaces
  // explicit waypoints with a new path from the player's starting square.
  function compare() {
    if (!route || !draft || !player || !state || !enabled || lock.current || draft.recovered) return;
    const target = draft.targetId ? state.players.find(p => p.id === draft.targetId) : undefined;
    const fixed = target ? draft.approachPrefix : draft.segmentStart;
    const destination = squareKey(route.steps[route.steps.length - 1]);
    const options = new Map<string, { path: MovementRoute; label: string }>();
    for (const strategy of ["safe", "short"] as const) {
      const paths = movementRoutes(state, player, legal, strategy, fixed, !!target);
      const path = target
        ? (fixed && blitzApproach([fixed], target.pos, strategy === "short")) ??
          blitzApproach(paths.values(), target.pos, strategy === "short")
        : paths.get(destination);
      if (!path) continue;
      const signature = path.steps.map(squareKey).join("/");
      const same = signature === route.steps.map(squareKey).join("/");
      const label = options.has(signature) ? "Plus sûr et plus court" :
        strategy === "safe" ? "Plus sûr" : "Plus court";
      options.set(signature, { path: same ? route : path, label });
    }
    const alternatives = Array.from(options.values());
    if (!alternatives.some(o => o.path === route)) alternatives.unshift({path: route, label: "Tracé initial"});
    setDraft({ ...draft, alternatives });
  }
  function preview(path: MovementRoute) {
    if (!route || !draft?.alternatives?.some(o => o.path === path) || lock.current) return;
    setDraft({ ...draft, route: path });
    setError("");
  }
  function undo() {
    if (!route || route.steps.length < 2) return cancel();
    const steps = route.steps.slice(0, -1);
    const rebuild = (steps: MovementRoute["steps"]) => ({
      steps,
      chance: steps.flatMap(s => s.rolls).reduce((p, r) => p * (7 - r.target) / 6, 1),
    });
    setDraft({
      key,
      segmentStart: steps.length > 1 ? rebuild(steps.slice(0, -1)) : undefined,
      route: rebuild(steps),
    });
    setError("");
  }
  return {
    enabled,
    compare,
    preview,
    rerolls: (path: MovementRoute) => state && player ? routeRerolls(state, player, path) : undefined,
    alternatives: route ? draft?.alternatives : undefined,
    recovered: !!(route && draft?.recovered),
    showBlockPreview: !!flag,
    blitz,
    approach,
    forecast: blitz && state && player && route && draft?.targetId
      ? blockForecast(state, { type: "BLOCK", playerId: player.id, targetId: draft.targetId }, route.steps[route.steps.length - 1])
      : undefined,
    ruleset: state?.ruleset,
    opponent: route && draft?.opponent
      ? draft.opponent + (player && state && route.steps.length >= player.pm
        ? ` · sprint ${2 - getWeatherModifiers(state.weatherCondition).gfiModifier}+ avant le blocage`
        : "")
      : undefined,
    frenzyHint,
    busy,
    error,
    mode,
    route,
    pick,
    cancel,
    undo,
    confirm,
    setMode: (m: Mode) => {
      setError("");
      change(m);
    },
    targets: Array.from(routes.values(), (r) => r.steps[r.steps.length - 1]),
  };
}
