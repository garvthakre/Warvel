import { APP_CONFIG, STAT_KEYS, type Side, type StatKey } from '../config';
import type { Character, DraftPair, Rng } from './types';

const DOOM_TAUNTS = [
  "I'll take that, thank you.",
  'You left me the good one.',
  'Noted. Weak choice.',
  'Predictable.',
  'Your move, if you must.',
] as const;

const AVENGERS_TAUNTS = [
  'Good pick. Not good enough.',
  "We'll take it from here.",
  'Thanks for the gift.',
  'Nice try.',
  'Still your turn.',
] as const;

/**
 * Bot draft heuristic per section 7.7:
 * value = (2 * highest stat) + total of stats.
 */
export function scoreCardForDraft(card: Character): number {
  const values = STAT_KEYS.map((key) => card[key]);
  const highest = Math.max(...values);
  const total = values.reduce((sum, v) => sum + v, 0);
  return 2 * highest + total;
}

/**
 * Selects a card for the bot from a draft pair using configured probability
 * (0.65 smart, 0.35 random) and an injectable RNG.
 */
export function pickBotDraftCard(
  pair: DraftPair,
  rng: Rng = Math.random,
  smartProbability: number = APP_CONFIG.bot.draftSmartProbability
): Character {
  const [left, right] = pair;
  if (rng() < smartProbability) {
    const leftScore = scoreCardForDraft(left);
    const rightScore = scoreCardForDraft(right);
    if (leftScore > rightScore) return left;
    if (rightScore > leftScore) return right;
    return rng() < 0.5 ? left : right;
  }
  return rng() < 0.5 ? left : right;
}

/**
 * Selects an unused card for the bot to play in a battle round without
 * seeing the player's card (0.7 highest in round stat, 0.3 random unused).
 */
export function pickBotBattleCard(
  unusedCards: readonly Character[],
  stat: StatKey,
  rng: Rng = Math.random,
  smartProbability: number = APP_CONFIG.bot.battleSmartProbability
): Character {
  if (unusedCards.length === 0) {
    throw new Error('Bot has no unused cards remaining.');
  }
  if (unusedCards.length === 1) {
    return unusedCards[0];
  }

  if (rng() < smartProbability) {
    const maxVal = Math.max(...unusedCards.map((c) => c[stat]));
    const best = unusedCards.filter((c) => c[stat] === maxVal);
    return best[Math.floor(rng() * best.length)];
  }

  return unusedCards[Math.floor(rng() * unusedCards.length)];
}

/**
 * Returns the rival's side given the player's side.
 */
export function getRivalSide(playerSide: Side): Side {
  return playerSide === 'avengers' ? 'doom' : 'avengers';
}

/**
 * Picks a rival taunt line from section 11 without immediate repeats.
 */
export function pickRivalTaunt(
  rivalSide: Side,
  previousTaunt: string | null = null,
  rng: Rng = Math.random
): string {
  const pool = rivalSide === 'doom' ? DOOM_TAUNTS : AVENGERS_TAUNTS;
  const candidates = previousTaunt
    ? pool.filter((line) => line !== previousTaunt)
    : [...pool];
  return candidates[Math.floor(rng() * candidates.length)];
}

/**
 * Generates the bot thinking delay in ms (900 to 1400ms by default).
 */
export function getBotThinkingDelayMs(rng: Rng = Math.random): number {
  const { thinkingMinMs, thinkingMaxMs } = APP_CONFIG.bot;
  return Math.floor(thinkingMinMs + rng() * (thinkingMaxMs - thinkingMinMs + 1));
}
