import { describe, expect, it, vi } from 'vitest';
import {
  applyMove,
  resumeBlockResolution,
  resumeLegacyBlockChoice,
  setup,
  startBlockPushResolution,
  startBlockResolution,
} from '../index';
import type { GameState, Move, Position, TeamId } from '../core/types';
import type { ResolutionResult } from './contracts';

const command = { type: 'BLOCK', playerId: 'A1', targetId: 'B1' } as const;
const push = (direction: Position) => ({ ...command, type: 'PUSH_CHOOSE', direction }) as const;
const follow = (followUp: boolean) => ({ ...command, type: 'FOLLOW_UP_CHOOSE', followUp }) as const;
const pickPush = { ...command, type: 'BLOCK_CHOOSE', result: 'PUSH_BACK' } as const;
const snapshot = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function origin(attackerSkills: string[] = [], defenderSkills: string[] = []): GameState {
  const state = setup();
  state.ball = { x: 4, y: 3 };
  state.players = [
    { ...state.players[0], skills: attackerSkills, pos: { x: 10, y: 7 }, st: 3 },
    { ...state.players[2], skills: defenderSkills, pos: { x: 11, y: 7 }, st: 3 },
  ];
  return state;
}

function rng(...samples: number[]) {
  return vi.fn(() => {
    const sample = samples.shift();
    if (sample === undefined) throw new Error('Unexpected random draw');
    return sample;
  });
}

function start(state: GameState, random: () => number) {
  return startBlockPushResolution(
    { origin: state, command, commandId: 'push-1', originRevision: 10, format: 'bb11' },
    'A',
    random
  );
}

function waiting(result: ResolutionResult | { status: 'unsupported' }) {
  if (result.status !== 'waiting') throw new Error(JSON.stringify(result));
  return result;
}

function completed(result: ResolutionResult | { status: 'unsupported' }) {
  if (result.status !== 'completed') throw new Error(JSON.stringify(result));
  return result;
}

function token(pause: ReturnType<typeof waiting>) {
  return { decisionId: pause.decision.id, expectedRevision: pause.revision };
}

function legacy(
  pause: ReturnType<typeof waiting>,
  move: Move,
  random = rng(),
  actor: TeamId = 'A'
) {
  return resumeLegacyBlockChoice(snapshot(pause.replay), actor, token(pause), move, random);
}

function answer(
  pause: ReturnType<typeof waiting>,
  optionId: string,
  actor: TeamId,
  random = rng()
) {
  return resumeBlockResolution(
    snapshot(pause.replay),
    actor,
    { ...token(pause), optionId },
    random
  );
}

function freeSquare(pause: ReturnType<typeof waiting>, position: Position) {
  const option = pause.decision.options.find(
    item =>
      item.kind === 'square' && item.position.x === position.x && item.position.y === position.y
  );
  if (!option) throw new Error(`Missing square ${JSON.stringify(position)}`);
  return option.id;
}

function fixtureChain(anchored: boolean) {
  const state = origin();
  state.players.push(
    ...[6, 7, 8].map(y => ({
      ...state.players[1],
      id: `wall-${y}`,
      pos: { x: 12, y },
      skills: y === 7 && anchored ? ['stand-firm'] : [],
    }))
  );
  return state;
}

describe('blocage, poussée et poursuite dans un même rejeu', () => {
  it.each([false, true])(
    'reprend deux choix successifs après rechargement (poursuite %s)',
    followUp => {
      const state = origin();
      const initial = waiting(start(state, rng(0.35)));
      expect(initial.decision).toMatchObject({
        rule: 'push-direction',
        coach: 'A',
        required: true,
      });
      expect(initial.replay.engineVersion).toBe('block-v2');
      const afterPush = waiting(legacy(initial, push({ x: 1, y: 0 })));
      expect(afterPush.decision).toMatchObject({ rule: 'follow-up', coach: 'A' });
      expect(afterPush.state.players[1].pos).toEqual({ x: 12, y: 7 });
      const result = completed(legacy(afterPush, follow(followUp)));
      expect(result.state.players[0].pos.x).toBe(followUp ? 11 : 10);
      expect(afterPush.events).toEqual([]);
      expect(result.events).toEqual([]);
      expect(result.journal.filter(entry => entry.kind === 'die')).toHaveLength(1);
      const base = applyMove(state, command, rng(0.35));
      expect(snapshot(result.state)).toEqual(
        snapshot(applyMove(applyMove(base, push({ x: 1, y: 0 }), rng()), follow(followUp), rng()))
      );
    }
  );

  it('rend le choix à l’attaquant après le dé choisi par le défenseur', () => {
    const state = origin();
    state.players[1].st = 4;
    const die = waiting(start(state, rng(0.35, 0.75)));
    expect(die.decision.coach).toBe('B');
    const pushing = waiting(legacy(die, pickPush, rng(), 'B'));
    expect(pushing.decision.coach).toBe('A');
    expect(legacy(pushing, push({ x: 1, y: 0 }), rng(), 'B')).toMatchObject({
      code: 'wrong-coach',
    });
    expect(legacy(pushing, follow(true))).toMatchObject({ code: 'invalid-option' });
    expect(legacy(pushing, push({ x: 0, y: 1 }))).toMatchObject({ code: 'invalid-option' });
    expect(
      resumeBlockResolution(pushing.replay, 'A', { ...token(die), optionId: 'invented' }, rng())
    ).toMatchObject({ code: 'stale-revision' });
  });

  it('déplace une chaîne sans superposer de joueurs', () => {
    const initial = waiting(start(fixtureChain(false), rng(0.35)));
    const chained = waiting(legacy(initial, push({ x: 1, y: 0 })));
    expect(chained.decision).toMatchObject({ rule: 'chain-push-direction', coach: 'A' });
    expect(chained.state.pushPreviewIds?.slice(-1)).toEqual(["wall-7"]);
    expect(chained.state.pushPreviewIds).toHaveLength(3);
    const destination = { x: 13, y: 6 };
    const afterPush = waiting(answer(chained, freeSquare(chained, destination), 'A'));
    expect(afterPush.state.pushPreviewIds).toBeUndefined();
    const result = completed(legacy(afterPush, follow(true)));
    expect(result.state.players.find(p => p.id === 'wall-7')?.pos).toEqual(destination);
    expect(new Set(result.state.players.map(p => `${p.pos.x},${p.pos.y}`)).size).toBe(
      result.state.players.length
    );
  });

  it('une Stabilité acceptée en chaîne empêche toute poursuite sur la case occupée', () => {
    const state = fixtureChain(true);
    const initial = waiting(start(state, rng(0.35)));
    const skill = waiting(legacy(initial, push({ x: 1, y: 0 })));
    expect(skill.decision).toMatchObject({ coach: 'B', rule: 'push-skill' });
    expect(answer(skill, 'stand-firm', 'A')).toMatchObject({ code: 'wrong-coach' });
    const result = completed(answer(skill, 'stand-firm', 'B'));
    expect(result.state.players.map(p => p.pos)).toEqual(state.players.map(p => p.pos));
    expect(result.state.pendingFollowUpChoice).toBeUndefined();
  });

  it('Projection neutralise la Glissade de la cible directe, puis le coach du joueur en chaîne choisit', () => {
    const state = fixtureChain(false);
    state.players[0].skills = ['grab'];
    state.players[1].skills = ['sidestep'];
    const chainedPlayer = state.players.find(player => player.id === 'wall-7');
    if (!chainedPlayer) throw new Error('Missing chain fixture');
    chainedPlayer.skills = ['sidestep'];
    const initial = waiting(start(state, rng(0.35)));
    expect(initial.decision.rule).toBe('push-direction');
    const chained = waiting(legacy(initial, push({ x: 1, y: 0 })));
    expect(chained.decision).toMatchObject({ rule: 'push-skill', coach: 'B' });
    const square = { x: 11, y: 8 };
    const pushed = waiting(answer(chained, freeSquare(chained, square), 'B'));
    const result = completed(legacy(pushed, follow(true)));
    expect(result.state.players.find(player => player.id === 'wall-7')?.pos).toEqual(square);
    expect(
      new Set(result.state.players.map(player => `${player.pos.x},${player.pos.y}`)).size
    ).toBe(result.state.players.length);
  });
});

describe('Frénésie, Stabilité et Glissade Contrôlée', () => {
  it.each(['season_2', 'season_3'] as const)(
    'joue le second bloc malgré Stabilité (%s)',
    ruleset => {
      const state = { ...origin(['frenzy'], ['stand-firm']), ruleset };
      const initial = waiting(start(state, rng(0.35)));
      const next = rng(0.35);
      const second = waiting(answer(initial, 'stand-firm', 'B', next));
      expect(second.decision.id).not.toBe(initial.decision.id);
      const result = completed(answer(second, 'stand-firm', 'B'));
      expect(result.state.players.map(p => p.pos)).toEqual(state.players.map(p => p.pos));
      expect(next).toHaveBeenCalledTimes(1);
      expect(result.journal.filter(entry => entry.kind === 'die')).toHaveLength(2);
    }
  );

  it('la Glissade appartient au défenseur et déclenche la suite de Frénésie', () => {
    const initial = waiting(start(origin(['frenzy', 'block'], ['sidestep']), rng(0.35)));
    expect(initial.decision.coach).toBe('B');
    const square = freeSquare(initial, { x: 10, y: 6 });
    expect(
      initial.decision.options.some(
        option => option.kind === 'square' && option.position.x === 10 && option.position.y === 7
      )
    ).toBe(false);
    const result = completed(answer(initial, square, 'B', rng(0.2, 0, 0)));
    expect(result.state.players[0].pos).toEqual({ x: 11, y: 7 });
    expect(result.state.players[1].stunned).toBe(true);
    expect(
      result.journal.filter(entry => entry.kind === 'die' && entry.spec.purpose === 'block')
    ).toHaveLength(2);
  });

  it('la Glissade évite la foule avant le jet d’armure sur Défenseur Plaqué', () => {
    const state = origin([], ['sidestep']);
    state.players[0].pos.x = 24;
    state.players[1].pos.x = 25;
    const initial = waiting(start(state, rng(0.75)));
    const square = freeSquare(initial, { x: 25, y: 8 });
    const after = waiting(answer(initial, square, 'B'));
    expect(after.state.players[1]).toMatchObject({ pos: { x: 25, y: 8 }, stunned: true });
    expect(after.decision.rule).toBe('follow-up');
    const result = completed(legacy(after, follow(true), rng(0, 0)));
    expect(
      result.journal.filter(entry => entry.kind === 'die').map(entry => entry.spec.purpose)
    ).toEqual(['block', 'armour', 'armour']);
  });

  it('une sortie dans le public sur Défenseur Plaqué exclut le jet d’armure', () => {
    const state = origin();
    state.players[0].pos.x = 24;
    state.players[1].pos.x = 25;
    const paused = waiting(start(state, rng(0.75)));
    expect(paused.state.players[1].pos).toEqual({ x: -1, y: -1 });
    expect(paused.replay.journal.filter(entry => entry.kind === 'die')).toHaveLength(1);
    const result = completed(legacy(paused, follow(true), rng(0, 0)));
    expect(result.state.players[1].state).toBe('knocked_out');
    expect(
      result.journal.filter(entry => entry.kind === 'die').map(entry => entry.spec.purpose)
    ).toEqual(['block', 'crowd-injury', 'crowd-injury']);
    expect(result.state.players[0].pos).toEqual({ x: 25, y: 7 });
  });

  it.each(['season_2', 'season_3'] as const)(
    'le public remet en jeu le ballon sans poursuite (%s)',
    ruleset => {
      const state = { ...origin(), ruleset };
      state.players[0].pos.x = 24;
      state.players[1].pos.x = 25;
      state.players[1].hasBall = true;
      state.ball = { ...state.players[1].pos };
      const paused = waiting(start(state, rng(0.35)));
      const result = completed(legacy(paused, follow(false), rng(0, 0, 0.5, 0, 0.2, 0)));
      expect(result.state.ball).toEqual(ruleset === 'season_2' ? { x: 22, y: 6 } : { x: 23, y: 7 });
      const purposes = result.journal.flatMap(entry =>
        entry.kind === 'die' ? [entry.spec.purpose] : []
      );
      expect(purposes.slice(3, 6)).toEqual([
        'throw-in-direction',
        'throw-in-distance',
        'throw-in-distance',
      ]);
      expect(purposes.includes('ball-direction')).toBe(ruleset === 'season_2');
    }
  );

  it('la sortie en chaîne du porteur de l’équipe active entraîne un turnover après la remise en jeu', () => {
    const state = fixtureChain(false);
    state.players[0].skills = ['frenzy'];
    state.players.forEach(player => {
      player.pos.x += 13;
    });
    const carrier = state.players.find(player => player.id === 'wall-7');
    if (!carrier) throw new Error('Missing chain fixture');
    carrier.team = 'A';
    carrier.hasBall = true;
    state.ball = { ...carrier.pos };
    const initial = waiting(start(state, rng(0.35)));
    const result = completed(legacy(initial, push({ x: 1, y: 0 }), rng(0, 0, 0.5, 0, 0.2)));
    expect(result.state).toMatchObject({ isTurnover: true, ball: { x: 23, y: 7 } });
    expect(result.state.pendingFrenzyBlock).toBeUndefined();
  });

  it.each(['season_2', 'season_3'] as const)(
    'applique le turnover de sortie pour un coéquipier sans ballon (%s)',
    ruleset => {
      const state = { ...fixtureChain(false), ruleset };
      state.players.forEach(player => {
        player.pos.x += 13;
      });
      const chained = state.players.find(player => player.id === 'wall-7');
      if (!chained) throw new Error('Missing chain fixture');
      chained.team = 'A';
      const initial = waiting(start(state, rng(0.35)));
      const pushed = waiting(legacy(initial, push({ x: 1, y: 0 })));
      const result = completed(legacy(pushed, follow(false), rng(0, 0)));
      expect(result.state.isTurnover).toBe(ruleset === 'season_3');
    }
  );

  it.each(['season_2', 'season_3'] as const)(
    'traite la touche quand deux destinations sont occupées (%s)',
    ruleset => {
      const state = { ...fixtureChain(false), ruleset };
      state.players = state.players.filter(player => player.pos.y >= 7);
      state.players.forEach(player => {
        player.pos.y -= 7;
      });
      const paused = waiting(start(state, rng(0.35)));
      expect(paused.decision.rule).toBe(ruleset === 'season_3' ? 'follow-up' : 'push-direction');
      if (ruleset === 'season_3') {
        const result = completed(legacy(paused, follow(false), rng(0, 0)));
        expect(result.state.players[1].state).toBe('knocked_out');
      }
    }
  );

  it('résout l’apothicaire d’une poussée en chaîne avant le second bloc de Frénésie', () => {
    const state = fixtureChain(false);
    state.players[0].skills = ['frenzy'];
    state.apothecaryAvailable.teamB = 1;
    state.players.forEach(player => {
      player.pos.x += 13;
    });
    const paused = waiting(start(state, rng(0.35)));
    const casualty = waiting(legacy(paused, push({ x: 1, y: 0 }), rng(0.99, 0.99, 0)));
    expect(casualty.decision).toMatchObject({ rule: 'crowd-apothecary', coach: 'B' });
    const second = waiting(answer(casualty, 'use-apothecary', 'B', rng(0, 0.35, 0.35)));
    expect(second.decision.rule).toBe('block-die-choice');
    expect(second.state.pendingApothecary).toBeUndefined();
    expect(second.state.dugouts.teamB.zones.reserves.players).toContain('wall-7');
    expect(
      second.replay.journal.some(
        entry => entry.kind === 'die' && entry.spec.purpose === 'apothecary-casualty'
      )
    ).toBe(true);
  });

  it('réserve au parcours historique une Frénésie qui pourrait ouvrir un Délestage au second bloc', () => {
    const random = rng();
    expect(start(origin(['frenzy'], ['dump-off']), random)).toEqual({ status: 'unsupported' });
    expect(random).toHaveBeenCalledTimes(0);
  });

  it('un porteur repoussé dans son en-but adverse termine le drive avant la poursuite', () => {
    const state = origin(['frenzy']);
    state.players[0].pos.x = 2;
    state.players[1].pos.x = 1;
    state.players[1].hasBall = true;
    state.ball = { ...state.players[1].pos };
    const paused = waiting(start(state, rng(0.35)));
    const result = completed(legacy(paused, push({ x: -1, y: 0 })));
    expect(result.state).toMatchObject({ gamePhase: 'post-td', score: { teamB: 1 } });
    expect(result.state.players[0].pos.x).toBe(2);
    expect(result.state.pendingFrenzyBlock).toBeUndefined();
  });

  it('le second blocage de Frénésie utilise son propre pool et poursuit après sa deuxième poussée', () => {
    const state = origin(['frenzy']);
    state.players[0].st = 4;
    const first = waiting(start(state, rng(0.35, 0.75)));
    const firstPush = waiting(legacy(first, pickPush));
    const second = waiting(legacy(firstPush, push({ x: 1, y: 0 }), rng(0.35, 0.35)));
    expect(second.decision).toMatchObject({ rule: 'block-die-choice', coach: 'A' });
    expect(second.decision.id).not.toBe(first.decision.id);
    expect(second.decision.options.map(option => option.id)).toEqual(['PUSH_BACK', 'PUSH_BACK/1']);
    const secondPush = waiting(answer(second, 'PUSH_BACK/1', 'A'));
    const result = completed(legacy(secondPush, push({ x: 1, y: 0 })));
    expect(result.state.players.map(player => player.pos.x)).toEqual([12, 13]);
    expect(result.journal.filter(entry => entry.kind === 'die')).toHaveLength(4);
  });

  it('le défenseur peut empêcher la poursuite de Frénésie avec Fend', () => {
    const initial = waiting(start(origin(['frenzy'], ['fend']), rng(0.35)));
    const reaction = waiting(legacy(initial, push({ x: 1, y: 0 })));
    expect(reaction.decision).toMatchObject({ rule: 'push-fend', coach: 'B', required: false });
    expect(legacy(reaction, follow(false), rng(), 'B')).toMatchObject({ code: 'invalid-option' });
    const result = completed(answer(reaction, 'fend', 'B'));
    expect(result.state.players.map(player => player.pos.x)).toEqual([10, 12]);
    expect(result.journal.filter(entry => entry.kind === 'die')).toHaveLength(1);
  });

  it.each(['season_2', 'season_3'] as const)(
    'résout Arracher le Ballon sur Stabilité selon l’édition (%s)',
    ruleset => {
      const state = { ...origin(['strip-ball'], ['stand-firm']), ruleset };
      state.players[1].hasBall = true;
      state.ball = { ...state.players[1].pos };
      const initial = waiting(start(state, rng(0.35)));
      const result = completed(answer(initial, 'stand-firm', 'B', rng(0)));
      expect(result.state.players[1].hasBall).toBe(ruleset === 'season_3');
      expect(result.state.ball).toEqual({ x: 11, y: ruleset === 'season_2' ? 6 : 7 });
    }
  );

  it('une ancienne résolution block-v1 rend toujours sa poussée au dispatcher historique', () => {
    const state = origin();
    state.players[0].st = 4;
    const old = waiting(
      startBlockResolution(
        { origin: state, command, commandId: 'old', originRevision: 4, format: 'bb11' },
        'A',
        rng(0.35, 0.75)
      )
    );
    const result = completed(legacy(old, pickPush));
    expect(result.state.pendingPushChoice).toBeDefined();
    expect(old.replay.engineVersion).toBe('block-v1');
  });
});

it('ENGINE-04 — ne superpose pas les joueurs si la cible est restée en place', () => {
  const state = origin();
  state.pendingFollowUpChoice = {
    attackerId: 'A1',
    targetId: 'B1',
    targetOldPosition: { x: 11, y: 7 },
    targetNewPosition: { x: 12, y: 7 },
  };
  const result = applyMove(state, follow(true), rng());
  expect(result.pendingFollowUpChoice).toBeUndefined();
  expect(result.players.map(p => p.pos)).toEqual([{ x: 10, y: 7 }, { x: 11, y: 7 }]);
});
