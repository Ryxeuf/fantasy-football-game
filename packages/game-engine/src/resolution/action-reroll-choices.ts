import type { RNG } from '../core/types';
import type { ResolutionContext } from './contracts';

/** Connect eligible engine rolls to a persistent coach-owned decision. */
export function bindActionRerolls(context: ResolutionContext, dice: RNG, actorId: string): void {
  let index = 0;
  dice.chooseActionReroll = (state, request) => {
    const player = state.players.find(p => p.id === request.playerId);
    if (!player || player.id !== actorId || player.team !== state.currentPlayer) return false;
    context.state = state;
    return context.decide({
      key: `action-reroll/${request.playerId}/${request.purpose}/${request.skill}/${index++}`,
      rule: request.skill === 'pro' ? 'pro-reroll' : 'pass-reroll',
      coach: player.team,
      required: false,
      options: [
        { id: 'accept-reroll', kind: 'accept' },
        { id: 'decline-reroll', kind: 'decline' },
      ],
    }).kind === 'accept';
  };
}
