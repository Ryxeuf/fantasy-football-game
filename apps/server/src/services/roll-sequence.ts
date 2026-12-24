type Face = { value: number; sides: number };
type Step = {
  id: string;
  title: string;
  result: string;
  dice: Face[];
  actor: string;
  skin: string;
  playerId?: string;
  team?: string;
  block?: boolean;
};

const labels: Record<string, string> = {
  dodge: "Esquive",
  block: "Blocage",
  armour: "Armure",
  armor: "Armure",
  injury: "Blessure",
  casualty: "Sortie",
  "team-reroll": "Relance",
  pickup: "Ramassage",
  bounce: "Rebond",
  regeneration: "Régénération",
  catch: "Réception",
  pass: "Passe",
  rush: "Sprint",
};

// Only project public outcomes. Never send the seed, origin or unplayed choices.
export function rollSequence(
  turns: readonly { id: string; payload: unknown }[],
) {
  const steps: Step[] = [];
  const seen = new Set<string>();
  let skins: Record<string, string> = {};
  let names: Record<string, string> = {};
  for (const turn of turns) {
    const data = turn.payload as any;
    if (!data) continue;
    let state = data.gameState;
    if (typeof state === "string") {
      try {
        state = JSON.parse(state);
      } catch {
        continue;
      }
    }
    if (!state) continue;
    skins = data.diceSkins ?? skins;
    names = state.teamNames ?? names;
    const pre = state.preMatch;
    function add(
      id: string,
      title: string,
      result: string,
      dice: Face[],
      actorId?: string,
      side?: string,
      block = false,
    ) {
      if (seen.has(id)) return;
      seen.add(id);
      const player =
        actorId && state.players?.find((p: { id: string }) => p.id === actorId);
      const team = player?.team ?? side;
      const coach = team ? (names["team" + team] ?? team) : "Arbitre";
      steps.push({
        id,
        title,
        result,
        dice,
        actor: player
          ? coach + " · #" + player.number + " " + player.name
          : coach,
        playerId: player?.id,
        team,
        skin: skins[team] ?? "nuffle",
        block,
      });
    }
    const die = (value: number, sides = 6) => ({ value, sides });
    if (data.type === "coin-toss" && data.kickingSide)
      add(
        "toss",
        "Tirage au sort",
        "Donne le coup d’envoi",
        [],
        undefined,
        data.kickingSide,
      );
    for (const side of ["A", "B"]) {
      const fan = pre?.fanFactor?.["team" + side];
      if (fan)
        add(
          "fans-" + side,
          "Supporters",
          fan.total + " en tribune · " + fan.dedicatedFans + " fidèles",
          [die(fan.d3, 3)],
          undefined,
          side,
        );
    }
    if (pre?.weather)
      add(
        "weather",
        "Météo",
        "2D6 = " + pre.weather.total + " · " + pre.weather.condition,
        (pre.weather.faces ?? []).map((v: number) => die(v)),
      );
    pre?.prayers?.rolls?.forEach((r: any, i: number) =>
      add(
        "prayer-" + i,
        "Prière",
        r.result,
        [die(r.dice, 16)],
        undefined,
        pre.prayers.underdogTeam,
      ),
    );
    const dev = data.deviation;
    if (dev)
      add(
        turn.id + "-deviation",
        "Déviation",
        dev.direction,
        [die(dev.d8, 8), die(dev.d6)],
        undefined,
        pre?.kickingTeam,
      );
    if (data.kickoffEvent)
      add(
        turn.id + "-event",
        "Coup d’envoi",
        "2D6 = " + data.kickoffEvent.dice + " · " + data.kickoffEvent.event,
        (data.kickoffFaces ?? []).map((v: number) => die(v)),
      );
    for (const [index, roll] of (data.recordedDice ?? []).entries()) {
      add(
        turn.id + "-roll-" + index,
        labels[roll.purpose] ??
          (roll.purpose === "D6" ? (data.move?.type ?? "Jet") : roll.purpose),
        String(roll.value),
        [die(roll.value, roll.faces)],
        roll.actor ?? data.move?.playerId,
        undefined,
        roll.purpose === "block",
      );
    }
    const journal =
      data.resolutionJournal ?? data.resolutionReplay?.journal ?? [];
    for (const entry of journal) {
      if (entry.kind !== "die") continue;
      const spec = entry.spec;
      add(
        "die-" + entry.id,
        labels[spec.purpose] ?? spec.purpose,
        String(entry.value),
        [die(entry.value, spec.faces)],
        spec.actor,
        undefined,
        spec.purpose === "block",
      );
    }
    const counts = new Map<string, number>();
    for (const log of state.gameLog ?? []) {
      if (log.type !== "dice" || !log.id) continue;
      const occurrence = (counts.get(log.id) ?? 0) + 1;
      counts.set(log.id, occurrence);
      const id = "log-" + log.id + "-" + occurrence;
      if (
        journal.length ||
        data.recordedDice?.length ||
        /Fan Factor|Météo déterminée|Événement de coup d.envoi|Déviation du kick/i.test(
          log.message,
        )
      ) {
        seen.add(id);
        continue;
      }
      add(id, "Jet de dés", log.message, [], log.playerId, log.team);
    }
  }
  return steps;
}

export type RecordedDie = {
  value: number;
  faces: number;
  purpose: string;
  actor?: string;
};
export function recordDice(rng: {
  observeDie?: (
    value: number,
    faces: number,
    purpose: string,
    actor?: string,
  ) => void;
}) {
  const dice: RecordedDie[] = [];
  if (rng)
    rng.observeDie = (value, faces, purpose, actor) =>
      dice.push({ value, faces, purpose, actor });
  return dice;
}
