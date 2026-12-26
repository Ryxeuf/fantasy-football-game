import { describe, it, expect, vi } from "vitest";

// Le moteur n'est mocké QUE sur ce que cette spec doit piloter : un RNG
// déterministe et un état de pré-match minimal. Le reste du module est
// conservé (`importOriginal`).
//
// Le mock remplaçait auparavant TOUT `@bb/game-engine` par ce stub : chaque
// nouvel export importé par le serveur (ici `INDUCEMENT_CATALOGUE`, ajouté
// avec le catalogue de coups de pouce en base) faisait échouer la spec au
// chargement, sans rapport avec ce qu'elle vérifie.
vi.mock("@bb/game-engine", async (importOriginal) => ({
  ...((await importOriginal()) as Record<string, unknown>),
  makeRNG: (seed: string) => {
    let t = 0;
    return () => {
      // alterne entre <0.5 et >0.5 selon la longueur de seed
      const v = (seed.length + t++) % 2 === 0 ? 0.1 : 0.9;
      return v;
    };
  },
  setupPreMatchWithTeams: (
    teamAData: any[],
    teamBData: any[],
    teamAName: string,
    teamBName: string,
  ) => ({
    width: 26,
    height: 15,
    players: [],
    ball: undefined,
    currentPlayer: "A",
    turn: 0,
    selectedPlayerId: null,
    isTurnover: false,
    dugouts: {
      teamA: { teamId: "A", zones: { reserves: { players: [] } } },
      teamB: { teamId: "B", zones: { reserves: { players: [] } } },
    },
    playerActions: new Map(),
    teamBlitzCount: new Map(),
    half: 0,
    score: { teamA: 0, teamB: 0 },
    teamNames: { teamA: teamAName, teamB: teamBName },
    gameLog: [
      {
        type: "info",
        message: `Phase pré-match - ${teamAName} vs ${teamBName} - Les joueurs sont en réserves`,
      },
    ],
  }),
}));

import { acceptAndMaybeStartMatch } from "../../apps/server/src/services/match-start";

function makePrismaMock(opts: {
  seed: string;
  mode?: "async" | "realtime";
  usersAccepted?: string[];
  selections?: Array<{ userId: string; teamId: string }>;
}) {
  const turns: any[] = (opts.usersAccepted || []).map((u, i) => ({
    matchId: "m1",
    number: i + 1,
    payload: { type: "accept", userId: u },
  }));
  return {
    match: {
      findUnique: async (_: any) => ({
        id: "m1",
        status: "pending",
        seed: opts.seed,
        mode: opts.mode,
      }),
      update: async (_: any) => ({}),
    },
    teamSelection: {
      findFirst: async (_: any) => ({
        id: "sel",
        userId: _.where.userId,
        matchId: _.where.matchId,
      }),
      findMany: async (_: any) =>
        opts.selections || [
          { userId: "u1", teamId: "t1" },
          { userId: "u2", teamId: "t2" },
        ],
    },
    turn: {
      findMany: async (_: any) => turns,
      count: async (_: any) => turns.length,
      create: async (args: any) => {
        turns.push(args.data);
        return args.data;
      },
    },
    team: {
      findUnique: async (_: any) => ({
        id: _.where.id,
        name: `Team ${_.where.id}`,
        roster: "humans",
        jerseyPrimary: _.where.id === "t1" ? "#aa0011" : null,
        jerseySecondary: _.where.id === "t1" ? "#ffeecc" : null,
        players: [
          {
            id: "p1",
            name: "Player 1",
            position: "Lineman",
            number: 1,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            skills: "",
          },
          {
            id: "p2",
            name: "Player 2",
            position: "Blitzer",
            number: 2,
            ma: 7,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
            skills: "Block",
          },
        ],
      }),
    },
    teamPlayer: {
      findMany: async (_: any) => [],
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    roster: {
      findFirst: async (_: any) => ({
        slug: "humans",
        positions: [
          {
            displayName: "Lineman",
            max: 16,
            ma: 6,
            st: 3,
            ag: 3,
            pa: 4,
            av: 9,
          },
        ],
      }),
    },
  };
}

describe("acceptAndMaybeStartMatch (unitaire, sans DB)", () => {
  it("attend le deuxième joueur si un seul accepte", async () => {
    const prisma = makePrismaMock({ seed: "s", usersAccepted: ["u1"] });
    const r = await acceptAndMaybeStartMatch(prisma as any, {
      matchId: "m1",
      userId: "u1",
    });
    expect(r.ok).toBe(true);
    expect(
      r.status === "waiting_other_player" ||
        r.status === "waiting_other_accept",
    ).toBe(true);
  });

  it("démarre quand deux coachs distincts avec équipes différentes ont accepté", async () => {
    const prisma = makePrismaMock({
      seed: "seed-xyz",
      usersAccepted: ["u1"],
      selections: [
        { userId: "u1", teamId: "t1" },
        { userId: "u2", teamId: "t2" },
      ],
    });
    // accept u2
    const r = await acceptAndMaybeStartMatch(prisma as any, {
      matchId: "m1",
      userId: "u2",
    });
    expect(r.ok).toBe(true);
    expect(r.status).toBe("prematch-setup");
    expect(r.kickingUserId).toBeTruthy();
    expect(r.receivingUserId).toBeTruthy();
    const turns = await prisma.turn.findMany({});
    const coinToss = turns.find(t => t.payload?.type === "coin-toss");
    expect(coinToss?.payload.gameState.teamColorOverrides).toEqual({ teamA: { primary: 0xaa0011, secondary: 0xffeecc } });
  });

  it("ne consomme pas la suspension d'un joueur réel dans un amical async", async () => {
    const prisma = makePrismaMock({ seed: "friendly", mode: "async", usersAccepted: ["u1"] });
    const result = await acceptAndMaybeStartMatch(prisma as any, { matchId: "m1", userId: "u2" });
    expect(result.ok).toBe(true);
    expect(prisma.teamPlayer.updateMany).not.toHaveBeenCalled();
  });

  it("refuse si même coach", async () => {
    const prisma = makePrismaMock({
      seed: "s",
      usersAccepted: ["u1"],
      selections: [
        { userId: "u1", teamId: "t1" },
        { userId: "u1", teamId: "t2" },
      ],
    });
    const r = await acceptAndMaybeStartMatch(prisma as any, {
      matchId: "m1",
      userId: "u1",
    });
    expect(r.ok).toBe(false);
  });
});
