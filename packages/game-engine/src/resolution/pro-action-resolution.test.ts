import { describe, expect, it, vi } from 'vitest';
import { setup } from '../core/game-state';
import type { GameState } from '../core/types';
import { startProActionResolution, resumeProActionResolution, type ProActionMove } from './pro-action-resolution';
import type { ResolutionResult } from './contracts';

function fixture(skills: string[]): GameState {
  const state = setup();
  state.ruleset = 'season_3';
  state.ball = { x: 2, y: 2 };
  state.players = [
    { ...state.players[0], skills: ['pro', ...skills], pos: { x: 6, y: 5 }, ag: 3, pa: 3, pm: 6 },
    { ...state.players[1], skills: [], pos: { x: 10, y: 5 }, ag: 3 },
    { ...state.players[2], skills: [], pos: { x: 20, y: 10 } },
  ];
  return state;
}
function samples(...values: number[]) {
  return vi.fn(() => {
    const value = values.shift();
    if (value === undefined) throw Error('Dé supplémentaire inattendu');
    return value;
  });
}
function start(origin: GameState, command: ProActionMove, rng: () => number) {
  return startProActionResolution({ origin, command, commandId: 'pro-action', originRevision: 10, format: 'bb11' }, 'A', rng);
}
function waiting(result: ResolutionResult | { status: 'unsupported' }, rule = 'pro-reroll') {
  if (result.status !== 'waiting') throw Error(result.status);
  expect(result.decision).toMatchObject({ rule, coach: 'A' });
  return result;
}
function resume(result: ReturnType<typeof waiting>, accept: boolean, rng: () => number, coach: 'A' | 'B' = 'A') {
  return resumeProActionResolution(JSON.parse(JSON.stringify(result.replay)), coach, {
    decisionId: result.decision.id, expectedRevision: result.revision, optionId: accept ? 'accept-reroll' : 'decline-reroll',
  }, rng);
}
function completed(result: ResolutionResult) {
  if (result.status !== 'completed') throw Error(result.status);
  return result;
}

describe('Pro V3 sur activation', () => {
  it.each(['bone-head', 'really-stupid', 'wild-animal', 'animal-savagery', 'take-root', 'bloodlust'])('%s attend le choix puis applique le jet relancé', skill => {
    const origin = fixture([skill]);
    const command = { type: 'MOVE', playerId: 'A1', to: { x: 7, y: 5 } } as const;
    const pending = waiting(start(origin, command, samples(0)));
    expect(pending.state.players[0].pos).toEqual(origin.players[0].pos);
    expect(pending.state.players[0].usedRerollSkills).toBeUndefined();
    const rng = samples(.4, .9);
    expect(resume(pending, true, rng, 'B')).toMatchObject({ status: 'rejected', code: 'wrong-coach' });
    expect(rng).not.toHaveBeenCalled();
    const done = completed(resume(pending, true, rng));
    expect(done.state.players[0]).toMatchObject({ pos: command.to, usedRerollSkills: ['pro'] });
    expect(done.state.teamRerolls).toEqual(origin.teamRerolls);
    expect(done.state.isTurnover).toBe(false);
    expect(rng).toHaveBeenCalledTimes(2);
  });

  it('un Pro raté consume son usage mais ne lance pas un autre dé', () => {
    const origin = fixture(['bone-head']);
    const pending = waiting(start(origin, { type: 'DECLARE_MOVE', playerId: 'A1' }, samples(0)));
    const done = completed(resume(pending, true, samples(.1)));
    expect(done.state.players[0]).toMatchObject({ pm: 0, usedRerollSkills: ['pro'] });
    expect(done.state.isTurnover).toBe(false);
    expect(done.state.teamRerolls).toEqual(origin.teamRerolls);
  });

  it('utilisation lors de la déclaration sans déplacer le joueur', () => {
    const origin = fixture(['bone-head']);
    const pending = waiting(start(origin, { type: 'DECLARE_MOVE', playerId: 'A1' }, samples(0)));
    const done = completed(resume(pending, true, samples(.4, .9)));
    expect(done.state.playerActions?.A1).toBe('MOVE');
    expect(done.state.players[0].pos).toEqual(origin.players[0].pos);
    expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  });
});

it('Pro V3 sur un saut : une seule dépense de mouvement puis ramassage éventuel', () => {
  const origin = fixture(['leap']);
  const command = { type: 'LEAP', playerId: 'A1', to: { x: 8, y: 5 } } as const;
  const pending = waiting(start(origin, command, samples(0)));
  const done = completed(resume(pending, true, samples(.4, .9)));
  expect(done.state.players[0]).toMatchObject({ pos: command.to, pm: 4, usedRerollSkills: ['pro'] });
  const dice = done.journal.flatMap(entry => entry.kind === 'die' ? [entry.spec.purpose] : []);
  expect(dice).toEqual(['leap', 'pro-check', 'leap']);
});

function passFixture(skills: string[] = []) {
  const state = fixture(skills);
  state.players[0].hasBall = true;
  state.ball = state.players[0].pos;
  return state;
}
const pass = { type: 'PASS', playerId: 'A1', targetId: 'A2' } as const;

it('Pro V3 sur la passe : la possession reste visible, puis la réception est distincte', () => {
  const origin = passFixture();
  const pending = waiting(start(origin, pass, samples(0)));
  expect(pending.state.players[0].hasBall).toBe(true);
  const done = completed(resume(pending, true, samples(.4, .9, .9)));
  expect(done.state.players[1].hasBall).toBe(true);
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(done.journal.flatMap(entry => entry.kind === 'die' ? [entry.spec.purpose] : [])).toEqual(['pass', 'pro-check', 'pass', 'catch']);
});

it('le coach peut refuser Passe puis utiliser Pro sur le même dé', () => {
  const origin = passFixture(['pass']);
  const pending = waiting(start(origin, pass, samples(.2)), 'pass-reroll');
  const pro = waiting(resume(pending, false, samples()));
  const done = completed(resume(pro, true, samples(.4, .9, .9)));
  expect(done.state.players[1].hasBall).toBe(true);
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
});

it('une relance Passe acceptée ne propose pas Pro sur son échec', () => {
  const origin = passFixture(['pass']);
  const pending = waiting(start(origin, pass, samples(.2)), 'pass-reroll');
  const done = resume(pending, true, () => .2);
  expect(done.status).toBe('completed');
  if (done.status !== 'completed') throw Error(done.status);
  expect(done.state.players[0].usedRerollSkills).toBeUndefined();
  expect(done.journal.some(entry => entry.kind === 'decision' && entry.spec.rule === 'pro-reroll')).toBe(false);
});

it('l’activation dépense Pro avant le saut et la passe, et les receveurs ne peuvent pas l’utiliser', () => {
  const origin = passFixture(['bone-head']);
  origin.players[1].skills = ['pro'];
  const pending = waiting(start(origin, pass, samples(0)));
  const done = resume(pending, true, samples(.4, .9, .9, .9));
  expect(done.status).toBe('completed');
  if (done.status !== 'completed') throw Error(done.status);
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(done.state.players[1].usedRerollSkills).toBeUndefined();
});

it('ne modifie pas une partie V2', () => {
  const origin = passFixture();
  origin.ruleset = 'season_2';
  expect(start(origin, pass, samples())).toEqual({ status: 'unsupported' });
});

it('Sauvagerie Animale : un refus reprend seulement les conséquences du jet échoué', () => {
  const origin = fixture(['animal-savagery']);
  origin.players[1].pos = { x: 6, y: 6 };
  const pending = waiting(start(origin, { type: 'MOVE', playerId: 'A1', to: { x: 7, y: 5 } }, samples(0)));
  const done = completed(resume(pending, false, samples(.4)));
  expect(done.state.players[0].usedRerollSkills).toBeUndefined();
  expect(done.journal.flatMap(entry => entry.kind === 'die' ? [entry.spec.purpose] : [])).toEqual(['animal-savagery', 'animal-savagery-block']);
});

it('Pro consommé à l’activation ne peut pas être offert de nouveau au saut', () => {
  const origin = fixture(['bone-head', 'leap']);
  const command = { type: 'LEAP', playerId: 'A1', to: { x: 8, y: 5 } } as const;
  const pending = waiting(start(origin, command, samples(0)));
  const done = resume(pending, true, () => .9);
  expect(done.status).toBe('completed');
  if (done.status !== 'completed') throw Error(done.status);
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(done.journal.filter(entry => entry.kind === 'decision' && entry.spec.rule === 'pro-reroll')).toHaveLength(1);
});


function choose(result: ResolutionResult | { status: 'unsupported' }, coach: 'A' | 'B', optionId: string, rng = samples()) {
  if (result.status !== 'waiting') throw Error(result.status);
  return resumeProActionResolution(JSON.parse(JSON.stringify(result.replay)), coach, {
    decisionId: result.decision.id, expectedRevision: result.revision, optionId,
  }, rng);
}

it.each([false, true])('Sur le ballon (%s) appartient au défenseur, Pro au passeur, sans rejouer les dés', moveDefender => {
  const origin = passFixture(['bone-head']);
  origin.players[2].skills = ['on-the-ball', 'pro'];
  const first = samples(.9);
  const reaction = start(origin, pass, first);
  if (reaction.status !== 'waiting') throw Error(reaction.status);
  expect(reaction.decision).toMatchObject({ rule: 'on-the-ball-player', coach: 'B' });
  expect(first).toHaveBeenCalledTimes(1);
  expect(choose(reaction, 'A', 'decline-on-the-ball')).toMatchObject({ status: 'rejected', code: 'wrong-coach' });
  const interceptor = origin.players[2].id;
  let next = reaction;
  if (moveDefender) {
    const square = choose(reaction, 'B', 'on-the-ball:' + interceptor);
    if (square.status !== 'waiting') throw Error(square.status);
    expect(square.decision).toMatchObject({ rule: 'on-the-ball-square', coach: 'B' });
    next = square;
  }
  const passDice = samples(0);
  const pending = waiting(choose(next, 'B', moveDefender ? 'on-the-ball:19,10' : 'decline-on-the-ball', passDice));
  expect(passDice).toHaveBeenCalledTimes(1);
  expect(pending.state.players[0].hasBall).toBe(true);
  if (moveDefender) expect(pending.state.players[2].pos).toEqual({x:19,y:10});
  const done = completed(resume(pending, true, samples(.4,.9,.9)));
  expect(done.state.players[1].hasBall).toBe(true);
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(done.state.players[2].usedRerollSkills).toBeUndefined();
  expect(done.journal.flatMap(entry => entry.kind === 'die' ? [entry.spec.purpose] : [])).toEqual(['bone-head','pass','pro-check','pass','catch']);
});

it('reprend un journal pro-action-v1 déjà sauvegardé', () => {
  const initial = waiting(start(passFixture(), pass, samples(0)));
  const saved = {...initial.replay, engineVersion:'pro-action-v1'};
  const done = completed(resumeProActionResolution(saved, 'A', {
    decisionId: initial.decision.id, expectedRevision: initial.revision, optionId:'accept-reroll',
  }, samples(.4,.9,.9)));
  expect(done.state.players[1].hasBall).toBe(true);
});

it.each([
  ['HYPNOTIC_GAZE','hypnotic-gaze','hypnotic-gaze'],
  ['PROJECTILE_VOMIT','projectile-vomit','projectile-vomit'],
  ['CHOMP','monstrous-mouth','chomp'],
] as const)('Pro sur %s avant les conséquences', (type, skill, purpose) => {
  const origin = fixture([skill]);
  origin.players[2].pos = {x:7,y:5};
  const command = {type, playerId:'A1', targetId:'B1'} as ProActionMove;
  const pending = waiting(start(origin, command, samples(0)));
  const done = completed(resume(pending, true, () => .9));
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(done.journal.flatMap(entry => entry.kind === 'die' ? [entry.spec.purpose] : []).slice(0,3)).toEqual([purpose,'pro-check',purpose]);
});

it('Pro sur Animosité à la remise, pas sur la réception du coéquipier', () => {
  const origin = passFixture(['animosity-all']);
  origin.players[1].pos = {x:7,y:5};
  origin.players[1].skills = ['pro'];
  const pending = waiting(start(origin, {type:'HANDOFF',playerId:'A1',targetId:'A2'}, samples(0)));
  const done = completed(resume(pending, true, samples(.4,.9,.9)));
  expect(done.state.players[1].hasBall).toBe(true);
  expect(done.state.players[1].usedRerollSkills).toBeUndefined();
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
});

it.each([false,true])('Lancer de coéquipier : Pro sur le jet du lanceur (Toujours affamé %s)', hungry => {
  const origin = fixture(['throw-team-mate', ...(hungry ? ['always-hungry'] : [])]);
  origin.players[1].skills = ['right-stuff','pro'];
  origin.players[1].pos = {x:7,y:5};
  const command = {type:'THROW_TEAM_MATE',playerId:'A1',thrownPlayerId:'A2',targetPos:{x:10,y:5}} as const;
  const pending = waiting(start(origin,command,samples(0)));
  const done = completed(resume(pending,true,hungry ? samples(.4,.9,.9,.3,.9) : samples(.4,.9,.3,.9)));
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(done.state.players[1].usedRerollSkills).toBeUndefined();
  expect(done.journal.flatMap(entry=>entry.kind==='die'?[entry.spec.purpose]:[]).slice(0,3))
    .toEqual([hungry?'always-hungry':'throw-team-mate','pro-check',hungry?'always-hungry':'throw-team-mate']);
});

it.each([
  ['HYPNOTIC_GAZE','hypnotic-gaze'],
  ['PROJECTILE_VOMIT','projectile-vomit'],
  ['CHOMP','monstrous-mouth'],
] as const)('Pro facultatif sur un jet réussi de %s : refuser ne consomme aucun dé de Pro', (type, skill) => {
  const origin = fixture([skill]);
  origin.players[2].pos = {x:7,y:5};
  const command = {type, playerId:'A1', targetId:'B1'} as ProActionMove;
  const pending = waiting(start(origin, command, samples(.9)));
  const done = completed(resume(pending, false, () => 0));
  expect(done.state.players[0].usedRerollSkills).toBeUndefined();
  expect(done.journal.some(entry => entry.kind === 'die' && entry.spec.purpose === 'pro-check')).toBe(false);
});

it('Pro accepté sur un Regard hypnotique réussi remplace réellement le résultat', () => {
  const origin = fixture(['hypnotic-gaze']);
  origin.players[2].pos = {x:7,y:5};
  const pending = waiting(start(origin, {type:'HYPNOTIC_GAZE',playerId:'A1',targetId:'B1'}, samples(.9)));
  const done = completed(resume(pending, true, samples(.9,0)));
  expect(done.state.hypnotizedPlayers ?? []).not.toContain('B1');
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
});

function hungryFixture() {
  const origin = fixture(['throw-team-mate','always-hungry']);
  origin.players[1].skills = ['right-stuff','pro'];
  origin.players[1].pos = {x:7,y:5};
  return origin;
}
const hungryThrow = {type:'THROW_TEAM_MATE',playerId:'A1',thrownPlayerId:'A2',targetPos:{x:10,y:5}} as const;

it('Toujours affamé : refuser Pro au premier échec permet de sauver le joueur au second jet', () => {
  const first = waiting(start(hungryFixture(), hungryThrow, samples(0)));
  const appetite = waiting(resume(first, false, samples(0)));
  expect(appetite.replay.journal.filter(entry=>entry.kind==='die').at(-1)).toMatchObject({kind:'die',spec:{purpose:'always-hungry-appetite'},value:1});
  const done = completed(resume(appetite, true, samples(.9,.9,0,0)));
  expect(done.state.players[1].state).not.toBe('casualty');
  expect(done.state.players[0].usedRerollSkills).toEqual(['pro']);
  expect(done.state.players[1].usedRerollSkills).toBeUndefined();
  expect(done.state.isTurnover).toBe(true);
  expect(done.journal.filter(entry=>entry.kind==='decision')).toHaveLength(2);
});

it('un journal v2 reprend Toujours affamé sans introduire la nouvelle décision', () => {
  const first = waiting(start(hungryFixture(), hungryThrow, samples(0)));
  const saved = {...first.replay, engineVersion:'pro-action-v2'};
  const done = completed(resumeProActionResolution(saved, 'A', {
    decisionId:first.decision.id, expectedRevision:first.revision, optionId:'decline-reroll',
  }, samples(0)));
  expect(done.state.players[1].state).toBe('casualty');
  expect(done.journal.flatMap(entry=>entry.kind==='die'?[entry.spec.purpose]:[])).toEqual(['always-hungry','always-hungry']);
});

it('Pro facultatif sur le lancer réussi de coéquipier, sans relancer le dé du joueur lancé', () => {
  const origin = hungryFixture();
  origin.players[0].skills = ['pro','throw-team-mate'];
  const pending = waiting(start(origin,hungryThrow,samples(.9)));
  const done = completed(resume(pending,false,samples(.3,.9)));
  expect(done.state.players[1].usedRerollSkills).toBeUndefined();
  expect(done.journal.filter(entry=>entry.kind==='decision')).toHaveLength(1);
});
