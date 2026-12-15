import type { StatKey } from '../config';
import type { Character, RoundResult } from './types';

export function getStatTotal(card: Character): number {
  return card.strength + card.intellect + card.speed + card.magic;
}

/**
 * Resolves a single battle round per section 7.4:
 * 1. Higher value in the round's stat wins.
 * 2. If equal, higher total of all four stats wins.
 * 3. If still equal, draw (no point to either side).
 */
export function resolveRound(
  roundIndex: number,
  stat: StatKey,
  playerCard: Character,
  botCard: Character
): RoundResult {
  const playerStatValue = playerCard[stat];
  const botStatValue = botCard[stat];

  if (playerStatValue > botStatValue) {
    return {
      roundIndex,
      stat,
      playerCard,
      botCard,
      outcome: 'player',
      reason: 'stat',
      playerStatValue,
      botStatValue,
    };
  }

  if (botStatValue > playerStatValue) {
    return {
      roundIndex,
      stat,
      playerCard,
      botCard,
      outcome: 'bot',
      reason: 'stat',
      playerStatValue,
      botStatValue,
    };
  }

  const playerTotal = getStatTotal(playerCard);
  const botTotal = getStatTotal(botCard);

  if (playerTotal > botTotal) {
    return {
      roundIndex,
      stat,
      playerCard,
      botCard,
      outcome: 'player',
      reason: 'total',
      playerStatValue,
      botStatValue,
    };
  }

  if (botTotal > playerTotal) {
    return {
      roundIndex,
      stat,
      playerCard,
      botCard,
      outcome: 'bot',
      reason: 'total',
      playerStatValue,
      botStatValue,
    };
  }

  return {
    roundIndex,
    stat,
    playerCard,
    botCard,
    outcome: 'draw',
    reason: 'draw',
    playerStatValue,
    botStatValue,
  };
}
