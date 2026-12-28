/**
 * S27.8.10 — Smoke tests pour les handlers block-related extraits dans
 * `actions/block-action.ts`.
 *
 * Le comportement metier complet de `handleBlock`, du Multiple Block et du
 * Frenzy second bloc est deja couvert par les tests d'integration
 * (`applyMove` + `mechanics/multiple-block.test.ts` + `mechanics/blocking.test.ts`).
 *
 * Ces smoke tests verifient uniquement que :
 *  1. les exports nouvellement publics existent et sont des fonctions,
 *  2. les gates triviales rendent l'etat inchange (no-op safe quand le
 *     pending flag n'est pas present, quand l'attaquant n'existe pas,
 *     etc.),
 *  3. l'extraction n'introduit pas de cycle d'import (le simple fait
 *     d'importer ce module sans erreur sert de garde-fou).
 */

import { describe, it, expect } from "vitest";
import { applyMove } from "./actions";
import type { GameState, Player, RNG } from "../core/types";
import {
  handleBlock,
  handleMultiBlock,
  resolveFrenzyBlock,
  resolveMultipleBlock,
} from "./block-action";

const rng: RNG = () => 0.5;

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: "p",
    team: "A",
    pos: { x: 0, y: 0 },
    name: "P",
    number: 1,
    position: "Lineman",
    ma: 6,
    st: 3,
    ag: 3,
    pa: 4,
    av: 8,
    skills: [],
    pm: 6,
    ...overrides,
  };
}

function makeState(players: Player[]): GameState {
  return {
    width: 26,
    height: 15,
    players,
    currentPlayer: "A",
    turn: 1,
    selectedPlayerId: null,
    isTurnover: false,
    apothecaryAvailable: { teamA: 1, teamB: 1 },
    dugouts: {
      teamA: { reserves: [], ko: [], casualties: [] },
      teamB: { reserves: [], ko: [], casualties: [] },
    },
    gamePhase: "playing",
    half: 1,
    score: { teamA: 0, teamB: 0 },
    teamNames: { teamA: "A", teamB: "B" },
    teamRosters: { teamA: "skaven", teamB: "human" },
    pm: 0,
    gameLog: [],
    playerActions: {},
    teamBlitzCount: { A: 0, B: 0 },
    teamFoulCount: { A: 0, B: 0 },
    matchStats: {},
  } as unknown as GameState;
}

describe("S27.8.10 — block-action exports", () => {
  it("expose les 4 handlers block-related", () => {
    expect(typeof handleBlock).toBe("function");
    expect(typeof handleMultiBlock).toBe("function");
    expect(typeof resolveFrenzyBlock).toBe("function");
    expect(typeof resolveMultipleBlock).toBe("function");
  });
});

describe("resolveFrenzyBlock — gates", () => {
  it("retourne l'etat inchange si pas de pendingFrenzyBlock", () => {
    const state = makeState([makePlayer({ id: "A1" })]);
    const result = resolveFrenzyBlock(state, rng);
    expect(result).toBe(state);
  });

  it("attend la fin du push choice avant de resoudre", () => {
    const state: GameState = {
      ...makeState([makePlayer({ id: "A1" }), makePlayer({ id: "B1", team: "B", pos: { x: 1, y: 0 } })]),
      pendingFrenzyBlock: { attackerId: "A1", targetId: "B1" },
      pendingPushChoice: {
        attackerId: "A1",
        targetId: "B1",
        from: { x: 0, y: 0 },
        squares: [{ x: 1, y: 0 }],
      },
    } as unknown as GameState;
    const result = resolveFrenzyBlock(state, rng);
    // Pending choice toujours present : on ne resout pas.
    expect(result).toBe(state);
  });

  it("attend la fin du follow-up choice avant de resoudre", () => {
    const state: GameState = {
      ...makeState([makePlayer({ id: "A1" }), makePlayer({ id: "B1", team: "B", pos: { x: 1, y: 0 } })]),
      pendingFrenzyBlock: { attackerId: "A1", targetId: "B1" },
      pendingFollowUpChoice: {
        attackerId: "A1",
        targetId: "B1",
        from: { x: 0, y: 0 },
        to: { x: 1, y: 0 },
      },
    } as unknown as GameState;
    const result = resolveFrenzyBlock(state, rng);
    expect(result).toBe(state);
  });

  it("nettoie le pending si attaquant ou cible introuvable", () => {
    const state: GameState = {
      ...makeState([makePlayer({ id: "A1" })]),
      pendingFrenzyBlock: { attackerId: "A1", targetId: "GHOST" },
    } as unknown as GameState;
    const result = resolveFrenzyBlock(state, rng);
    expect(result.pendingFrenzyBlock).toBeUndefined();
  });

  it("nettoie le pending si non-adjacent (annule le 2e bloc)", () => {
    const attacker = makePlayer({ id: "A1", pos: { x: 0, y: 0 } });
    const target = makePlayer({ id: "B1", team: "B", pos: { x: 5, y: 5 } });
    const state: GameState = {
      ...makeState([attacker, target]),
      pendingFrenzyBlock: { attackerId: "A1", targetId: "B1" },
    } as unknown as GameState;
    const result = resolveFrenzyBlock(state, rng);
    expect(result.pendingFrenzyBlock).toBeUndefined();
  });
});

describe("resolveMultipleBlock — gates", () => {
  it("retourne l'etat inchange si pas de pendingMultipleBlock", () => {
    const state = makeState([makePlayer({ id: "A1" })]);
    const result = resolveMultipleBlock(state, rng);
    expect(result).toBe(state);
  });

  it("attend la fin du pendingBlock avant de resoudre", () => {
    const state: GameState = {
      ...makeState([makePlayer({ id: "A1" })]),
      pendingMultipleBlock: { attackerId: "A1", secondTargetId: "B2" },
      pendingBlock: {
        attackerId: "A1",
        targetId: "B1",
        options: ["push"],
        chooser: "attacker",
        offensiveAssists: 0,
        defensiveAssists: 0,
        totalStrength: 3,
        targetStrength: 3,
      },
    } as unknown as GameState;
    const result = resolveMultipleBlock(state, rng);
    expect(result).toBe(state);
  });

  it("nettoie le flag si secondTargetId absent (sequence terminee)", () => {
    const state: GameState = {
      ...makeState([makePlayer({ id: "A1" })]),
      pendingMultipleBlock: { attackerId: "A1", secondTargetId: undefined },
    } as unknown as GameState;
    const result = resolveMultipleBlock(state, rng);
    expect(result.pendingMultipleBlock).toBeUndefined();
  });

  it("nettoie le flag sur turnover (pas de second bloc)", () => {
    const attacker = makePlayer({ id: "A1", pos: { x: 0, y: 0 } });
    const target = makePlayer({ id: "B2", team: "B", pos: { x: 1, y: 0 } });
    const state: GameState = {
      ...makeState([attacker, target]),
      isTurnover: true,
      pendingMultipleBlock: { attackerId: "A1", secondTargetId: "B2" },
    } as unknown as GameState;
    const result = resolveMultipleBlock(state, rng);
    expect(result.pendingMultipleBlock).toBeUndefined();
  });

  it("logge l'annulation et nettoie si non-adjacent", () => {
    const attacker = makePlayer({ id: "A1", pos: { x: 0, y: 0 } });
    const target = makePlayer({ id: "B2", team: "B", pos: { x: 8, y: 8 } });
    const state: GameState = {
      ...makeState([attacker, target]),
      pendingMultipleBlock: { attackerId: "A1", secondTargetId: "B2" },
    } as unknown as GameState;
    const result = resolveMultipleBlock(state, rng);
    expect(result.pendingMultipleBlock).toBeUndefined();
    expect(result.gameLog.some((e) => /Multiple|hors de portee/.test(e.message))).toBe(true);
  });
});

describe("handleMultiBlock — gates", () => {
  it("retourne l'etat inchange si l'attaquant n'existe pas", () => {
    const state = makeState([makePlayer({ id: "A1" })]);
    const result = handleMultiBlock(
      state,
      {
        type: "MULTI_BLOCK",
        playerId: "GHOST",
        firstTargetId: "B1",
        secondTargetId: "B2",
      },
      rng,
    );
    // Sans canPerformMultipleBlock OK, on retourne l'etat tel quel.
    expect(result).toBe(state);
  });

  it("retourne l'etat inchange (no-op) si Multiple Block non legal sans skill", () => {
    // Attaquant sans skill 'multiple-block' : la mecanique gate refuse.
    const attacker = makePlayer({
      id: "A1",
      team: "A",
      skills: [],
      pos: { x: 0, y: 0 },
    });
    const target1 = makePlayer({ id: "B1", team: "B", pos: { x: 1, y: 0 } });
    const target2 = makePlayer({ id: "B2", team: "B", pos: { x: 0, y: 1 } });
    const state = makeState([attacker, target1, target2]);
    const result = handleMultiBlock(
      state,
      {
        type: "MULTI_BLOCK",
        playerId: "A1",
        firstTargetId: "B1",
        secondTargetId: "B2",
      },
      rng,
    );
    // canPerformMultipleBlock retourne false (sans skill) -> no-op
    expect(result).toBe(state);
    expect(result.pendingMultipleBlock).toBeUndefined();
  });
});

describe("Rat Ogre — Frénésie pendant un Blitz déclaré", () => {
  function afterApproach(pm: number, gfiUsed = 0): GameState {
    return {
      ...makeState([
        makePlayer({ id: "A1", skills: ["frenzy"], st: 5, pm, gfiUsed, pos: { x: 8, y: 7 } }),
        makePlayer({ id: "B1", team: "B", st: 3, pos: { x: 9, y: 7 } }),
      ]),
      playerActions: { A1: "MOVE" }, declaredBlitzId: "A1", teamBlitzCount: { A: 1, B: 0 },
      teamRerolls: { teamA: 1, teamB: 0 },
    };
  }
  const action = { playerId: "A1", targetId: "B1" };
  function push(state: GameState, roll: RNG) {
    const chosen = applyMove(state, { ...action, type: "BLOCK_CHOOSE", result: "PUSH_BACK" }, roll);
    expect(chosen.pendingPushChoice).toBeDefined();
    return applyMove(chosen, { ...action, type: "PUSH_CHOOSE", direction: { x: 1, y: 0 } }, roll);
  }
  it.each([1, 2, 3])("charges each block once with %i PM and follows twice", pm => {
    const purposes: string[] = [];
    const roll: RNG = () => 0.45;
    roll.observeDie = (_v, _f, purpose) => purposes.push(purpose);
    const first = applyMove(afterApproach(pm), { ...action, type: "BLOCK" }, roll);
    expect(first.players[0].pm).toBe(pm - 1);
    const second = push(first, roll);
    expect(second.pendingBlock?.options).toHaveLength(2);
    expect(second.players[0].pm).toBe(Math.max(0, pm - 2));
    expect(second.players[0].gfiUsed).toBe(pm === 1 ? 1 : 0);
    expect(second.playerActions?.A1).toBe("BLITZ");
    expect(second.teamBlitzCount.A).toBe(1);
    expect(purposes).toEqual(["block", "block", ...(pm === 1 ? ["rush"] : []),
      "frenzy-block", "frenzy-block"]);
    const done = push(second, roll);
    expect(done.pendingBlock).toBeUndefined();
    expect(done.pendingFollowUpChoice).toBeUndefined();
    expect(done.players[0].pos).toEqual({ x: 10, y: 7 });
    expect(done.players[0].pm).toBe(Math.max(0, pm - 2));
    expect(purposes.filter(p => p === "frenzy-block")).toHaveLength(2);
  });
  it("explains an exhausted sprint budget without announcing a phantom roll", () => {
    const first = applyMove(afterApproach(1, 2), { ...action, type: "BLOCK" }, () => 0.45);
    const done = push(first, () => { throw new Error("extra roll"); });
    expect(done.pendingBlock).toBeUndefined();
    expect(done.gameLog.some(l => l.message.includes("aucun PM ni sprint"))).toBe(true);
  });
  it("waits for the sprint reroll, then resumes without charging again", () => {
    const first = applyMove(afterApproach(1), { ...action, type: "BLOCK" }, () => 0.45);
    const waiting = push(first, () => 0);
    expect(waiting.pendingReroll?.rollType).toBe("gfi");
    expect(waiting.pendingBlock).toBeUndefined();
    const resumed = applyMove(waiting, { type: "REROLL_CHOOSE", useReroll: true }, () => 0.45);
    expect(resumed.pendingBlock?.options).toHaveLength(2);
    expect(resumed.players[0].gfiUsed).toBe(1);
    const fallen = applyMove(waiting, { type: "REROLL_CHOOSE", useReroll: false }, () => 0);
    expect(fallen.isTurnover).toBe(true);
    expect(fallen.pendingBlock).toBeUndefined();
    expect(fallen.pendingFrenzyBlock).toBeUndefined();
  });
});
