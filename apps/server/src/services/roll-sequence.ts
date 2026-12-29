import { BLOCK_DIE_FACES, blockResultNameFr, makeRNG } from "@bb/game-engine";

type Face = { value: number; sides: number };
type Step = {
  commandRevision?: number;
  consequence?: boolean;
  movementRevision?: number;
  timestamp?: number;
  rollIds?: string[];
  id: string;
  title: string;
  result: string;
  dice: Face[];
  actor: string;
  skin: string;
  playerId?: string;
  team?: string;
  block?: boolean;
  playerIds?: string[];
  selectedPlayers?: { id: string; number: number; name: string }[];
};

// Only group dice that form one rules roll. Consecutive individual
// checks (including rerolls) must remain independent.
const pairs = new Set(["armour", "armor", "injury", "crowd-injury", "shadowing", "throw-in-distance", "2D6"]);
const labels: Record<string, string> = {
  "bone-head": "Cerveau lent",
  "really-stupid": "Gros débile",
  "wild-animal": "Animal sauvage",
  "animal-savagery": "Sauvagerie animale",
  bloodlust: "Soif de sang",
  "take-root": "Prendre racine",
  "always-hungry": "Toujours affamé",
  bribe: "Pot-de-vin",
  "weather-reserves": "Météo · passage en réserve",
  "ball-chain": "Chaîne et boulet · direction",
  "fans-win": "Supporters · vainqueur",
  "fans-loss": "Supporters · perdant",
  recovery: "Récupération KO",
  "crowd-injury": "Blessure dans le public",
  shadowing: "Poursuite",
  "throw-in-distance": "Distance de remise en jeu",
  dodge: "Esquive",
  block: "Blocage",
  "frenzy-block": "Frénésie · second blocage",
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
  turns: readonly { id: string; payload: unknown; createdAt?: Date }[],
  seed?: string,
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
    let pool: Step | undefined;
    let poolActor: string | undefined;
    function add(
      id: string,
      title: string,
      result: string,
      dice: Face[],
      actorId?: string,
      side?: string,
      block = false,
      playerIds?: string[],
      purpose?: string,
    ) {
      if (seen.has(id)) return;
      seen.add(id);
      const player =
        actorId && state.players?.find((p: { id: string }) => p.id === actorId);
      const team = player?.team ?? side;
      const coach = team ? (names["team" + team] ?? team) : "Arbitre";
      // A single command may reveal several dice together. Never merge
      // across turns, decisions or a different actor.
      if (title === labels["bone-head"]) result = dice[0].value >= 2 ? "Réussite (2+)" : "Échec (2+)";
      if (block) result = blockResultNameFr(BLOCK_DIE_FACES[dice[0].value - 1]);
      const size = block ? 3 : purpose && pairs.has(purpose) ? 2 : 1;
      if (pool && size > 1 && pool.title === title && poolActor === actorId &&
          pool.dice.length < size && pool.dice[0].sides === dice[0].sides) {
        pool.dice.push(...dice);
        pool.rollIds!.push(id);
        pool.result = block ? pool.result + " · " + result :
          pool.dice.map(d => d.value).join(" + ") + " = " + (pool.dice[0].value + dice[0].value);
        return;
      }
      steps.push({
        ...(purpose && ["armour", "armor", "injury", "crowd-injury"].includes(purpose) ? { consequence: true } : {}),
        ...(Number.isInteger(state.commandRevision) ? { commandRevision: state.commandRevision } : {}),
        ...(data.move?.type === "MOVE" && Number.isInteger(state.commandRevision)
          ? { movementRevision: state.commandRevision } : {}),
        timestamp: turn.createdAt?.getTime(),
        ...(size > 1 ? { rollIds: [id] } : {}),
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
        ...(playerIds ? { playerIds, selectedPlayers: playerIds.flatMap(id => {
          const selected = state.players?.find((p: { id: string }) => p.id === id);
          return selected ? [{ id, number: selected.number, name: selected.name }] : [];
        }) } : {}),
      });
      poolActor = actorId;
      pool = size > 1 ? steps[steps.length - 1] : undefined;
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
    if (pre?.weather) {
      // A late snapshot may be the first to contain the actual faces.
      let faces = pre.weather.faces;
      // The legacy automated path used exactly two fan D3s then two weather
      // D6s. Recover only from the known persisted origin and matching trace.
      if (!faces?.length && seed && data.type === "pre-match-sequence") {
        const rng = makeRNG(seed + "-prematch");
        const a = 1 + Math.floor(rng() * 3);
        const b = 1 + Math.floor(rng() * 3);
        const recovered = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
        if (a === pre.fanFactor?.teamA?.d3 && b === pre.fanFactor?.teamB?.d3 &&
            recovered[0] + recovered[1] === pre.weather.total) faces = recovered;
      }
      const previous = steps.find(s => s.id === "weather");
      if (previous && !previous.dice.length && faces?.length === 2) previous.dice = faces.map((v: number) => die(v));
      add(
        "weather",
        "Météo",
        "2D6 = " + pre.weather.total + " · " + pre.weather.condition,
        (faces ?? []).map((v: number) => die(v)),
      );
    }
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
        dev.direction + " · " + dev.d6 + " case(s)" + (dev.rawD6 !== undefined && dev.rawD6 !== dev.d6 ? " (compétence Kick)" : ""),
        [die(dev.d8, 8), ...(dev.rawD6 !== undefined || dev.d6 >= 1 ? [die(dev.rawD6 ?? dev.d6)] : [])],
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
    for (const [index, roll] of (data.kickoffRolls ?? []).entries()) {
      add(turn.id + "-kickoff-detail-" + index, roll.title, roll.result, roll.dice, roll.playerId, roll.team, false, roll.playerIds);
    }
    for (const [index, roll] of (data.recordedDice ?? []).entries()) {
      add(
        turn.id + "-roll-" + index,
        labels[roll.purpose] ??
          (roll.purpose === "D6" ? (data.move?.type ?? "Jet") : roll.purpose),
        String(roll.value),
        [die(roll.value, roll.faces)],
        roll.actor ?? data.move?.playerId,
        undefined,
        roll.purpose === "block" || roll.purpose === "frenzy-block",
        undefined,
        roll.purpose,
      );
    }
    pool = undefined;
    const journal =
      data.resolutionJournal ?? data.resolutionReplay?.journal ?? [];
    // Replayed journals retain their original die IDs and "block" purpose.
    let firstBlockSeen = false;
    let secondBlock = false;
    for (const entry of journal) {
      if (entry.kind !== "die") {
        if (entry.kind === "decision" || entry.kind === "answer") {
          pool = undefined;
          if (firstBlockSeen) secondBlock = true;
        }
        continue;
      }
      const spec = entry.spec;
      if (spec.purpose === "block") firstBlockSeen = true;
      add(
        "die-" + entry.id,
        secondBlock && spec.purpose === "block" ? labels["frenzy-block"] : labels[spec.purpose] ?? spec.purpose,
        String(entry.value),
        [die(entry.value, spec.faces)],
        spec.actor,
        undefined,
        spec.purpose === "block",
        undefined,
        spec.purpose,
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

// Engine logs are deterministic and append-only. Date each occurrence by
// the first persisted snapshot containing it (identical actions reuse IDs).
export function logTimes(turns: readonly { createdAt: Date; payload: unknown }[]) {
  const times: { id: string; timestamp: number }[] = [];
  for (const turn of turns) {
    let state = (turn.payload as { gameState?: unknown } | null)?.gameState;
    if (typeof state === "string") {
      try {
        state = JSON.parse(state);
      } catch {
        continue;
      }
    }
    const log = (state as { gameLog?: unknown } | null)?.gameLog;
    if (!Array.isArray(log)) continue;
    for (let i = times.length; i < log.length; i++) {
      times.push({ id: log[i]?.id, timestamp: turn.createdAt.getTime() });
    }
  }
  return times;
}

// Read only a contiguous chain of reroll decisions following a route receipt.
// Never expose an opponent's intent, a replay token or an uncommitted outcome.
export function restoredRoute(turns: readonly { payload: unknown }[], userId: string) {
  type Row = {
    type?: string;
    userId?: string;
    expectedRevision?: number;
    route?: { x: number; y: number }[];
    move?: { type: string; playerId?: string; optionId?: string; useReroll?: boolean };
    gameState?: import("@bb/game-engine").ExtendedGameState & { commandRevision: number };
  };
  let expected = 0;
  let end: Row["gameState"];
  for (let i = turns.length - 1; i >= 0; i--) {
    const row = turns[i].payload as Row | null;
    if (!row?.gameState) continue;
    const s = row.gameState;
    const m = row.move;
    if (!m || row.type !== "gameplay-move" || row.userId !== userId ||
        s.gamePhase !== "playing" || s.preMatch || s.isTurnover ||
        !Number.isSafeInteger(s.commandRevision)) return;
    if (!end) {
      if (!(m.type === "REROLL_CHOOSE" && m.useReroll ||
            m.type === "ANSWER_DECISION" && m.optionId === "accept-reroll") ||
          !s.lastDiceResult?.success ||
          Object.entries(s).some(([k,v]) => (k === "asyncDecision" || k.startsWith("pending")) && v)) return;
      end = s;
      expected = s.commandRevision - 1;
      continue;
    }
    const id = end.lastDiceResult!.playerId;
    if (s.commandRevision !== expected || s.pendingReroll?.playerId !== id ||
        s.currentPlayer !== end.currentPlayer || s.turn !== end.turn || s.half !== end.half) return;
    if (m.type === "MOVE") {
      const path = row.route;
      if (m.playerId !== id || !Array.isArray(path) || path.length > 16 ||
          !Number.isSafeInteger(row.expectedRevision) ||
          path.some(p => !Number.isInteger(p?.x) || !Number.isInteger(p?.y))) return;
      const count = s.commandRevision - row.expectedRevision!;
      const player = end.players?.find(p => p.id === id);
      if (count < 1 || count >= path.length || !player || player.stunned ||
          player.team !== end.currentPlayer || end.playerActions?.[id] !== "MOVE" ||
          player.pos.x !== path[count - 1].x || player.pos.y !== path[count - 1].y) return;
      return { revision: end.commandRevision, playerId: id,
        steps: path.slice(count).map(({ x, y }) => ({ x, y })) };
    }
    if (m.type !== "ANSWER_DECISION" && m.type !== "REROLL_CHOOSE") return;
    expected--;
  }
}
