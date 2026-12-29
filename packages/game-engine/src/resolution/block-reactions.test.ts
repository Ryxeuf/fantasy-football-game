import { describe, expect, it, vi } from 'vitest';
import type { GameState, Position, TeamId } from '../core/types';
import {
  applyMove,
  resumeBlockResolution,
  resumeLegacyBlockChoice,
  setup,
  startBlockInjuryResolution,
  startBlockPushResolution,
  startBlockReactionResolution,
} from '../index';
import type { BlockResolutionResult } from './block-resolution';

const command = { type: 'BLOCK', playerId: 'A1', targetId: 'B1' } as const;

function origin(skills: string[], receiver: Position = { x: 13, y: 7 }, hasBall = true): GameState {
  const state = setup();
  state.players = [
    { ...state.players[0], skills: [], st: 3, pos: { x: 10, y: 7 } },
    { ...state.players[2], skills, st: 3, pa: 3, pos: { x: 11, y: 7 }, hasBall },
    { ...state.players[3], skills: [], ag: 3, pos: receiver },
  ];
  state.ball = hasBall ? { x: 11, y: 7 } : { x: 5, y: 5 };
  return state;
}

function rng(...values: number[]) {
  return vi.fn(() => {
    const value = values.shift();
    if (value === undefined) throw new Error('Unexpected random draw');
    return value;
  });
}

function request(state: GameState) {
  return {
    origin: state,
    command,
    commandId: 'reactions-1',
    originRevision: 20,
    format: 'bb11',
  } as const;
}

function wait(result: BlockResolutionResult, rule: string, coach: TeamId = 'B') {
  if (result.status !== 'waiting') throw new Error(JSON.stringify(result));
  expect(result.decision).toMatchObject({ rule, coach });
  return result;
}

function finish(result: BlockResolutionResult) {
  if (result.status !== 'completed') throw new Error(JSON.stringify(result));
  return result;
}

function answer(
  pause: ReturnType<typeof wait>,
  optionId: string,
  samples = rng(),
  coach = pause.decision.coach
) {
  return resumeBlockResolution(
    JSON.parse(JSON.stringify(pause.replay)),
    coach,
    {
      decisionId: pause.decision.id,
      expectedRevision: pause.revision,
      optionId,
    },
    samples
  );
}

function launch(state: GameState, samples = rng()) {
  return startBlockReactionResolution(request(state), 'A', samples);
}

function diePurposes(journal: ReturnType<typeof finish>['journal']) {
  return journal.flatMap(entry => (entry.kind === 'die' ? [entry.spec.purpose] : []));
}

function acceptDumpOff(
  pause: ReturnType<typeof wait>,
  samples: ReturnType<typeof rng>,
  receiverId: string | null = 'B2'
) {
  return resumeLegacyBlockChoice(
    JSON.parse(JSON.stringify(pause.replay)),
    'B',
    {
      decisionId: pause.decision.id,
      expectedRevision: pause.revision,
    },
    { type: 'DUMP_OFF_CHOOSE', passerId: 'B1', receiverId },
    samples
  );
}

describe('Délestage avant les dés', () => {
  it('donne le choix au défenseur et rejoue une passe acceptée avant le blocage', () => {
    const initial = wait(launch(origin(['dump-off'])), 'dump-off');
    expect(initial.replay.engineVersion).toBe('block-v3');
    expect(initial.decision.options).toContainEqual({
      id: 'dump-off:B2',
      kind: 'player',
      playerId: 'B2',
    });
    expect(diePurposes(initial.replay.journal)).toEqual([]);
    expect(answer(initial, 'dump-off:B2', rng(), 'A')).toMatchObject({ code: 'wrong-coach' });
    expect(acceptDumpOff(initial, rng(), 'A1')).toMatchObject({ code: 'invalid-option' });
    const push = wait(acceptDumpOff(initial, rng(0.9, 0.9, 0.35)), 'push-direction', 'A');
    const follow = wait(answer(push, 'push:1,0'), 'follow-up', 'A');
    const result = finish(answer(follow, 'stay'));
    expect(result.state.players.find(player => player.id === 'B2')?.hasBall).toBe(true);
    expect(diePurposes(result.journal)).toEqual(['pass', 'catch', 'block']);
    expect(result.state.pendingDumpOff).toBeUndefined();
  });

  it('poursuit après un refus, avec les seuls dés du blocage', () => {
    const initial = wait(launch(origin(['dump-off'])), 'dump-off');
    const pushed = wait(acceptDumpOff(initial, rng(0.35), null), 'push-direction', 'A');
    expect(pushed.state.players[1].hasBall).toBe(true);
    expect(diePurposes(pushed.replay.journal)).toEqual(['block']);
  });

  it('poursuit après une passe ratée sans turnover ni jet en double', () => {
    const initial = wait(launch(origin(['dump-off'])), 'dump-off');
    const pushed = wait(answer(initial, 'dump-off:B2', rng(0, 0, 0.35)), 'push-direction', 'A');
    expect(pushed.state.isTurnover).toBe(false);
    expect(pushed.state.ball).toEqual({ x: 11, y: 6 });
    expect(diePurposes(pushed.replay.journal)).toEqual(['pass', 'ball-direction', 'block']);
    expect(pushed.state.gameLog.some(entry => entry.type === 'turnover')).toBe(false);
  });

  it('journalise une interception sans arrêter le blocage', () => {
    const state = origin(['dump-off'], { x: 8, y: 7 });
    const initial = wait(launch(state), 'dump-off');
    const push = wait(answer(initial, 'dump-off:B2', rng(0.99, 0.35)), 'push-direction', 'A');
    expect(push.state.players[0].hasBall).toBe(true);
    expect(push.state.isTurnover).toBe(false);
    expect(diePurposes(push.replay.journal)).toEqual(['interception', 'block']);
  });

  it.each([3, 8])('termine le drive si Délestage marque avant le blocage au round %s', turn => {
    const state = origin(['dump-off'], { x: 0, y: 7 });
    state.turn = turn;
    state.halfKickingTeam = 'B';
    state.players[0].pos.x = 3;
    state.players[1].pos.x = 2;
    state.ball = { x: 2, y: 7 };
    const initial = wait(launch(state), 'dump-off');
    const result = finish(answer(initial, 'dump-off:B2', rng(0.9, 0.9)));
    expect(result.state).toMatchObject({
      gamePhase: 'post-td',
      score: { teamB: 1 },
      isTurnover: true,
    });
    expect(diePurposes(result.journal)).toEqual(['pass', 'catch']);
    const next = applyMove(result.state, { type: 'END_TURN' }, () => 0.5);
    if (turn === 8) {
      expect(next).toMatchObject({ gamePhase: 'halftime', half: 2, turn: 1 });
    } else {
      expect(next).toMatchObject({ currentPlayer: 'A', turn: turn + 1 });
    }
  });

  it('la Répulsion peut annuler le blocage avant toute réaction', () => {
    const result = finish(launch(origin(['dump-off', 'trickster', 'foul-appearance']), rng(0)));
    expect(diePurposes(result.journal)).toEqual(['foul-appearance']);
    expect(result.state.players[1].hasBall).toBe(true);
  });

  it('joue le Délestage du second blocage de Frénésie dans le même journal', () => {
    const state = origin(['dump-off'], { x: 15, y: 7 });
    state.players[0].skills = ['frenzy'];
    const push = wait(launch(state, rng(0.35)), 'push-direction', 'A');
    const reaction = wait(answer(push, 'push:1,0'), 'dump-off');
    expect(reaction.state.players[0].pos).toEqual({ x: 11, y: 7 });
    const secondPush = wait(
      answer(reaction, 'dump-off:B2', rng(0.9, 0.9, 0.35)),
      'push-direction',
      'A'
    );
    const result = finish(answer(secondPush, 'push:1,0'));
    expect(diePurposes(result.journal)).toEqual(['block', 'pass', 'catch', 'block']);
    expect(result.state.players.map(player => player.pos.x)).toEqual([12, 13, 15]);
  });
});

describe('Farceur et réactions successives', () => {
  it('recalcule le soutien après placement et libère le joueur croqué', () => {
    const state = origin(['trickster'], { x: 13, y: 7 }, false);
    state.players[1].chompedBy = ['A1'];
    state.players[2].pos = { x: 9, y: 7 };
    const initial = wait(launch(state), 'trickster');
    expect(answer(initial, 'trickster:9,7')).toMatchObject({ code: 'invalid-option' });
    expect(answer(initial, 'trickster:11,7')).toMatchObject({ code: 'invalid-option' });
    const die = wait(answer(initial, 'trickster:10,6', rng(0.35, 0.35)), 'block-die-choice');
    expect(die.state.players[1]).toMatchObject({ pos: { x: 10, y: 6 } });
    expect(die.state.players[1].chompedBy).toBeUndefined();
    expect(die.state.pendingBlock).toMatchObject({
      defensiveAssists: 1,
      totalStrength: 3,
      targetStrength: 4,
    });
  });

  it('réévalue les receveurs après Farceur et garde le même défenseur', () => {
    const state = origin(['trickster', 'dump-off'], { x: 14, y: 7 });
    const both = wait(launch(state), 'block-reaction-order');
    const place = wait(answer(both, 'reaction-trickster'), 'trickster');
    const result = wait(answer(place, 'trickster:9,6', rng(0.35)), 'push-direction', 'A');
    expect(result.state.players[1]).toMatchObject({ id: 'B1', pos: { x: 9, y: 6 }, hasBall: true });
    expect(
      result.replay.journal.filter(entry => entry.kind === 'decision').map(entry => entry.spec.rule)
    ).toEqual(['block-reaction-order', 'trickster', 'push-direction']);
  });

  it('enchaîne Délestage puis Farceur et relit les jets de passe déjà enregistrés', () => {
    const initial = wait(launch(origin(['trickster', 'dump-off'])), 'block-reaction-order');
    const reaction = wait(answer(initial, 'reaction-dump-off'), 'dump-off');
    const place = wait(answer(reaction, 'dump-off:B2', rng(0.9, 0.9)), 'trickster');
    expect(place.state.players[2].hasBall).toBe(true);
    const pushed = wait(answer(place, 'trickster:10,6', rng(0.35)), 'push-direction', 'A');
    expect(diePurposes(pushed.replay.journal)).toEqual(['pass', 'catch', 'block']);
  });

  it('Farceur peut ramasser le ballon en Saison 3 et ouvrir Délestage', () => {
    const state = origin(['trickster', 'dump-off'], { x: 13, y: 7 }, false);
    state.ball = { x: 11, y: 6 };
    const start = wait(launch(state), 'trickster');
    const pickup = wait(answer(start, 'trickster:11,6'), 'trickster-pickup');
    const reaction = wait(answer(pickup, 'trickster-pick-up', rng(0.9)), 'dump-off');
    expect(reaction.state.players[1].hasBall).toBe(true);
    expect(diePurposes(reaction.replay.journal)).toEqual(['trickster-pickup']);
  });

  it('Farceur fait rebondir la balle en Saison 2 avant de poursuivre le blocage', () => {
    const state = {
      ...origin(['trickster'], { x: 13, y: 7 }, false),
      ruleset: 'season_2' as const,
    };
    state.ball = { x: 11, y: 6 };
    const start = wait(launch(state), 'trickster');
    const push = wait(answer(start, 'trickster:11,6', rng(0, 0.35)), 'push-direction', 'A');
    expect(push.state.ball).toEqual({ x: 11, y: 5 });
    expect(diePurposes(push.replay.journal)).toEqual(['ball-direction', 'block']);
  });

  it('Farceur attend le résultat du blocage avant de valider un touchdown', () => {
    const state = origin(['trickster', 'stand-firm']);
    state.players[0].pos.x = 1;
    state.players[1].pos.x = 2;
    state.ball = { x: 2, y: 7 };
    const place = wait(launch(state), 'trickster');
    const stand = wait(answer(place, 'trickster:0,7', rng(0.35)), 'push-skill');
    expect(stand.state.gamePhase).toBe('playing');
    expect(stand.state.score.teamB).toBe(0);
    const result = finish(answer(stand, 'stand-firm'));
    expect(result.state).toMatchObject({ gamePhase: 'post-td', score: { teamB: 1 } });
    expect(diePurposes(result.journal)).toEqual(['block']);
  });

  it('résout le choix d’apothicaire du blocage avant le touchdown de Farceur', () => {
    const state = origin(['trickster']);
    state.players[0].pos.x = 1;
    state.players[1].pos.x = 2;
    state.ball = { x: 2, y: 7 };
    state.apothecaryAvailable.teamA = 1;
    const place = wait(launch(state), 'trickster');
    const apothecary = wait(
      answer(place, 'trickster:0,7', rng(0, 0.99, 0.99, 0.99, 0.99, 0.99)),
      'block-apothecary',
      'A'
    );
    expect(apothecary.state.gamePhase).toBe('playing');
    expect(apothecary.state.score.teamB).toBe(0);
    const result = finish(answer(apothecary, 'decline-block-apothecary'));
    expect(result.state).toMatchObject({ gamePhase: 'post-td', score: { teamB: 1 } });
    expect(result.state.pendingApothecary).toBeUndefined();
  });

  it('Farceur rompt aussi les Croquements appliqués par le joueur replacé', () => {
    const state = origin(['trickster', 'monstrous-mouth', 'block'], { x: 13, y: 7 }, false);
    state.players[0].skills = ['block'];
    state.players[0].chompedBy = ['B1'];
    const place = wait(launch(state), 'trickster');
    const result = finish(answer(place, 'trickster:10,6', rng(0.2)));
    expect(result.state.players[0].chompedBy).toBeUndefined();
  });

  it('empêche un joueur Distrait de répondre et ignore les receveurs hors du terrain', () => {
    const state = origin(['dump-off', 'trickster']);
    state.hypnotizedPlayers = ['B1'];
    const push = wait(launch(state, rng(0.35)), 'push-direction', 'A');
    expect(diePurposes(push.replay.journal)).toEqual(['block']);

    const atEdge = origin(['dump-off'], { x: -1, y: -1 });
    atEdge.players[0].pos = { x: 1, y: 1 };
    atEdge.players[1].pos = { x: 2, y: 1 };
    atEdge.ball = { x: 2, y: 1 };
    wait(launch(atEdge, rng(0.35)), 'push-direction', 'A');
  });

  it('continue de réserver Délestage au moteur historique avec block-v2', () => {
    expect(startBlockPushResolution(request(origin(['dump-off'])), 'A', rng())).toEqual({
      status: 'unsupported',
    });
  });
});

it('Farceur attend Prise sûre avant de reprendre Délestage', () => {
  const state = origin(['trickster', 'dump-off', 'sure-hands'], { x: 13, y: 7 }, false);
  state.ball = { x: 11, y: 6 };
  const start = wait(launch(state), 'trickster');
  const pickup = wait(answer(start, 'trickster:11,6'), 'trickster-pickup');
  const choice = wait(answer(pickup, 'trickster-pick-up', rng(0)), 'sure-hands-reroll');
  const reaction = wait(answer(choice, 'accept-reroll', rng(0.9)), 'dump-off');
  expect(reaction.state.players[1].hasBall).toBe(true);
  expect(diePurposes(reaction.replay.journal)).toEqual(['trickster-pickup', 'trickster-pickup']);
});

describe('Relances de blocage V3', () => {
  function launchSkills(skills: string[], strength = 4, blitz = false) {
    const state = origin([]);
    state.ruleset = 'season_3';
    state.players[0] = { ...state.players[0], skills, st: strength };
    if (blitz) state.declaredBlitzId = 'A1';
    return startBlockInjuryResolution(request(state), 'A', rng(0.2, 0.2));
  }

  it('Pro sur le premier dé de deux faces identiques, réussite sur 3+', () => {
    const choice = wait(launchSkills(['pro']), 'block-skill-reroll', 'A');
    const next = wait(answer(choice, 'pro/0/BOTH_DOWN', rng(0.4, 0.75)), 'block-die-choice', 'A');
    expect(next.state.pendingBlock?.options).toEqual(['POW', 'BOTH_DOWN']);
    expect(answer(next, 'POW').status).toBe('waiting');
    expect(next.state.players[0].usedRerollSkills).toContain('pro');
    expect(diePurposes(next.replay.journal)).toEqual(['block', 'block', 'pro-check', 'block-reroll']);
  });

  it('Pro raté conserve les faces et interdit une autre relance de ce dé', () => {
    const choice = wait(launchSkills(['pro', 'brawler']), 'block-skill-reroll', 'A');
    const next = wait(answer(choice, 'pro/1/BOTH_DOWN', rng(0.2)), 'block-die-choice', 'A');
    expect(next.state.pendingBlock?.options).toEqual(['BOTH_DOWN', 'BOTH_DOWN']);
    expect(next.state.players[0].usedRerollSkills).toContain('pro');
  });

  it('Bagarreur ne change que le dé choisi et reste exclu du Blitz', () => {
    const choice = wait(launchSkills(['brawler']), 'block-skill-reroll', 'A');
    const next = wait(answer(choice, 'brawler/1/BOTH_DOWN', rng(0.75)), 'block-die-choice', 'A');
    expect(next.state.pendingBlock?.options).toEqual(['BOTH_DOWN', 'POW']);
    wait(launchSkills(['brawler'], 4, true), 'block-die-choice', 'A');
  });

  it('refus sans consommation avant le choix adverse', () => {
    const choice = wait(launchSkills(['pro'], 2), 'block-skill-reroll', 'A');
    const next = wait(answer(choice, 'keep-block/BOTH_DOWN/BOTH_DOWN'), 'block-die-choice', 'B');
    expect(next.state.players[0].usedRerollSkills).toBeUndefined();
  });

  it('un seul dé peut aussi être relancé', () => {
    const choice = wait(launchSkills(['brawler'], 3), 'block-skill-reroll', 'A');
    expect(answer(choice, 'brawler/0/BOTH_DOWN', rng(0.4)).status).toBe('waiting');
  });
});

it('Pro utilisé sur Cerveau Lent ne peut pas être utilisé sur le blocage suivant', () => {
  const state = origin([]);
  state.ruleset = 'season_3';
  state.players[0].st = 4;
  state.players[0].skills = ['pro', 'bone-head'];
  const pending = wait(startBlockInjuryResolution(request(state), 'A', rng(0)), 'pro-reroll', 'A');
  const next = wait(answer(pending, 'accept-reroll', rng(.4, .9, .2, .2)), 'block-die-choice', 'A');
  expect(next.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(diePurposes(next.replay.journal)).toEqual(['bone-head', 'pro-check', 'bone-head', 'block', 'block']);
});

it('Pro sur Répulsion avant les dés du blocage', () => {
  const state = origin(['foul-appearance']);
  state.ruleset = 'season_3';
  state.players[0].st = 4;
  state.players[0].skills = ['pro'];
  const pending = wait(startBlockInjuryResolution(request(state), 'A', rng(0)), 'pro-reroll', 'A');
  const next = wait(answer(pending, 'accept-reroll', rng(.4, .9, .2, .2)), 'block-die-choice', 'A');
  expect(next.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(diePurposes(next.replay.journal)).toEqual(['foul-appearance', 'pro-check', 'foul-appearance', 'block', 'block']);
});

it.each([false,true])('Frénésie : le second blocage ne propose Pro que si non consommé (%s)', useFirst => {
  const state = origin([], { x: 15, y: 7 }, false);
  state.ruleset = 'season_3';
  state.players[0].skills = ['pro', 'frenzy'];
  const choice = wait(startBlockInjuryResolution(request(state), 'A', rng(.35)), 'block-skill-reroll', 'A');
  const push = wait(answer(choice, useFirst ? 'pro/0/PUSH_BACK' : 'keep-block/PUSH_BACK',
    useFirst ? rng(.4,.35) : rng()), 'push-direction', 'A');
  const next = answer(push, 'push:1,0', rng(.35));
  if (useFirst) {
    const secondPush = wait(next,'push-direction','A');
    expect(secondPush.state.players[0].usedRerollSkills).toEqual(['pro']);
    expect(diePurposes(secondPush.replay.journal)).toEqual(['block','pro-check','block-reroll','block']);
  } else {
    const optional = wait(next,'block-skill-reroll','A');
    const secondPush = wait(answer(optional,'pro/0/PUSH_BACK',rng(.4,.35)),'push-direction','A');
    expect(secondPush.state.players[0].usedRerollSkills).toEqual(['pro']);
    expect(diePurposes(secondPush.replay.journal)).toEqual(['block','block','pro-check','block-reroll']);
  }
});

function frenzyBlitz(skills: string[] = []) {
  const state = origin([], { x: 15, y: 7 }, false);
  state.ruleset = 'season_3';
  state.players[0] = { ...state.players[0], skills: ['pro','frenzy',...skills], pm: 1, gfiUsed: 0 };
  state.playerActions = { A1: 'MOVE' };
  state.declaredBlitzId = 'A1';
  state.teamBlitzCount = { A: 1, B: 0 };
  state.teamRerolls = { teamA: 0, teamB: 0 };
  return state;
}
function rushPause(state = frenzyBlitz(), value = 0) {
  const first = wait(startBlockInjuryResolution(request(state), 'A', rng(.35)), 'block-skill-reroll', 'A');
  const push = wait(answer(first,'keep-block/PUSH_BACK'), 'push-direction', 'A');
  return answer(push,'push:1,0',rng(value));
}

it('Frénésie en Blitz : le sprint raté propose Pro avant le second bloc, sans repayer le mouvement', () => {
  const rush = wait(rushPause(),'pro-reroll','A');
  expect(rush.state.players[0]).toMatchObject({pm:0,gfiUsed:1,pos:{x:11,y:7}});
  expect(rush.state.pendingFrenzyBlock?.rushPaid).toBe(true);
  expect(diePurposes(rush.replay.journal)).toEqual(['block','rush']);
  expect(answer(rush,'accept-reroll',rng(),'B')).toMatchObject({code:'wrong-coach'});
  const push = wait(answer(rush,'accept-reroll',rng(.4,.9,.35)),'push-direction','A');
  expect(push.state.players[0]).toMatchObject({pm:0,gfiUsed:1,usedRerollSkills:['pro']});
  expect(diePurposes(push.replay.journal)).toEqual(['block','rush','pro-check','rush','block']);
  const done = finish(answer(push,'push:1,0'));
  expect(done.state.players[0].pos).toEqual({x:12,y:7});
  expect(done.state.teamBlitzCount?.A).toBe(1);
});

it('Frénésie : refus d’Appuis sûrs puis Pro sur le même sprint', () => {
  const native = wait(rushPause(frenzyBlitz(['sure-feet'])),'sure-feet-reroll','A');
  const pro = wait(answer(native,'decline-reroll'),'pro-reroll','A');
  expect(diePurposes(pro.replay.journal)).toEqual(['block','rush']);
  const push = wait(answer(pro,'accept-reroll',rng(.4,.9,.35)), 'push-direction','A');
  expect(push.state.players[0].usedRerollSkills).toEqual(['pro']);
});

it('Frénésie : réussite avec Appuis sûrs laisse Pro disponible sur le second bloc', () => {
  const native = wait(rushPause(frenzyBlitz(['sure-feet'])),'sure-feet-reroll','A');
  const second = wait(answer(native,'accept-reroll',rng(.9,.35)),'block-skill-reroll','A');
  expect(second.state.players[0].usedRerollSkills).toEqual(['sure-feet']);
  expect(diePurposes(second.replay.journal)).toEqual(['block','rush','rush','block']);
});

it.each([false,true])('Frénésie : un Pro raté ou une relance ratée interrompt le second bloc (%s)', proSuccess => {
  const state = frenzyBlitz();
  state.teamRerolls.teamA = 1;
  const rush = wait(rushPause(state),'pro-reroll','A');
  // Armure non percée ; aucune relance d'équipe ne doit suivre.
  const done = finish(answer(rush,'accept-reroll',proSuccess ? rng(.4,0,0,0) : rng(0,0,0)));
  expect(done.state.isTurnover).toBe(true);
  expect(done.state.pendingFrenzyBlock).toBeUndefined();
  expect(done.state.teamRerolls.teamA).toBe(1);
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(diePurposes(done.journal).filter(p=>p==='block')).toHaveLength(1);
});

it('Frénésie : un sprint réussi avec la relance d’équipe préserve Pro pour le second bloc', () => {
  const state = frenzyBlitz();
  state.teamRerolls.teamA = 1;
  const rush = wait(rushPause(state),'pro-reroll','A');
  const team = wait(answer(rush,'decline-reroll'),'team-reroll','A');
  const second = wait(answer(team,'accept-reroll',rng(.9,.35)),'block-skill-reroll','A');
  expect(second.state.teamRerolls.teamA).toBe(0);
  expect(second.state.players[0].usedRerollSkills).toBeUndefined();
});

it('Intrépide : Pro peut relancer le dé avant le blocage, sans réutilisation', () => {
  const state = origin([], {x:15,y:7}, false);
  state.ruleset = 'season_3';
  state.players[0].skills = ['pro','dauntless'];
  state.players[0].st = 2;
  state.players[1].st = 4;
  const pending = wait(startBlockInjuryResolution(request(state),'A',rng(0)), 'pro-reroll','A');
  const push = wait(answer(pending,'accept-reroll',rng(.4,.9,.35)), 'push-direction','A');
  expect(push.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(diePurposes(push.replay.journal)).toEqual(['dauntless','pro-check','dauntless','block']);
});

it('les anciens journaux block-v6 restent lisibles', () => {
  const state = origin([], {x:15,y:7}, false);
  state.ruleset = 'season_3';
  state.players[0].skills = ['pro'];
  const pending = wait(startBlockInjuryResolution(request(state),'A',rng(.35)), 'block-skill-reroll','A');
  const saved = {...pending,replay:{...pending.replay,engineVersion:'block-v6'}};
  const push = wait(answer(saved,'keep-block/PUSH_BACK'),'push-direction','A');
  expect(diePurposes(push.replay.journal)).toEqual(['block']);
});

it('Frénésie : un jet Appuis sûrs relancé et raté ne propose ni Pro ni une relance d’équipe', () => {
  const state = frenzyBlitz(['sure-feet']);
  state.teamRerolls.teamA = 1;
  const native = wait(rushPause(state),'sure-feet-reroll','A');
  const done = finish(answer(native,'accept-reroll',rng(0,0,0)));
  expect(done.state.isTurnover).toBe(true);
  expect(done.state.players[0].usedRerollSkills).toEqual(['sure-feet']);
  expect(done.state.teamRerolls.teamA).toBe(1);
  expect(diePurposes(done.journal).filter(p=>p==='block')).toHaveLength(1);
});

it('Frénésie : Pro déjà utilisé pendant le déplacement n’est pas offert sur le bloc ou le sprint', () => {
  const state = frenzyBlitz();
  state.players[0].usedRerollSkills = ['pro'];
  state.teamRerolls.teamA = 1;
  const push = wait(startBlockInjuryResolution(request(state),'A',rng(.35)), 'push-direction','A');
  const team = wait(answer(push,'push:1,0',rng(0)), 'team-reroll','A');
  const secondPush = wait(answer(team,'accept-reroll',rng(.9,.35)), 'push-direction','A');
  expect(secondPush.state.players[0].usedRerollSkills).toEqual(['pro']);
});

it('Frénésie V2 : conserve le parcours historique pour un Blitz déjà déclaré', () => {
  const state = frenzyBlitz();
  state.ruleset = 'season_2';
  expect(startBlockInjuryResolution(request(state),'A',rng())).toEqual({status:'unsupported'});
});
