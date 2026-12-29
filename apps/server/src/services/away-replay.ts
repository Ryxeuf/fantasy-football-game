import type { ExtendedGameState } from "@bb/game-engine";

type Snapshot = ExtendedGameState & { commandRevision?: number };
type Action = { userId?: string; type?: string; move?: { type?: string; playerId?: string; targetId?: string }; gameState?: Snapshot };
const labels: Record<string, string> = {
  BLOCK_CHOOSE: "Résolution du blocage",
  MOVE: "Déplacement", BLOCK: "Blocage", BLITZ: "Blitz", PASS: "Passe",
  HANDOFF: "Transmission", FOUL: "Agression", STAND_UP: "Relever le joueur",
  END_TURN: "Fin du tour", END_PLAYER_TURN: "Fin d’activation",
  ANSWER_DECISION: "Décision", REROLL_CHOOSE: "Relance", PUSH_CHOOSE: "Repoussé",
};

// Project only visible pieces and public log messages. Never serialize the
// underlying command, planned path, resolution replay or random seed.
function frame(s: Snapshot, label: string, from: number, commandRevision?: number) {
  return {
    label, commandRevision,
    noteTypes: s.gameLog?.slice(from).filter(l => l.message).map(l => l.type) ?? [],
    notes: s.gameLog?.slice(from).map(l => l.message).filter(Boolean) ?? [],
    players: s.players.filter(p => p.pos.x >= 0 && p.pos.y >= 0).map(p => ({
      id: p.id, n: p.number, team: p.team, x: p.pos.x, y: p.pos.y,
      stunned: p.state === "stunned", pm: p.pm, down: !!p.stunned || (!!p.state && p.state !== "active"), carrier: !!p.hasBall,
    })),
    ball: s.ball && { x: s.ball.x, y: s.ball.y },
  };
}

export function awayReplay(turns: readonly {payload: unknown}[], userId: string, after: number) {
  if (!userId || !Number.isSafeInteger(after) || after < 0) return;
  const frames: ReturnType<typeof frame>[] = [];
  let previous: Snapshot | undefined;
  let revision = 0;
  for (const turn of turns) {
    const row = turn.payload as Action | null;
    const s = row?.gameState;
    if (!s || !Array.isArray(s.players)) continue;
    const rev = s.commandRevision ?? 0;
    if (row?.type === "gameplay-move" && rev > after && row.userId && row.userId !== userId && !s.preMatch) {
      if (!frames.length && previous) frames.push(frame(previous, "Avant l’action", previous.gameLog?.length ?? 0));
      const move = row.move;
      const block = move && ["BLOCK", "BLITZ", "BLOCK_CHOOSE", "PUSH_CHOOSE"].includes(move.type ?? "")
        ? { attackerId: move.playerId, targetId: move.targetId }
        : move?.type === "ANSWER_DECISION" ? previous?.pendingPushChoice ?? previous?.pendingBlock : undefined;
      const scene = frame(s, labels[move?.type ?? ""] ?? "Action adverse", previous?.gameLog?.length ?? 0, rev);
      if (block?.attackerId && block.targetId) {
        Object.assign(scene, { contact: { attacker: block.attackerId, target: block.targetId } });
      }
      frames.push(scene);
      revision = rev;
    } else if (row?.userId === userId || s.preMatch) {
      // A local command supersedes earlier highlights, including on another device.
      frames.length = 0;
    }
    previous = s;
  }
  return frames.length ? { revision, frames } : undefined;
}
