import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { prisma } from "../prisma";
import {
  addEvent,
  connectEngineSheet,
  finishEngineSheet,
  sheetClock,
  getMatchSheet,
  createMatchSheet,
  invalidateMatchSheet,
  removeEvent,
  submitByCoach,
  unsubmitByCoach,
  updatePostMatch,
  updatePreMatch,
  validateByCommissioner,
} from "./league-match-sheet";

const fault = vi.hoisted(() => ({
  afterOfflineResult: undefined as (() => Promise<void>) | undefined,
}));
vi.mock("./league-offline-result", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("./league-offline-result")>();
  return {
    ...actual,
    async recordOfflineLeagueResult(
      input: Parameters<typeof actual.recordOfflineLeagueResult>[0],
    ) {
      const result = await actual.recordOfflineLeagueResult(input);
      if ("recorded" in result) await fault.afterOfflineResult?.();
      return result;
    },
  };
});

async function fixture(kind: "league" | "cup" | "friendly") {
  const user = (coachName: string) =>
    prisma.user.create({
      data: {
        coachName,
        email: `${randomUUID()}@sheet.test`,
        passwordHash: "fixture",
      },
    });
  const [commish, home, away] = await Promise.all([
    user("Commissaire"),
    user("Domicile"),
    user("Extérieur"),
  ]);
  const team = (ownerId: string, name: string) =>
    prisma.team.create({
      data: { name, ownerId, roster: "human", treasury: 100_000 },
    });
  const [homeTeam, awayTeam] = await Promise.all([
    team(home.id, "Domicile"),
    team(away.id, "Extérieur"),
  ]);
  const homePlayer = await prisma.teamPlayer.create({
    data: {
      teamId: homeTeam.id,
      name: "Marqueur",
      position: "human_lineman",
      number: 1,
      ma: 6,
      st: 3,
      ag: 3,
      pa: 4,
      av: 9,
      skills: "",
    },
  });
  const createPairing = async () => {
    if (kind === "friendly") {
      return prisma.friendlyFixture.create({
        data: { id: "fr_" + randomUUID(), homeTeamId: homeTeam.id, awayTeamId: awayTeam.id, expiresAt: new Date() },
      });
    }
    if (kind === "cup") {
      const cup = await prisma.cup.create({
        data: {
          name: "Coupe",
          creatorId: commish.id,
          sheetEntryMode: "simplified",
          sheetDoubleValidation: true,
          status: "en_cours",
        },
      });
      const round = await prisma.cupRound.create({
        data: { cupId: cup.id, roundNumber: 1 },
      });
      return prisma.cupPairing.create({
        data: {
          roundId: round.id,
          homeTeamId: homeTeam.id,
          awayTeamId: awayTeam.id,
        },
      });
    }
    const league = await prisma.league.create({
      data: { name: "Ligue", creatorId: commish.id },
    });
    const season = await prisma.leagueSeason.create({
      data: {
        leagueId: league.id,
        name: "S1",
        seasonNumber: 1,
        status: "in_progress",
      },
    });
    const round = await prisma.leagueRound.create({
      data: { seasonId: season.id, roundNumber: 1 },
    });
    const participant = (teamId: string) =>
      prisma.leagueParticipant.create({
        data: { teamId, seasonId: season.id },
      });
    const [homeParticipant, awayParticipant] = await Promise.all([
      participant(homeTeam.id),
      participant(awayTeam.id),
    ]);
    return prisma.leaguePairing.create({
      data: {
        roundId: round.id,
        homeParticipantId: homeParticipant.id,
        awayParticipantId: awayParticipant.id,
      },
    });
  };
  const pairing = await createPairing();
  const homeInput = { pairingId: pairing.id, userId: home.id };
  const awayInput = { pairingId: pairing.id, userId: away.id };
  const commishInput = { pairingId: pairing.id, userId: commish.id };
  const sheet = () =>
    prisma.leagueMatchSheet.findUniqueOrThrow({
      where:
        kind === "league"
          ? { pairingId: pairing.id }
          : kind === "friendly" ? { friendlyId: pairing.id } : { cupPairingId: pairing.id },
      include: { events: true },
    });
  return {
    pairing,
    homeInput,
    awayInput,
    commishInput,
    homeTeam,
    awayTeam,
    homePlayer,
    sheet,
  };
}

// Une base jetable initialisée d'après prisma/schema.prisma est fournie
// explicitement par le lanceur. La suite ordinaire ne touche pas à la base.
describe.runIf(process.env.MATCH_SHEET_DB_TEST === "1")(
  "match sheet with a real database",
  () => {
    afterAll(() => prisma.$disconnect());

    it("FDM-07 lie B au domicile, importe une fois et ne rejoue pas après invalidation", async () => {
      const match = await fixture("league");
      const game = await prisma.match.create({
        data: {
          seed: "engine-sheet", mode: "async", status: "active",
          teamSelections: { create: [
            { userId: match.awayInput.userId, teamId: match.awayTeam.id, team: "A", createdAt: new Date(1000) },
            { userId: match.homeInput.userId, teamId: match.homeTeam.id, team: "B", createdAt: new Date(2000) },
          ] },
        },
      });
      const link = { ...match.homeInput, matchId: game.id, contentRevision: 0 };
      await createMatchSheet(match.homeInput);
      await expect(connectEngineSheet({ ...link, userId: "outsider" })).rejects.toMatchObject({ code: "forbidden" });
      await expect(connectEngineSheet(link)).resolves.toEqual({ imported: false });
      await expect(submitByCoach(match.homeInput)).rejects.toMatchObject({code:"sheet_conflict"});
      await prisma.match.update({ where: {id:game.id}, data: {
        status: "ended", turns: { create: {number: 1, payload: { type:"gameplay-move",gameState:{
          score:{teamA:0,teamB:1}, players:[{team:"B",number:1,id:"B1",name:"Marqueur"}],
          matchStats:{ B1:{touchdowns:1} },
        }}} },
      }});
      await finishEngineSheet(game.id);
      await finishEngineSheet(game.id);
      await expect(connectEngineSheet(link)).resolves.toEqual({ imported: true });
      const draft = await match.sheet();
      expect(draft.events).toMatchObject([{ kind:"touchdown",team:"home",actorPlayerId:match.homePlayer.id }]);
      const player = () => prisma.teamPlayer.findUniqueOrThrow({where:{id:match.homePlayer.id}});
      expect((await player()).spp).toBe(0);
      await validateByCommissioner({...match.commishInput,contentRevision:draft.contentRevision});
      await finishEngineSheet(game.id);
      expect((await player()).spp).toBe(3);
      expect(await match.sheet()).toMatchObject({status:"validated",scoreHome:1,scoreAway:0});
      await invalidateMatchSheet(match.commishInput);
      await finishEngineSheet(game.id);
      expect(await match.sheet()).toMatchObject({status:"invalidated",engineMatchId:game.id});
      expect((await match.sheet()).events).toHaveLength(1);
      expect((await player()).spp).toBe(0);
      expect(await prisma.match.findUnique({where:{id:game.id}})).not.toBeNull();
    });

    it("FDM-07 crée automatiquement une seule feuille depuis une partie du calendrier",async()=>{
      vi.stubEnv("FEATURE_FLAGS_FORCE_ENABLED","true");
      try {
        const match=await fixture("league");
        const game=await prisma.match.create({data:{
          seed:"league-engine",mode:"async",status:"ended",leaguePairingId:match.pairing.id,
          teamSelections:{create:[
            {userId:match.homeInput.userId,teamId:match.homeTeam.id,team:"A",createdAt:new Date(1000)},
            {userId:match.awayInput.userId,teamId:match.awayTeam.id,team:"B",createdAt:new Date(2000)},
          ]},
          turns:{create:{number:1,payload:{gameState:{score:{teamA:0,teamB:0},players:[],matchStats:{}}}}},
        }});
        await finishEngineSheet(game.id);
        await finishEngineSheet(game.id);
        expect(await match.sheet()).toMatchObject({status:"draft",engineMatchId:game.id,events:[]});
        expect(await prisma.leagueMatchSheet.count({where:{pairingId:match.pairing.id}})).toBe(1);
        await validateByCommissioner(match.commishInput);
        expect(await prisma.match.count({where:{leaguePairingId:match.pairing.id}})).toBe(1);
        expect(await prisma.match.findUnique({where:{id:game.id}})).toMatchObject({leaguePairingId:null,status:"ended"});
      } finally {vi.unstubAllEnvs()}
    });

    it("FDM-07 refuse un journal manuel et traduit le forfait en coupe",async()=>{
      const match=await fixture("cup");
      const game=await prisma.match.create({data:{
        seed:"cup-engine",mode:"async",status:"ended",forfeitedAt:new Date(),forfeitWinnerSide:"A",
        teamSelections:{create:[
          {userId:match.awayInput.userId,teamId:match.awayTeam.id,team:"A",createdAt:new Date(1000)},
          {userId:match.homeInput.userId,teamId:match.homeTeam.id,team:"B",createdAt:new Date(2000)},
        ]},
      }});
      await createMatchSheet(match.homeInput);
      const event=await addEvent({...match.homeInput,event:{kind:"touchdown",team:"home",actorPlayerId:match.homePlayer.id}});
      const link={...match.homeInput,matchId:game.id};
      await expect(connectEngineSheet({...link,contentRevision:1})).rejects.toMatchObject({code:"sheet_conflict"});
      expect((await match.sheet()).events).toHaveLength(1);
      await removeEvent({...match.homeInput,eventId:event.id});
      await connectEngineSheet({...link,contentRevision:2});
      expect(await match.sheet()).toMatchObject({forfeitSide:"home",events:[],status:"draft"});
    });

    it("sérialise deux changements simultanés sans modifier les signatures", async () => {
      vi.stubEnv("FEATURE_FLAGS_FORCE_ENABLED", "true");
      try {
        const { homeInput, awayInput, commishInput, pairing, sheet } = await fixture("friendly");
        await createMatchSheet(homeInput);
        await expect(sheetClock(pairing.id, commishInput.userId)).rejects.toMatchObject({code:"forbidden"});
        await sheetClock(pairing.id, homeInput.userId, { action:"start", revision:0, mode:"bank", seconds:900, first:"home" });
        const writes = await Promise.allSettled([homeInput, awayInput].map(({userId}) =>
          sheetClock(pairing.id, userId, { action:"next", revision:1 })));
        expect(writes.filter(w => w.status === "fulfilled")).toHaveLength(1);
        expect((await sheetClock(pairing.id, awayInput.userId)).clock).toMatchObject({active:"away",revision:2});
        expect((await sheet()).contentRevision).toBe(0);
        await submitByCoach({...homeInput,contentRevision:0});
        await submitByCoach({...awayInput,contentRevision:0});
        await expect(sheetClock(pairing.id, homeInput.userId,{ action:"next", revision:2 })).rejects.toMatchObject({code:"invalid_status"});
      } finally { vi.unstubAllEnvs(); }
    });

    it("FDM-06 — déduplique avant le contrôle de version et préserve les signatures", async () => {
      const match = await fixture("league");
      const sheet = await createMatchSheet(match.homeInput);
      const event = {
        kind: "touchdown", team: "home", actorPlayerId: match.homePlayer.id,
        mutationId: "offline-td-1",
        offlineBase: { revision: 0, sheetId: sheet.id, userId: match.homeInput.userId },
      } as const;
      const send = () => addEvent({ ...match.homeInput, event });
      const first = await send();
      await expect(send()).resolves.toEqual(first);
      const other = (revision: number) => addEvent({ ...match.awayInput, event: {
        ...event, mutationId: "offline-td-2",
        offlineBase: { ...event.offlineBase, revision, userId: match.awayInput.userId },
      } });
      await expect(other(0)).rejects.toMatchObject({ code: "sheet_content_changed" });
      await submitByCoach({ ...match.homeInput, contentRevision: 1 });
      await expect(other(1)).rejects.toMatchObject({ code: "sheet_content_changed" });
      expect(await match.sheet()).toMatchObject({ status: "submitted_home", contentRevision: 1 });
      await expect(send()).resolves.toEqual(first);
      expect((await match.sheet()).events).toHaveLength(1);
    });

    it("closes private exhibitions on the second signature without changing the roster", async () => {
      vi.stubEnv("FEATURE_FLAGS_FORCE_ENABLED", "true");
      try {
        const match = await fixture("friendly");
        const roster = () => prisma.team.findUniqueOrThrow({ where: { id: match.homeTeam.id }, include: { players: true } });
        const before = await roster();
        const opened = await createMatchSheet(match.homeInput);
        expect((await createMatchSheet(match.awayInput)).id).toBe(opened.id);
        await expect(getMatchSheet(match.commishInput)).rejects.toMatchObject({ code: "forbidden" });
        await expect(validateByCommissioner(match.homeInput)).rejects.toMatchObject({ code: "forbidden" });
        await addEvent({ ...match.homeInput, event: {
          kind: "touchdown", team: "home", actorPlayerId: match.homePlayer.id, mutationId: "friendly-td",
        } });
        await submitByCoach({ ...match.homeInput, contentRevision: 1 });
        expect((await match.sheet()).status).toBe("submitted_home");
        await expect(submitByCoach({ ...match.awayInput, contentRevision: 0 })).rejects.toThrow();
        await submitByCoach({ ...match.awayInput, contentRevision: 1 });
        expect(await match.sheet()).toMatchObject({ status: "validated", scoreHome: 1, scoreAway: 0 });
        await expect(addEvent({ ...match.homeInput, event: {
          kind: "touchdown", team: "home", mutationId: "late-event",
          offlineBase: { revision: 1, sheetId: opened.id, userId: match.homeInput.userId },
        } })).rejects.toMatchObject({ code: "already_validated" });
        await expect(submitByCoach(match.homeInput)).rejects.toThrow();
        expect(await roster()).toEqual(before);
      } finally { vi.unstubAllEnvs(); }
    });

    it("serializes simultaneous opening and submission in a league", async () => {
      const match = await fixture("league");
      const [home, away] = await Promise.all([
        createMatchSheet(match.homeInput),
        createMatchSheet(match.awayInput),
      ]);
      expect(home.id).toBe(away.id);

      await Promise.all([
        submitByCoach({ ...match.homeInput, contentRevision: 0 }),
        submitByCoach({ ...match.awayInput, contentRevision: 0 }),
      ]);
      const approved = await match.sheet();
      expect(approved).toMatchObject({
        status: "both_submitted",
        submittedByHomeAt: expect.any(Date),
        submittedByAwayAt: expect.any(Date),
      });
      await Promise.all([
        unsubmitByCoach(match.homeInput),
        submitByCoach(match.awayInput),
      ]);
      expect(await match.sheet()).toMatchObject({
        status: "submitted_away",
        submittedByHomeAt: null,
        submittedByAwayAt: approved.submittedByAwayAt,
      });
    });

    it("merges the two teams' edits and rejects competing edits to the weather", async () => {
      const match = await fixture("league");
      await createMatchSheet(match.homeInput);
      await Promise.all([
        updatePostMatch({
          ...match.awayInput,
          payload: {
            winningsHomeManual: 40_000,
            base: { winningsHomeManual: null },
          },
        }),
        updatePostMatch({
          ...match.homeInput,
          payload: {
            winningsAwayManual: 50_000,
            base: { winningsAwayManual: null },
          },
        }),
      ]);
      expect(await match.sheet()).toMatchObject({
        winningsHomeManual: 40_000,
        winningsAwayManual: 50_000,
      });

      const base = { weatherTable: null, weather: null };
      const weather = await Promise.allSettled([
        updatePreMatch({
          ...match.homeInput,
          payload: { weatherTable: "classic", weather: "rain", base },
        }),
        updatePreMatch({
          ...match.awayInput,
          payload: { weatherTable: "classic", weather: "sun", base },
        }),
      ]);
      expect(
        weather.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        weather.find((result) => result.status === "rejected"),
      ).toMatchObject({
        reason: { code: "sheet_conflict" },
      });
    });

    it("asks the second coach to confirm a matching action in a simplified cup", async () => {
      const match = await fixture("cup");
      await createMatchSheet(match.homeInput);
      const event = {
        kind: "touchdown",
        team: "home",
        actorPlayerId: match.homePlayer.id,
      } as const;
      const [first, second] = await Promise.allSettled([
        addEvent({
          ...match.homeInput,
          event: { ...event, mutationId: "home-action" },
        }),
        addEvent({
          ...match.awayInput,
          event: { ...event, mutationId: "away-action" },
        }),
      ]);
      const stored = [first, second].find(
        (result) => result.status === "fulfilled",
      );
      expect(
        [first, second].find((result) => result.status === "rejected"),
      ).toMatchObject({
        reason: { code: "sheet_event_duplicate" },
      });
      expect((await match.sheet()).events).toHaveLength(1);
      const winner =
        first.status === "fulfilled" ? match.homeInput : match.awayInput;
      await expect(
        addEvent({
          ...winner,
          event: {
            ...event,
            mutationId:
              first.status === "fulfilled" ? "home-action" : "away-action",
          },
        }),
      ).resolves.toEqual(stored?.value);

      let sheet = await match.sheet();
      await Promise.all([
        submitByCoach({
          ...match.homeInput,
          contentRevision: sheet.contentRevision,
        }),
        submitByCoach({
          ...match.awayInput,
          contentRevision: sheet.contentRevision,
        }),
      ]);
      const concurrent = await Promise.allSettled([
        validateByCommissioner({
          ...match.commishInput,
          contentRevision: sheet.contentRevision,
        }),
        validateByCommissioner({
          ...match.commishInput,
          contentRevision: sheet.contentRevision,
        }),
      ]);
      expect(
        concurrent.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(
        await prisma.localMatch.count({
          where: { cupPairingId: match.pairing.id },
        }),
      ).toBe(1);
      await invalidateMatchSheet(match.commishInput);
      sheet = await match.sheet();
      expect(sheet).toMatchObject({
        status: "invalidated",
        submittedByHomeAt: null,
        submittedByAwayAt: null,
      });
    });

    it("rolls back league points, SPP and treasury with a failed validation, then applies them once", async () => {
      const match = await fixture("league");
      await createMatchSheet(match.homeInput);
      await addEvent({
        ...match.homeInput,
        event: {
          kind: "touchdown",
          team: "home",
          actorPlayerId: match.homePlayer.id,
          mutationId: "league-action",
        },
      });
      const before = await match.sheet();
      fault.afterOfflineResult = async () => {
        throw new Error("forced commit failure");
      };
      try {
        await expect(
          validateByCommissioner({
            ...match.commishInput,
            contentRevision: before.contentRevision,
          }),
        ).rejects.toThrow("forced commit failure");
      } finally {
        fault.afterOfflineResult = undefined;
      }

      const participant = () =>
        prisma.leagueParticipant.findUniqueOrThrow({
          where: { id: match.pairing.homeParticipantId },
        });
      const player = () =>
        prisma.teamPlayer.findUniqueOrThrow({
          where: { id: match.homePlayer.id },
        });
      const team = () =>
        prisma.team.findUniqueOrThrow({ where: { id: match.homeTeam.id } });
      expect(await match.sheet()).toMatchObject({
        status: "draft",
        scoreHome: 0,
      });
      expect(await participant()).toMatchObject({ points: 0, wins: 0 });
      expect(await player()).toMatchObject({ spp: 0 });
      expect(await team()).toMatchObject({ treasury: 100_000 });
      expect(
        await prisma.match.count({
          where: { leaguePairingId: match.pairing.id },
        }),
      ).toBe(0);

      await expect(
        validateByCommissioner({
          ...match.commishInput,
          contentRevision: before.contentRevision,
        }),
      ).resolves.toMatchObject({
        sheet: { status: "validated", scoreHome: 1 },
      });
      await expect(
        validateByCommissioner(match.commishInput),
      ).rejects.toMatchObject({ code: "already_validated" });
      expect(await participant()).toMatchObject({ points: 3, wins: 1 });
      expect(await player()).toMatchObject({ spp: 3 });
      expect(
        await prisma.match.count({
          where: { leaguePairingId: match.pairing.id },
        }),
      ).toBe(1);
    });

    it.runIf(process.env.TEST_SQLITE !== "1")(
      "keeps late journal and form writes outside the committed result",
      async () => {
        const match = await fixture("league");
        await createMatchSheet(match.homeInput);
        const event = await addEvent({
          ...match.homeInput,
          event: {
            kind: "touchdown",
            team: "home",
            mutationId: "before-validation",
          },
        });
        let release!: () => void;
        let signalEffectsWritten!: () => void;
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        const effectsWritten = new Promise<void>((resolve) => {
          signalEffectsWritten = resolve;
        });
        fault.afterOfflineResult = async () => {
          signalEffectsWritten();
          await held;
        };
        const validation = validateByCommissioner(match.commishInput);
        const validationOutcome = Promise.allSettled([validation]);
        try {
          await Promise.race([
            effectsWritten,
            validation.then(() => {
              throw new Error("validation committed before the barrier");
            }),
          ]);
          const late = Promise.allSettled([
            addEvent({
              ...match.awayInput,
              event: {
                kind: "touchdown",
                team: "away",
                mutationId: "late-touchdown",
              },
            }),
            removeEvent({ ...match.homeInput, eventId: event.id }),
            updatePostMatch({
              ...match.awayInput,
              payload: { winningsAwayManual: 99_000 },
            }),
          ]);
          await expect
            .poll(async () => {
              const [row] = await prisma.$queryRaw`
            SELECT COUNT(*)::INTEGER AS waiting
            FROM pg_stat_activity
            WHERE datname = current_database()
              AND wait_event_type = 'Lock'
              AND query LIKE 'UPDATE%"LeagueMatchSheet"%'
          `;
              return row.waiting as number;
            })
            .toBeGreaterThan(0);
          release();
          await expect(validation).resolves.toMatchObject({
            sheet: { scoreHome: 1, scoreAway: 0 },
          });
          for (const result of await late) {
            expect(result).toMatchObject({
              status: "rejected",
              reason: { code: "already_validated" },
            });
          }
          expect(
            (await match.sheet()).events.map(
              (entry: { id: string }) => entry.id,
            ),
          ).toEqual([event.id]);
        } finally {
          release();
          await validationOutcome;
          fault.afterOfflineResult = undefined;
        }
      },
    );
  },
);
