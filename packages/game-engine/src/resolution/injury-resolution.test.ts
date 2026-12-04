import { describe, expect, it, vi } from 'vitest';
import type { GameRuleset } from '../core/ruleset';
import type { GameState, TeamId } from '../core/types';
import {
  resumeBlockResolution,
  resumeLegacyBlockChoice,
  setup,
  setupPreMatchWithTeams,
  startBlockInjuryResolution,
  startBlockReactionResolution,
} from '../index';
import type { BlockResolutionResult } from './block-resolution';

const command = { type: 'BLOCK', playerId: 'A1', targetId: 'B1' } as const;
const breach = [0.99, 0.99];
const casualty = [0.99, 0.99];
const ko = [0.51, 0.51];

function origin(ruleset: GameRuleset = 'season_3', skills: string[] = []): GameState {
  const state = setup();
  state.ruleset = ruleset;
  state.ball = { x: 4, y: 3 };
  state.players = [
    { ...state.players[0], skills: [], st: 3, pos: { x: 10, y: 7 }, av: 8 },
    { ...state.players[2], skills, st: 3, pos: { x: 11, y: 7 }, av: 8 },
  ];
  state.apothecaryAvailable = { teamA: 1, teamB: 1 };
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
    commandId: 'injury-1',
    originRevision: 10,
    format: 'bb11',
  } as const;
}

function wait(result: BlockResolutionResult, rule: string, coach: TeamId) {
  if (result.status !== 'waiting') throw new Error(JSON.stringify(result));
  expect(result.decision).toMatchObject({ rule, coach });
  return result;
}

function finish(result: BlockResolutionResult) {
  if (result.status !== 'completed') throw new Error(JSON.stringify(result));
  return result;
}

function token(pause: ReturnType<typeof wait>) {
  return { expectedRevision: pause.revision, decisionId: pause.decision.id };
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
    { ...token(pause), optionId },
    samples
  );
}

function pow(state: GameState) {
  const push = wait(
    startBlockInjuryResolution(request(state), 'A', rng(0.75)),
    'push-direction',
    'A'
  );
  expect(push.replay.engineVersion).toBe('block-v4');
  return wait(answer(push, 'push:1,0'), 'follow-up', 'A');
}

function purposes(journal: ReturnType<typeof finish>['journal']) {
  return journal.flatMap(entry => (entry.kind === 'die' ? [entry.spec.purpose] : []));
}

function lasting(result: ReturnType<typeof finish> | ReturnType<typeof wait>) {
  return result.events.filter(event => event.type === 'lasting-injury-finalized');
}

describe('I01 — blessure et apothicaire dans le même journal', () => {
  it.each([0, 1])('Microbe ne modifie pas le jet d’armure (joueur %s)', index => {
    const state = origin();
    state.players[index].skills = ['stunty'];
    const result = finish(answer(pow(state), 'stay', rng(0.35, 0.52)));
    expect(result.state.lastDiceResult).toMatchObject({
      type: 'armor',
      diceRoll: 7,
      targetNumber: 8,
      success: true,
    });
    expect(purposes(result.journal)).toEqual(['block', 'armour', 'armour']);
  });

  it.each(['season_2', 'season_3'] as const)(
    'crédite le défenseur de la blessure sur un crâne (%s)',
    ruleset => {
      const state = origin(ruleset);
      state.apothecaryAvailable.teamA = 0;
      const result = finish(
        startBlockInjuryResolution(request(state), 'A', rng(0, ...breach, ...casualty, 0.99))
      );
      expect(result.state.matchStats.B1.casualties).toBe(1);
      expect(lasting(result)[0].payload).toMatchObject({ playerId: 'A1', causedById: 'B1' });
    }
  );

  it('la Châtaigne du défenseur peut percer l’armure sur un crâne en Saison 3', () => {
    const state = origin('season_3', ['mighty-blow']);
    const choice = wait(
      startBlockInjuryResolution(request(state), 'A', rng(0, 0.35, 0.52, ...ko)),
      'apothecary',
      'A'
    );
    expect(choice.state.pendingApothecary?.playerId).toBe('A1');
  });

  it('Griffes ne transforme pas un 7 naturel augmenté par Châtaigne en un 8 naturel', () => {
    const state = origin('season_3', ['claws', 'mighty-blow']);
    state.players[0].av = 9;
    const result = finish(startBlockInjuryResolution(request(state), 'A', rng(0, 0.35, 0.52)));
    expect(result.state.lastDiceResult).toMatchObject({
      type: 'armor',
      targetNumber: 9,
      success: true,
    });
    expect(purposes(result.journal)).toEqual(['block', 'armour', 'armour']);
  });

  it('en Saison 2 un attaquant qui tombe sur Les Deux Plaqués perd le bénéfice de Griffes', () => {
    const state = origin('season_2');
    state.players[0].skills = ['claws'];
    state.players[1].av = 9;
    const result = finish(
      startBlockInjuryResolution(request(state), 'A', rng(0.2, 0, 0, 0.51, 0.51))
    );
    expect(result.state.lastDiceResult).toMatchObject({
      playerId: 'B1',
      targetNumber: 9,
      success: true,
    });
    expect(purposes(result.journal)).toEqual(['block', 'armour', 'armour', 'armour', 'armour']);
  });

  it('le coach du blessé peut soigner un KO sur place et consomme une seule ressource', () => {
    const choice = wait(answer(pow(origin()), 'stay', rng(...breach, ...ko)), 'apothecary', 'B');
    expect(choice.state.pendingApothecary).toMatchObject({ playerId: 'B1', injuryType: 'ko' });
    expect(choice.state.apothecaryAvailable.teamB).toBe(1);
    expect(answer(choice, 'use-apothecary', rng(), 'A')).toMatchObject({ code: 'wrong-coach' });
    const result = finish(
      resumeLegacyBlockChoice(
        choice.replay,
        'B',
        token(choice),
        { type: 'APOTHECARY_CHOOSE', useApothecary: true },
        rng()
      )
    );
    expect(result.state.players[1]).toMatchObject({
      pos: { x: 12, y: 7 },
      state: 'stunned',
      stunned: true,
    });
    expect(result.state.apothecaryAvailable.teamB).toBe(0);
    expect(result.state.pendingApothecary).toBeUndefined();
    expect(lasting(result)).toEqual([]);
  });

  it('journalise les deux résultats et attend le choix avant de publier une blessure durable', () => {
    const choice = wait(
      answer(pow(origin()), 'stay', rng(...breach, ...casualty, 0.99)),
      'apothecary',
      'B'
    );
    expect(lasting(choice)).toEqual([]);
    expect(choice.state.casualtyResults.B1).toBeUndefined();
    const chooseResult = wait(
      answer(choice, 'use-apothecary', rng(0.65)),
      'apothecary-casualty-result',
      'B'
    );
    expect(chooseResult.state.apothecaryAvailable.teamB).toBe(0);
    expect(chooseResult.decision.options.map(option => [option.id, option.kind])).toEqual([
      ['original', 'die'],
      ['replacement', 'die'],
    ]);
    expect(lasting(chooseResult)).toEqual([]);
    const final = finish(answer(chooseResult, 'replacement'));
    const retry = finish(answer(chooseResult, 'replacement'));
    expect(final.state.casualtyResults.B1).toBe('serious_injury');
    expect(final.state.dugouts.teamB.zones.casualty.players).toContain('B1');
    expect(lasting(final)).toHaveLength(1);
    expect(lasting(final)[0].payload).toMatchObject({
      playerId: 'B1',
      outcome: 'serious_injury',
      missNextMatch: true,
    });
    expect(lasting(retry)).toEqual(lasting(final));
    expect(final.state.matchStats.A1.casualties).toBe(1);
  });

  it('un résultat Blessé choisi soigne le joueur sans effet durable', () => {
    const choice = wait(
      answer(pow(origin()), 'stay', rng(...breach, ...casualty, 0.99)),
      'apothecary',
      'B'
    );
    const chooseResult = wait(
      answer(choice, 'use-apothecary', rng(0.1)),
      'apothecary-casualty-result',
      'B'
    );
    const final = finish(answer(chooseResult, 'replacement'));
    expect(final.state.dugouts.teamB.zones.reserves.players).toContain('B1');
    expect(final.state.lastingInjuryDetails.B1).toBeUndefined();
    expect(lasting(final)).toEqual([]);
  });

  it('conserve les deux décisions de Les Deux Plaqués pour des coachs différents', () => {
    const first = wait(
      startBlockInjuryResolution(request(origin()), 'A', rng(0.2, ...breach, ...ko)),
      'apothecary',
      'A'
    );
    expect(first.state.pendingApothecary?.playerId).toBe('A1');
    const second = wait(answer(first, 'use-apothecary', rng(...breach, ...ko)), 'apothecary', 'B');
    expect(second.state.pendingApothecary?.playerId).toBe('B1');
    const result = finish(answer(second, 'decline-apothecary'));
    expect(result.state.apothecaryAvailable).toEqual({ teamA: 0, teamB: 1 });
    expect(result.state.dugouts.teamB.zones.knockedOut.players).toContain('B1');
    expect(purposes(result.journal)).toEqual([
      'block',
      'armour',
      'armour',
      'injury',
      'injury',
      'armour',
      'armour',
      'injury',
      'injury',
    ]);
  });

  it('attend la fin du blocage pour publier une perte durable déjà confirmée', () => {
    const state = origin();
    state.apothecaryAvailable.teamA = 0;
    const pending = wait(
      startBlockInjuryResolution(
        request(state),
        'A',
        rng(0.2, ...breach, ...casualty, 0.99, ...breach, ...ko)
      ),
      'apothecary',
      'B'
    );
    expect(pending.state.casualtyResults.A1).toBe('dead');
    expect(lasting(pending)).toEqual([]);
    const resolved = finish(answer(pending, 'decline-apothecary'));
    expect(lasting(resolved)[0].payload).toMatchObject({ playerId: 'A1', outcome: 'dead' });
  });

  it('la chaîne et le plaquage partagent le même compteur d’apothicaire', () => {
    const state = origin();
    state.players[0].pos.x = 23;
    state.players[1].pos.x = 24;
    state.players.push(
      ...[6, 7, 8].map(y => ({
        ...state.players[1],
        id: `wall-${y}`,
        pos: { x: 25, y },
      }))
    );
    const follow = pow(state);
    const crowd = wait(answer(follow, 'stay', rng(...ko)), 'apothecary', 'B');
    expect(crowd.state.pendingApothecary?.playerId).toBe('wall-7');
    const final = finish(answer(crowd, 'use-apothecary', rng(...breach, ...ko)));
    expect(final.state.dugouts.teamB.zones.reserves.players).toContain('wall-7');
    expect(final.state.dugouts.teamB.zones.knockedOut.players).toContain('B1');
    expect(final.state.apothecaryAvailable.teamB).toBe(0);
    expect(
      final.journal.filter(entry => entry.kind === 'decision' && entry.spec.rule === 'apothecary')
    ).toHaveLength(1);
  });

  it('le ballon du porteur retiré rebondit après son choix de soin', () => {
    const state = origin();
    state.players[0].hasBall = true;
    state.ball = { x: 10, y: 7 };
    const choice = wait(
      startBlockInjuryResolution(request(state), 'A', rng(0, ...breach, ...ko)),
      'apothecary',
      'A'
    );
    const result = finish(answer(choice, 'decline-apothecary', rng(0)));
    expect(result.state).toMatchObject({ ball: { x: 10, y: 6 }, isTurnover: true });
    expect(purposes(result.journal).slice(-1)).toEqual(['ball-direction']);
  });
});

describe('I02 — ordre de Régénération par édition', () => {
  it('en Saison 2 un Journalier ne peut pas employer l’apothicaire d’équipe', () => {
    const state = origin('season_2');
    state.preMatch = {
      phase: 'idle',
      currentCoach: 'A',
      legalSetupPositions: [],
      placedPlayers: [],
      kickingTeam: 'B',
      receivingTeam: 'A',
      journeymen: { teamA: { count: 0, players: [] }, teamB: { count: 1, players: ['B1'] } },
    };
    const final = finish(answer(pow(state), 'stay', rng(...breach, ...ko)));
    expect(final.state.dugouts.teamB.zones.knockedOut.players).toContain('B1');
    expect(final.state.apothecaryAvailable.teamB).toBe(1);
  });

  it('conserve l’éligibilité d’un journalier fourni avec l’effectif initial', () => {
    const rosterPlayer = {
      id: 'roster-a',
      number: 1,
      name: 'A',
      position: 'Lineman',
      ma: 6,
      st: 3,
      ag: 3,
      pa: 4,
      av: 8,
      skills: '',
    };
    const roster = setupPreMatchWithTeams(
      [rosterPlayer],
      [{ ...rosterPlayer, id: 'journeyman-B-1', name: 'B', isJourneyman: true }],
      'A',
      'B'
    );
    const state = origin('season_2');
    state.players[1] = { ...roster.players[1], pos: state.players[1].pos };
    const final = finish(answer(pow(state), 'stay', rng(...breach, ...ko)));
    expect(final.state.dugouts.teamB.zones.knockedOut.players).toContain('B1');
    expect(final.state.apothecaryAvailable.teamB).toBe(1);
  });

  it('Saison 2 propose l’apothicaire après le D16 et régénère après un refus', () => {
    const choice = wait(
      answer(pow(origin('season_2', ['regeneration'])), 'stay', rng(...breach, ...casualty, 0.99)),
      'apothecary',
      'B'
    );
    expect(purposes(choice.replay.journal).slice(-1)).toEqual(['casualty']);
    const final = finish(answer(choice, 'decline-apothecary', rng(0.9)));
    expect(purposes(final.journal).slice(-2)).toEqual(['casualty', 'regeneration']);
    expect(final.state.dugouts.teamB.zones.reserves.players).toContain('B1');
    expect(final.state.apothecaryAvailable.teamB).toBe(1);
    expect(lasting(final)).toEqual([]);
  });

  it('Saison 3 régénère avant tout D16, avec un apothicaire qui reste disponible', () => {
    const final = finish(
      answer(pow(origin('season_3', ['regeneration'])), 'stay', rng(...breach, ...casualty, 0.9))
    );
    expect(purposes(final.journal).slice(-3)).toEqual(['injury', 'injury', 'regeneration']);
    expect(final.state.dugouts.teamB.zones.reserves.players).toContain('B1');
    expect(final.state.apothecaryAvailable.teamB).toBe(1);
    expect(final.state.matchStats.A1.casualties).toBe(1);
  });

  it('Saison 3 propose l’apothicaire après échec de Régénération et ne relance pas après refus', () => {
    const choice = wait(
      answer(
        pow(origin('season_3', ['regeneration'])),
        'stay',
        rng(...breach, ...casualty, 0, 0.99)
      ),
      'apothecary',
      'B'
    );
    expect(purposes(choice.replay.journal).slice(-2)).toEqual(['regeneration', 'casualty']);
    const final = finish(answer(choice, 'decline-apothecary'));
    expect(final.state.casualtyResults.B1).toBe('dead');
    expect(lasting(final)).toHaveLength(1);
    expect(final.state.apothecaryAvailable.teamB).toBe(1);
  });

  it('Régénération ne s’applique pas au KO', () => {
    const state = origin('season_3', ['regeneration']);
    state.apothecaryAvailable.teamB = 0;
    const knockedOut = finish(answer(pow(state), 'stay', rng(...breach, ...ko)));
    expect(knockedOut.state.dugouts.teamB.zones.knockedOut.players).toContain('B1');
    expect(purposes(knockedOut.journal)).not.toContain('regeneration');
  });

  it.each(['season_2', 'season_3'] as const)(
    'un D16 de 7 suit la table de l’édition (%s)',
    ruleset => {
      const state = origin(ruleset);
      state.apothecaryAvailable.teamB = 0;
      const final = finish(answer(pow(state), 'stay', rng(...breach, ...casualty, 0.4)));
      expect(final.state.casualtyResults.B1).toBe(
        ruleset === 'season_2' ? 'seriously_hurt' : 'badly_hurt'
      );
    }
  );

  it.each(['season_2', 'season_3'] as const)(
    'traite différemment une séquelle sans réduction disponible (%s)',
    ruleset => {
      const state = origin(ruleset);
      state.players[1].pa = 0;
      state.players[1].ag = 3;
      state.apothecaryAvailable.teamB = 0;
      const final = finish(
        answer(pow(state), 'stay', rng(...breach, ...casualty, 0.8, 0.51, 0.71))
      );
      expect(final.state.players[1].ag).toBe(ruleset === 'season_2' ? 4 : 3);
      expect(lasting(final)[0].payload).toMatchObject({
        injuryType: ruleset === 'season_2' ? '-1ag' : null,
        missNextMatch: true,
      });
    }
  );

  it('reprend un ancien block-v3 avec l’apothicaire sous sa forme historique', () => {
    const push = wait(
      startBlockReactionResolution(request(origin()), 'A', rng(0.75)),
      'push-direction',
      'A'
    );
    expect(push.replay.engineVersion).toBe('block-v3');
    const follow = wait(answer(push, 'push:1,0'), 'follow-up', 'A');
    const final = finish(answer(follow, 'stay', rng(...breach, ...ko)));
    expect(final.state.pendingApothecary).toMatchObject({ playerId: 'B1', injuryType: 'ko' });
  });
});
