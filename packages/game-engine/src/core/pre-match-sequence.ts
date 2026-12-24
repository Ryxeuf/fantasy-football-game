import { ExtendedGameState, PreMatchState } from './game-state';
import { createLogEntry } from '../utils/logging';
import { WeatherType, getWeatherCondition } from './weather-types';
import { PRAYERS_TABLE, applyPrayerEffect, type PrayerEffect } from '../mechanics/prayers-to-nuffle';

/**
 * Démarre la séquence de pré-match complète
 * @param state - État initial du jeu
 * @returns État avec phase fans démarrée
 */
export function startPreMatchSequence(state: ExtendedGameState): ExtendedGameState {
  if (state.half !== 0 || state.preMatch.phase !== 'idle') return state;

  const logEntry = createLogEntry(
    'info',
    `Début de la séquence de pré-match - ${state.teamNames.teamA} vs ${state.teamNames.teamB}`
  );

  return {
    ...state,
    preMatch: {
      ...state.preMatch,
      phase: 'fans',
    },
    gameLog: [...state.gameLog, logEntry],
  };
}

/**
 * Calcule le Fan Factor pour les deux équipes
 * @param state - État en phase fans
 * @param rng - Générateur de nombres aléatoires
 * @param dedicatedFansA - Nombre de fans dévoués équipe A
 * @param dedicatedFansB - Nombre de fans dévoués équipe B
 * @param manualD3A - Valeur D3 manuelle pour l'équipe A (optionnel, 1-3)
 * @param manualD3B - Valeur D3 manuelle pour l'équipe B (optionnel, 1-3)
 * @returns État avec Fan Factor calculé
 */
export function calculateFanFactor(
  state: ExtendedGameState,
  rng: () => number,
  dedicatedFansA: number,
  dedicatedFansB: number,
  manualD3A?: number,
  manualD3B?: number
): ExtendedGameState {
  if (state.preMatch.phase !== 'fans') return state;

  const d3A = manualD3A !== undefined ? manualD3A : Math.floor(rng() * 3) + 1;
  const d3B = manualD3B !== undefined ? manualD3B : Math.floor(rng() * 3) + 1;
  
  // Validation des valeurs D3
  if (d3A < 1 || d3A > 3 || d3B < 1 || d3B > 3) {
    return state; // Valeur invalide, on ne modifie pas l'état
  }
  
  const fanFactorA = d3A + dedicatedFansA;
  const fanFactorB = d3B + dedicatedFansB;

  const logEntry = createLogEntry(
    'action',
    `Fan Factor calculé - ${state.teamNames.teamA}: ${fanFactorA} (D3:${d3A} + Fans:${dedicatedFansA}), ${state.teamNames.teamB}: ${fanFactorB} (D3:${d3B} + Fans:${dedicatedFansB})`
  );

  return {
    ...state,
    preMatch: {
      ...state.preMatch,
      phase: 'weather',
      fanFactor: {
        teamA: { d3: d3A, dedicatedFans: dedicatedFansA, total: fanFactorA },
        teamB: { d3: d3B, dedicatedFans: dedicatedFansB, total: fanFactorB },
      },
    },
    gameLog: [...state.gameLog, logEntry],
  };
}

/**
 * Détermine la météo
 * @param state - État en phase weather
 * @param rng - Générateur de nombres aléatoires
 * @param weatherType - Type de météo choisi (classique, printaniere, etc.)
 * @param manualTotal - Valeur totale manuelle (optionnel, 2-12)
 * @returns État avec météo déterminée
 */
export function determineWeather(
  state: ExtendedGameState, 
  rng: () => number,
  weatherType: WeatherType = "classique",
  manualTotal?: number
): ExtendedGameState {
  if (state.preMatch.phase !== 'weather') return state;

  let total: number;
  let faces: number[] | undefined;

  if (manualTotal !== undefined) {
    // Utiliser la valeur totale manuelle
    total = manualTotal;
    if (total < 2 || total > 12) {
      return state; // Valeur invalide
    }
  } else {
    // Génération aléatoire (2D6)
    const dice1 = Math.floor(rng() * 6) + 1;
    const dice2 = Math.floor(rng() * 6) + 1;
    total = dice1 + dice2;
    faces = [dice1, dice2];
  }

  const weatherData = getWeatherCondition(weatherType, total);
  if (!weatherData) {
    return state; // Type de météo invalide ou total hors limites
  }

  const logEntry = createLogEntry(
    'action',
    `Météo déterminée (${weatherType}): 2D6=${total} - ${weatherData.condition}: ${weatherData.description}`
  );

  return {
    ...state,
    preMatch: {
      ...state.preMatch,
      phase: 'journeymen',
      weatherType,
      weather: {
        ...(faces ? { faces } : {}),
        total,
        condition: weatherData.condition,
        description: weatherData.description,
      },
    },
    gameLog: [...state.gameLog, logEntry],
  };
}

/**
 * Stats d'un joueur de passage (Lineman du roster)
 */
export interface JourneymanStats {
  position: string;
  ma: number;
  st: number;
  ag: number;
  pa: number;
  av: number;
}

/** Stats Lineman par défaut (Human Lineman) */
const DEFAULT_JOURNEYMAN_STATS: JourneymanStats = {
  position: 'Lineman',
  ma: 6,
  st: 3,
  ag: 3,
  pa: 4,
  av: 8,
};

/**
 * Ajoute des joueurs de passage si nécessaire
 * @param state - État en phase journeymen
 * @param teamARequired - Nombre de joueurs requis pour l'équipe A
 * @param teamBRequired - Nombre de joueurs requis pour l'équipe B
 * @param teamALinemanStats - Stats du Lineman du roster de l'équipe A (optionnel)
 * @param teamBLinemanStats - Stats du Lineman du roster de l'équipe B (optionnel)
 * @returns État avec joueurs de passage ajoutés
 */
export function addJourneymen(
  state: ExtendedGameState,
  teamARequired: number,
  teamBRequired: number,
  teamALinemanStats?: JourneymanStats,
  teamBLinemanStats?: JourneymanStats
): ExtendedGameState {
  if (state.preMatch.phase !== 'journeymen') return state;

  const statsA = teamALinemanStats ?? DEFAULT_JOURNEYMAN_STATS;
  const statsB = teamBLinemanStats ?? DEFAULT_JOURNEYMAN_STATS;

  const teamAPlayers = state.players.filter(p => p.team === 'A');
  const teamBPlayers = state.players.filter(p => p.team === 'B');

  const teamAJourneymen = Math.max(0, teamARequired - teamAPlayers.length);
  const teamBJourneymen = Math.max(0, teamBRequired - teamBPlayers.length);

  const newPlayers = [...state.players];
  const journeymenA: string[] = [];
  const journeymenB: string[] = [];

  // Ajouter les joueurs de passage pour l'équipe A
  for (let i = 0; i < teamAJourneymen; i++) {
    const journeymanId = `JA${i + 1}`;
    newPlayers.push({
      id: journeymanId,
      isJourneyman: true,
      team: 'A',
      name: `Joueur de passage A${i + 1}`,
      number: teamAPlayers.length + i + 1,
      position: statsA.position,
      ma: statsA.ma,
      st: statsA.st,
      ag: statsA.ag,
      pa: statsA.pa,
      av: statsA.av,
      skills: ['Loner (4+)'],
      pm: statsA.ma,
      hasBall: false,
      state: 'active',
      stunned: false,
      pos: { x: -1, y: -1 },
    });
    journeymenA.push(journeymanId);
  }

  // Ajouter les joueurs de passage pour l'équipe B
  for (let i = 0; i < teamBJourneymen; i++) {
    const journeymanId = `JB${i + 1}`;
    newPlayers.push({
      id: journeymanId,
      isJourneyman: true,
      team: 'B',
      name: `Joueur de passage B${i + 1}`,
      number: teamBPlayers.length + i + 1,
      position: statsB.position,
      ma: statsB.ma,
      st: statsB.st,
      ag: statsB.ag,
      pa: statsB.pa,
      av: statsB.av,
      skills: ['Loner (4+)'],
      pm: statsB.ma,
      hasBall: false,
      state: 'active',
      stunned: false,
      pos: { x: -1, y: -1 },
    });
    journeymenB.push(journeymanId);
  }

  const logEntry = createLogEntry(
    'action',
    `Joueurs de passage ajoutés - ${state.teamNames.teamA}: ${teamAJourneymen}, ${state.teamNames.teamB}: ${teamBJourneymen}`
  );

  return {
    ...state,
    players: newPlayers,
    preMatch: {
      ...state.preMatch,
      phase: 'inducements',
      journeymen: {
        teamA: { count: teamAJourneymen, players: journeymenA },
        teamB: { count: teamBJourneymen, players: journeymenB },
      },
    },
    gameLog: [...state.gameLog, logEntry],
  };
}

/**
 * Traite les incitations (simplifié pour l'instant)
 * @param state - État en phase inducements
 * @param teamAPettyCash - Petty Cash équipe A
 * @param teamATreasurySpent - Treasury dépensé équipe A
 * @param teamBPettyCash - Petty Cash équipe B
 * @param teamBTreasurySpent - Treasury dépensé équipe B
 * @returns État avec incitations traitées
 */
export function processInducements(
  state: ExtendedGameState,
  teamAPettyCash: number,
  teamATreasurySpent: number,
  teamBPettyCash: number,
  teamBTreasurySpent: number
): ExtendedGameState {
  if (state.preMatch.phase !== 'inducements') return state;

  const logEntry = createLogEntry(
    'action',
    `Incitations traitées - ${state.teamNames.teamA}: Petty Cash ${teamAPettyCash}, Treasury ${teamATreasurySpent} | ${state.teamNames.teamB}: Petty Cash ${teamBPettyCash}, Treasury ${teamBTreasurySpent}`
  );

  return {
    ...state,
    preMatch: {
      ...state.preMatch,
      phase: 'prayers',
      inducements: {
        teamA: { pettyCash: teamAPettyCash, treasurySpent: teamATreasurySpent, items: [] },
        teamB: { pettyCash: teamBPettyCash, treasurySpent: teamBTreasurySpent, items: [] },
      },
    },
    gameLog: [...state.gameLog, logEntry],
  };
}

/**
 * Traite les prières à Nuffle pour l'équipe désavantagée
 * @param state - État en phase prayers
 * @param rng - Générateur de nombres aléatoires
 * @param ctvDifference - Différence de CTV entre les équipes
 * @returns État avec prières traitées
 */
export function processPrayersToNuffle(
  state: ExtendedGameState,
  rng: () => number,
  ctvDifference: number
): ExtendedGameState {
  if (state.preMatch.phase !== 'prayers') return state;

  const underdogTeam = ctvDifference > 0 ? 'B' : 'A';
  const rollsCount = Math.floor(Math.abs(ctvDifference) / 50000);

  if (rollsCount === 0) {
    const logEntry = createLogEntry(
      'action',
      `Prières à Nuffle — Différence CTV insuffisante (${ctvDifference}), pas de prières.`
    );
    return {
      ...state,
      preMatch: { ...state.preMatch, phase: 'kicking-team', prayers: { underdogTeam, ctvDifference, rolls: [] } },
      gameLog: [...state.gameLog, logEntry],
    };
  }

  const rolls: { dice: number; result: string; description: string }[] = [];
  const collectedEffects: PrayerEffect[] = [];
  let currentState: ExtendedGameState = state;

  for (let i = 0; i < rollsCount; i++) {
    const dice = Math.floor(rng() * 16) + 1;
    const prayer = PRAYERS_TABLE[dice];
    const effectResult = applyPrayerEffect(currentState, dice, underdogTeam, rng);

    // Apply state changes from the prayer effect
    currentState = { ...currentState, ...effectResult.state, preMatch: currentState.preMatch };

    rolls.push({
      dice,
      result: prayer?.name ?? `Prayer ${dice}`,
      description: effectResult.description,
    });

    if (effectResult.prayerEffect) {
      collectedEffects.push(effectResult.prayerEffect);
    }

    const prayerLog = createLogEntry(
      'action',
      `Prière à Nuffle #${i + 1} (D16=${dice}) : ${effectResult.description}`,
      undefined,
      underdogTeam,
      { prayerNumber: dice, prayerId: prayer?.id }
    );
    currentState = { ...currentState, gameLog: [...currentState.gameLog, prayerLog] };
  }

  const summaryLog = createLogEntry(
    'action',
    `Prières à Nuffle — Équipe désavantagée: ${underdogTeam}, Différence CTV: ${ctvDifference}, Prières: ${rollsCount}`
  );

  return {
    ...currentState,
    prayerEffects: [...(currentState.prayerEffects ?? []), ...collectedEffects],
    preMatch: {
      ...currentState.preMatch,
      phase: 'kicking-team',
      prayers: {
        underdogTeam,
        ctvDifference,
        rolls,
      },
    },
    gameLog: [...currentState.gameLog, summaryLog],
  };
}

/**
 * Détermine l'équipe qui frappe (toss)
 * @param state - État en phase kicking-team
 * @param rng - Générateur de nombres aléatoires
 * @returns État avec équipe qui frappe déterminée
 */
export function determineKickingTeam(state: ExtendedGameState, rng: () => number): ExtendedGameState {
  if (state.preMatch.phase !== 'kicking-team') return state;

  const toss = Math.floor(rng() * 2);
  const kickingTeam = toss === 0 ? 'A' : 'B';
  const receivingTeam = kickingTeam === 'A' ? 'B' : 'A';

  const logEntry = createLogEntry(
    'action',
    `Toss effectué: ${toss === 0 ? 'Pile' : 'Face'} - ${state.teamNames[kickingTeam === 'A' ? 'teamA' : 'teamB']} frappe, ${state.teamNames[receivingTeam === 'A' ? 'teamA' : 'teamB']} reçoit`
  );

  return {
    ...state,
    preMatch: {
      ...state.preMatch,
      phase: 'setup',
      kickingTeam,
      receivingTeam,
    },
    gameLog: [...state.gameLog, logEntry],
  };
}
