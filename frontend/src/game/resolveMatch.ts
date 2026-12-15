import type { MatchOutcome, MatchResult, RoundResult } from './types';

function getResultTitle(
  outcome: MatchOutcome,
  playerRoundsWon: number,
  botRoundsWon: number
): string {
  if (outcome === 'draw') {
    return 'Nobody blinked.';
  }
  if (outcome === 'win') {
    if (playerRoundsWon === 4 && botRoundsWon === 0) return 'Clean sweep.';
    return 'Comfortable.';
  }
  if (playerRoundsWon === 0 && botRoundsWon === 4) return 'Rough draft.';
  return "You'll live.";
}

/**
 * Resolves a 4-round match:
 * 1. More rounds won wins.
 * 2. Equal rounds won (e.g. 2-2 or 1-1) results in a draw.
 */
export function resolveMatch(rounds: readonly RoundResult[]): MatchResult {
  let playerRoundsWon = 0;
  let botRoundsWon = 0;
  let draws = 0;
  let playerWonStatSum = 0;
  let botWonStatSum = 0;

  for (const round of rounds) {
    if (round.outcome === 'player') {
      playerRoundsWon += 1;
      playerWonStatSum += round.playerStatValue;
    } else if (round.outcome === 'bot') {
      botRoundsWon += 1;
      botWonStatSum += round.botStatValue;
    } else {
      draws += 1;
    }
  }

  let outcome: MatchOutcome;
  if (playerRoundsWon > botRoundsWon) {
    outcome = 'win';
  } else if (botRoundsWon > playerRoundsWon) {
    outcome = 'loss';
  } else {
    outcome = 'draw';
  }

  return {
    outcome,
    playerRoundsWon,
    botRoundsWon,
    draws,
    playerWonStatSum,
    botWonStatSum,
    decidedByTiebreak: false,
    title: getResultTitle(outcome, playerRoundsWon, botRoundsWon),
  };
}
