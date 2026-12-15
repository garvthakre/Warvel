import { STAT_KEYS, type StatKey } from '../config';
import type { Character, DealResult, DraftPair, Rng } from './types';

/**
 * Returns a shuffled copy of `items` using Fisher-Yates and an injectable RNG.
 */
export function shuffleWithRng<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Deals 8 purely random distinct characters from the full roster,
 * splits them into 4 pairs, and returns a random permutation of the 4 stats.
 */
export function dealMatch(
  characters: readonly Character[],
  rng: Rng = Math.random
): DealResult {
  if (characters.length < 8) {
    throw new Error('Dataset must contain at least 8 total characters.');
  }

  const selectedEight = shuffleWithRng(characters, rng).slice(0, 8);

  const pairs: DraftPair[] = [
    [selectedEight[0], selectedEight[1]],
    [selectedEight[2], selectedEight[3]],
    [selectedEight[4], selectedEight[5]],
    [selectedEight[6], selectedEight[7]],
  ];

  const statOrder: StatKey[] = shuffleWithRng(STAT_KEYS, rng);

  return { pairs, statOrder };
}
