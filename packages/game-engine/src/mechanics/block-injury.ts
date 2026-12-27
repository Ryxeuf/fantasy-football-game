import { isSeason2Rules } from '../core/ruleset';
import type {
  CasualtyOutcome,
  GameState,
  LastingInjuryDetail,
  LastingInjuryType,
  PendingApothecary,
  Player,
  RNG,
} from '../core/types';
import { hasSkill } from '../skills/skill-effects';
import {
  applyCharacteristicReduction,
  isAtCharacteristicReductionFloor,
} from '../utils/advancements';
import { rollDie } from '../utils/dice';
import { createLogEntry } from '../utils/logging';
import { isApothecaryAvailable } from './apothecary';
import { movePlayerToDugoutZone } from './dugout';
import { hasRegeneration, tryRegeneration } from './regeneration';

export interface FinalizedBlockInjury {
  playerId: string;
  team: Player['team'];
  causedById: string | null;
  outcome: Exclude<CasualtyOutcome, 'badly_hurt'>;
  injuryType: LastingInjuryType | null;
  missNextMatch: boolean;
}

export interface BlockInjuryChoices {
  useApothecary(state: GameState, injury: PendingApothecary): boolean;
  keepOriginalCasualty(state: GameState, injury: PendingApothecary): boolean;
  recordLastingInjury(injury: FinalizedBlockInjury): void;
}

interface CasualtyRoll {
  roll: number;
  outcome: CasualtyOutcome;
}

const LASTING_INJURY_TABLE = ['av', 'av', 'ma', 'pa', 'ag', 'st'] as const;

function logOutcome(state: GameState, player: Player, message: string): GameState {
  const log = createLogEntry('action', message, player.id, player.team);
  return { ...state, gameLog: [...state.gameLog, log] };
}

function moveToReserves(state: GameState, player: Player): GameState {
  const reserved = movePlayerToDugoutZone(state, player.id, 'reserves', player.team);
  return {
    ...reserved,
    players: reserved.players.map(p => (p.id === player.id ? { ...p, stunned: false } : p)),
  };
}

function spendApothecary(state: GameState, team: Player['team']): GameState {
  const teamKey = team === 'A' ? 'teamA' : 'teamB';
  return {
    ...state,
    apothecaryAvailable: {
      ...state.apothecaryAvailable,
      [teamKey]: state.apothecaryAvailable[teamKey] - 1,
    },
  };
}

function canUseApothecary(state: GameState, player: Player): boolean {
  const teamKey = player.team === 'A' ? 'teamA' : 'teamB';
  const journeymen = state.preMatch?.journeymen?.[teamKey]?.players;
  return (
    isApothecaryAvailable(state, player.id) &&
    !(isSeason2Rules(state.ruleset) && (player.isJourneyman || journeymen?.includes(player.id)))
  );
}

function rollCasualty(
  state: GameState,
  player: Player,
  rng: RNG,
  apothecary: boolean
): { state: GameState; casualty: CasualtyRoll } {
  const season2 = isSeason2Rules(state.ruleset);
  const purpose = apothecary ? 'apothecary-casualty' : 'casualty';
  const rawRoll = rollDie(rng, 16, purpose, player.id);
  const roll = Math.min(16, rawRoll + (hasSkill(player, 'decay') ? 1 : 0));
  const outcome =
    roll <= (season2 ? 6 : 8)
      ? 'badly_hurt'
      : roll <= (season2 ? 9 : 10)
        ? 'seriously_hurt'
        : roll <= 12
          ? 'serious_injury'
          : roll <= 14
            ? 'lasting_injury'
            : 'dead';
  const log = createLogEntry(
    'dice',
    `Jet de gravité (${apothecary ? 'apothicaire' : 'blessure'}) : ${roll}`,
    player.id,
    player.team,
    { casualtyRoll: roll, rawCasualtyRoll: rawRoll, outcome }
  );
  return { state: { ...state, gameLog: [...state.gameLog, log] }, casualty: { roll, outcome } };
}

function rollCharacteristicLoss(
  rng: RNG,
  player: Player,
  season2: boolean
): { player: Player; injuryType: LastingInjuryType } | undefined {
  const stats = { ...player, pa: player.pa || null };
  const eligible = LASTING_INJURY_TABLE.map(
    stat => !isAtCharacteristicReductionFloor(stat, stats[stat])
  );
  const canReroll = season2 && eligible.some(Boolean);
  do {
    const index = rollDie(rng, 6, 'lasting-injury', player.id) - 1;
    if (eligible[index]) {
      const stat = LASTING_INJURY_TABLE[index];
      const reduced = applyCharacteristicReduction(stats, stat);
      return { player: { ...player, ...reduced, pa: reduced.pa ?? 0 }, injuryType: `-1${stat}` };
    }
  } while (canReroll);
}

function applyCasualty(
  state: GameState,
  player: Player,
  outcome: CasualtyOutcome,
  rng: RNG,
  choices: BlockInjuryChoices,
  causedById: string | undefined
): GameState {
  const loss =
    outcome === 'lasting_injury'
      ? rollCharacteristicLoss(rng, player, isSeason2Rules(state.ruleset))
      : undefined;
  if (outcome === 'lasting_injury' && !loss) outcome = 'seriously_hurt';
  const injuryType = loss?.injuryType ?? (outcome === 'serious_injury' ? 'niggling' : null);
  const missNextMatch = outcome !== 'badly_hurt' && outcome !== 'dead';
  const details: LastingInjuryDetail | undefined = missNextMatch
    ? { outcome, injuryType: injuryType ?? 'niggling', missNextMatch }
    : undefined;
  const lastingInjuryDetails = { ...state.lastingInjuryDetails };
  if (details) lastingInjuryDetails[player.id] = details;
  else delete lastingInjuryDetails[player.id];
  if (outcome !== 'badly_hurt') {
    choices.recordLastingInjury({
      playerId: player.id,
      team: player.team,
      causedById: causedById ?? null,
      outcome,
      injuryType,
      missNextMatch,
    });
  }
  return logOutcome(
    {
      ...state,
      lastingInjuryDetails,
      casualtyResults: { ...state.casualtyResults, [player.id]: outcome },
      players: state.players.map(p => (p.id === player.id && loss ? loss.player : p)),
    },
    player,
    `${player.name} sort sur blessure (${outcome})`
  );
}

function resolveCasualty(
  state: GameState,
  player: Player,
  rng: RNG,
  choices: BlockInjuryChoices,
  forcedBadlyHurt: boolean,
  causedById?: string
): GameState {
  state = movePlayerToDugoutZone(state, player.id, 'casualty', player.team);
  const injured = state.players.find(p => p.id === player.id) ?? player;
  if (causedById) {
    const stats = state.matchStats[causedById] ?? {
      touchdowns: 0,
      casualties: 0,
      completions: 0,
      interceptions: 0,
      mvp: false,
    };
    state.matchStats[causedById] = { ...stats, casualties: stats.casualties + 1 };
  }

  const season2 = isSeason2Rules(state.ruleset);
  const regenerates = hasRegeneration(state, player.id);
  if (!season2 && regenerates) {
    const recovered = tryRegeneration(state, player.id, rng, 'casualty', {
      clearCasualtyRecord: false,
    });
    if (recovered) return recovered;
  }

  let outcome: CasualtyOutcome = 'badly_hurt';
  if (!forcedBadlyHurt) {
    const original = rollCasualty(state, injured, rng, false);
    state = original.state;
    outcome = original.casualty.outcome;
    const pending: PendingApothecary = {
      playerId: player.id,
      team: player.team,
      injuryType: 'casualty',
      originalCasualtyOutcome: outcome,
      originalCasualtyRoll: original.casualty.roll,
      fallbackToRegeneration: season2 && regenerates,
      causedById,
    };
    if (canUseApothecary(state, player) && choices.useApothecary(state, pending)) {
      state = spendApothecary(state, player.team);
      const replacement = rollCasualty(state, injured, rng, true);
      state = replacement.state;
      if (!choices.keepOriginalCasualty(state, pending)) outcome = replacement.casualty.outcome;
      if (outcome === 'badly_hurt') {
        return logOutcome(
          moveToReserves(state, injured),
          player,
          `${player.name} est soigné et rejoint les réserves`
        );
      }
    }
  }

  if (season2 && regenerates) {
    const recovered = tryRegeneration(state, player.id, rng, 'casualty', {
      clearCasualtyRecord: false,
    });
    if (recovered) return recovered;
  }
  return applyCasualty(state, injured, outcome, rng, choices, causedById);
}

export function resolveBlockInjury(
  state: GameState,
  player: Player,
  injuryRoll: number,
  rng: RNG,
  choices: BlockInjuryChoices,
  crowd: boolean,
  causedById?: string
): GameState {
  const stunty = hasSkill(player, 'stunty');
  const stunnedThreshold = stunty ? 6 : 7;
  const thickSkullPreventsKO =
    injuryRoll === stunnedThreshold + 1 && hasSkill(player, 'thick-skull');
  if (injuryRoll <= stunnedThreshold || thickSkullPreventsKO) {
    if (crowd)
      return logOutcome(
        moveToReserves(state, player),
        player,
        `${player.name} rejoint les réserves`
      );
    return logOutcome(
      {
        ...state,
        players: state.players.map(p =>
          p.id === player.id ? { ...p, stunned: true, state: 'stunned', stunnedThisTurn: p.team === state.currentPlayer } : p
        ),
      },
      player,
      `${player.name} est sonné`
    );
  }
  if (injuryRoll <= (stunty ? 8 : 9)) {
    const pending: PendingApothecary = { playerId: player.id, team: player.team, injuryType: 'ko' };
    if (canUseApothecary(state, player) && choices.useApothecary(state, pending)) {
      state = spendApothecary(state, player.team);
      if (crowd)
        return logOutcome(
          moveToReserves(state, player),
          player,
          `${player.name} est soigné et rejoint les réserves`
        );
      return logOutcome(
        {
          ...state,
          players: state.players.map(p =>
            p.id === player.id ? { ...p, stunned: true, state: 'stunned', stunnedThisTurn: p.team === state.currentPlayer } : p
          ),
        },
        player,
        `${player.name} est soigné et reste sonné`
      );
    }
    return logOutcome(
      movePlayerToDugoutZone(state, player.id, 'knockedOut', player.team),
      player,
      `${player.name} est KO et retiré du terrain`
    );
  }
  return resolveCasualty(state, player, rng, choices, stunty && injuryRoll === 9, causedById);
}
