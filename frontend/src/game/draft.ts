import type { Character, DraftPair, DraftPicker } from './types';

/**
 * Draft pick order per section 7.2:
 * pair 1 (index 0) -> player, pair 2 (index 1) -> bot,
 * pair 3 (index 2) -> player, pair 4 (index 3) -> bot.
 */
export function getDraftPicker(pairIndex: number): DraftPicker {
  return pairIndex % 2 === 0 ? 'player' : 'bot';
}

/**
 * Assigns the chosen card to the active picker and automatically assigns
 * the leftover card to the rival.
 */
export function resolveDraftPick(
  pair: DraftPair,
  picker: DraftPicker,
  pickedCardId: string
): { playerCard: Character; botCard: Character } {
  const [first, second] = pair;
  if (pickedCardId !== first.id && pickedCardId !== second.id) {
    throw new Error(`Card "${pickedCardId}" is not in the current draft pair.`);
  }

  const picked = pickedCardId === first.id ? first : second;
  const leftover = pickedCardId === first.id ? second : first;

  return picker === 'player'
    ? { playerCard: picked, botCard: leftover }
    : { playerCard: leftover, botCard: picked };
}
