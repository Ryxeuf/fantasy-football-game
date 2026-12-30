import {
  type GameState,
  type Player,
  BLOCK_DIE_FACES,
  checkBlockNegatesBothDown,
  checkDodgeNegatesStumble,
  checkWrestleOnBothDown,
  shouldConvertBothDownToPushBack,
  isJuggernautActiveForBlock,
  getGfiCap,
  getWeatherModifiers,
  hasFrenzy,
  isFendActiveForFollowUp,
  pushSkillOptions,
  standardPushDirections,
} from "@bb/game-engine";

export function bothDown(state: GameState, attacker: Player, target: Player) {
  const push = shouldConvertBothDownToPushBack(state, attacker);
  const wrestle =
    !push &&
    (checkWrestleOnBothDown(attacker, state) ||
      (!isJuggernautActiveForBlock(state, attacker) &&
        checkWrestleOnBothDown(target, state)));
  return {
    push,
    wrestle,
    falls: !push && (wrestle || !checkBlockNegatesBothDown(attacker, state)),
    drops: !push && (wrestle || !checkBlockNegatesBothDown(target, state)),
  };
}

// The original die id remains the only input to the decision. Never simulate
// a move here: armour, reactions and chain pushes can still change the result.
export function blockConsequence(state: GameState, option: string) {
  const pending = state.pendingBlock;
  const face = BLOCK_DIE_FACES.find((f) => f === option.split("/")[0]);
  if (!pending || !face || !pending.options.includes(face)) return;
  const a = state.players.find((p) => p.id === pending.attackerId);
  const t = state.players.find((p) => p.id === pending.targetId);
  if (!a || !t) return;
  if (face === "PLAYER_DOWN") return "Attaquant au sol · Turnover";
  if (face === "BOTH_DOWN") {
    const { push, wrestle, falls, drops } = bothDown(state, a, t);
    if (push) return "Juggernaut · Cible repoussée";
    if (wrestle) return "Lutte · Deux joueurs au sol sans armure · Turnover";
    if (falls)
      return (
        (drops ? "Deux joueurs au sol" : "Attaquant au sol") + " · Turnover"
      );
    return drops
      ? "Blocage · Cible seule au sol"
      : "Blocage · Les deux restent debout";
  }
  const dodge = face === "STUMBLE" && checkDodgeNegatesStumble(t, a, state);
  const down = face === "POW" || (face === "STUMBLE" && !dodge);
  const { standFirm, sidestepSquares } = pushSkillOptions(state, t, a);
  const squares = standardPushDirections(state, a, t).map((d) => ({
    x: t.pos.x + d.x,
    y: t.pos.y + d.y,
  }));
  const crowd = squares.some(
    (p) => p.x < 0 || p.y < 0 || p.x >= state.width || p.y >= state.height,
  );
  const chain =
    squares.length > 0 &&
    squares.every((s) =>
      state.players.some((p) => p.pos.x === s.x && p.pos.y === s.y),
    );
  const effects: string[] = [];
  if (dodge) effects.push("Esquive");
  effects.push(
    crowd ? "Sortie dans le public" : chain ? "Repousse en chaîne" : "Repousse",
  );
  if (down && (!crowd || standFirm || sidestepSquares.length))
    effects.push("Plaquage si la cible reste en jeu");
  if (standFirm) effects.push("Stabilité possible");
  if (sidestepSquares.length) effects.push("Glissade contrôlée possible");
  if (crowd && !sidestepSquares.length) return effects.join(" · ");
  if (
    !state.hypnotizedPlayers?.includes(t.id) &&
    isFendActiveForFollowUp(state, a, t)
  )
    effects.push("Parade peut empêcher la poursuite");
  if (hasFrenzy(a)) {
    if (down || state.frenzySecondBlockTriggered?.includes(a.id))
      effects.push("Frénésie sans autre blocage");
    else {
      const blitz = state.playerActions?.[a.id] === "BLITZ";
      const exhausted = blitz && a.pm <= 0;
      if (exhausted && (a.gfiUsed ?? 0) >= getGfiCap(state, a))
        effects.push("Frénésie sans second blocage (plus de sprint)");
      else
        effects.push(
          "Frénésie · 2ᵉ blocage si poursuite au contact" +
            (exhausted
              ? " après sprint " +
                (2 - getWeatherModifiers(state.weatherCondition).gfiModifier) +
                "+"
              : blitz
                ? " (1 PM)"
                : ""),
        );
    }
  }
  return effects.join(" · ");
}
