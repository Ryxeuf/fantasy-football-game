import { describe, expect, it } from "vitest";
import { get, post, rawPost, resetDb, unwrap } from "../helpers/api";
import { acceptAndStart, chooseTeams, createMatch, createTwoCoaches } from "../helpers/factories";

type Side = "A" | "B";
type State = {
  half: number;
  turn: number;
  currentPlayer: Side;
  commandRevision?: number;
  gamePhase?: string;
  score: { teamA: number; teamB: number };
  players: { id: string; team: Side; state?: string; pos: { x: number; y: number } }[];
  preMatch?: { phase: string; currentCoach: Side; kickingTeam: Side; kickoffStep?: string };
};
type View = { gameState: State; matchStatus: string; matchMode: string; myTeamSide: Side; isMyTurn: boolean };

describe("E2E API — match amical asynchrone complet", () => {
  it("deux coachs alternent les commandes jusqu'au résultat, sans présence simultanée", async () => {
    await resetDb();
    await post("/__test/seed-rosters", null, {});
    const { coachA, coachB } = await createTwoCoaches();
    const roster = async (coach: typeof coachA) => {
      const { team } = unwrap(await get<{ data: { team: {
        treasury: number; dedicatedFans: number; players: { id: string }[];
      } } }>(`/team/${coach.teamId}`, coach.token));
      expect(team.players).toHaveLength(11);
      return { treasury: team.treasury, dedicatedFans: team.dedicatedFans,
        players: [...team.players].sort((a, b) => a.id.localeCompare(b.id)) };
    };
    const rostersBefore = [await roster(coachA), await roster(coachB)];
    const match = await createMatch(coachA, coachB, { mode: "async", turnDeadlineHours: 24 });
    await chooseTeams(match, coachA, coachB);
    await acceptAndStart(match, coachA, coachB);
    const path = `/match/${match.id}`;
    const view = async (token: string) => unwrap(await get<{ data: View }>(`${path}/state`, token));
    const initial = await view(coachA.token);
    const tokens = { [initial.myTeamSide]: coachA.token, [initial.myTeamSide === "A" ? "B" : "A"]: coachB.token } as Record<Side, string>;
    expect(initial.matchMode).toBe("async");

    let moves = 0;
    let lastRevision = 0;
    const halves = new Set<number>();
    for (let step = 0; step < 60; step++) {
      const a = await view(coachA.token);
      const b = await view(coachB.token);
      expect(b.gameState).toEqual(a.gameState);
      const state = a.gameState;
      expect(state.commandRevision ?? 0).toBeGreaterThanOrEqual(lastRevision);
      lastRevision = state.commandRevision ?? 0;
      if (a.matchStatus === "ended") {
        expect(b.matchStatus).toBe("ended");
        expect(a.isMyTurn).toBe(false);
        expect(b.isMyTurn).toBe(false);
        expect(state.half).toBe(2);
        expect(halves).toEqual(new Set([1, 2]));
        expect(moves).toBeGreaterThanOrEqual(24);
        expect(state.gamePhase).toBe("ended");
        const result = unwrap(await get<{ data: { score: State["score"] } }>(`${path}/results`, coachA.token));
        expect(result.score).toEqual(state.score);
        const replay = unwrap(await get<{ data: { turns: { type: string; gameState: State }[] } }>(`${path}/replay`, coachB.token));
        expect(replay.turns.at(-1)?.gameState).toEqual(state);
        expect(replay.turns.filter(t => t.type === "gameplay-move")).toHaveLength(moves);
        expect([await roster(coachA), await roster(coachB)]).toEqual(rostersBefore);
        return;
      }
      const pre = state.preMatch;
      if (pre?.phase === "setup") {
        const side = pre.currentCoach;
        const players = state.players.filter(p => p.team === side && (!p.state || p.state === "active")).slice(0, 11);
        const los = side === "A" ? 12 : 13;
        const back = side === "A" ? 6 : 18;
        const positions = [6, 7, 8, 1, 2, 12, 13, 5, 6, 7, 8].map((y, i) => ({ x: i < 3 ? los : back, y }));
        await post(`${path}/validate-setup`, tokens[side], {
          placedPlayers: players.map(p => p.id),
          playerPositions: players.map((p, i) => ({ playerId: p.id, ...positions[i] })),
        });
        continue;
      }
      if (pre?.phase === "kickoff-sequence") {
        const endpoints = { "place-ball": "place-kickoff-ball", "kick-deviation": "calculate-kick-deviation", "kickoff-event": "resolve-kickoff-event" } as const;
        const endpoint = endpoints[pre.kickoffStep as keyof typeof endpoints];
        expect(endpoint).toBeDefined();
        await post(`${path}/${endpoint}`, tokens[pre.kickingTeam], pre.kickoffStep === "place-ball" ? { position: { x: pre.kickingTeam === "A" ? 20 : 5, y: 7 } } : {});
        continue;
      }
      expect(a.matchStatus).toBe("active");
      halves.add(state.half);
      const actor = tokens[state.currentPlayer];
      const other = tokens[state.currentPlayer === "A" ? "B" : "A"];
      const body = { move: { type: "END_TURN" }, requestId: `alpha-${moves}`, expectedRevision: lastRevision };
      if (moves === 0) expect((await rawPost(`${path}/move`, other, body)).status).toBe(403);
      const result = unwrap(await post<{ data: { gameState: State; moveCount: number } }>(`${path}/move`, actor, body));
      const retry = unwrap(await post<{ data: typeof result }>(`${path}/move`, actor, body));
      expect(retry).toEqual(result);
      if (moves === 0) {
        const stale = await rawPost(`${path}/move`, actor, { ...body, requestId: "alpha-stale-revision" });
        expect(stale.status).toBe(409);
        expect((await view(actor)).gameState).toEqual(result.gameState);
      }
      expect(result.gameState.commandRevision).toBe(lastRevision + 1);
      expect(result.moveCount).toBe(++moves);
    }
    throw new Error("Le match n'a pas atteint la fin dans le nombre de transitions prévu");
  }, 90_000);
});
