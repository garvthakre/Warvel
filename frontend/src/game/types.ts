import type { Side, StatKey } from '../config';

export type CharacterSide = 'hero' | 'villain';

export interface Character {
  id: string;
  name: string;
  side: CharacterSide;
  team: string;
  strength: number;
  intellect: number;
  speed: number;
  magic: number;
  hint: string;
  image?: string;
  placeholder?: boolean;
}

export type Rng = () => number;

export type DraftPair = readonly [Character, Character];
export type DraftPicker = 'player' | 'bot';

export type RoundOutcome = 'player' | 'bot' | 'draw';
export type RoundWinReason = 'stat' | 'total' | 'draw';

export interface RoundResult {
  roundIndex: number;
  stat: StatKey;
  playerCard: Character;
  botCard: Character;
  outcome: RoundOutcome;
  reason: RoundWinReason;
  playerStatValue: number;
  botStatValue: number;
}

export type MatchOutcome = 'win' | 'loss' | 'draw';

export interface MatchResult {
  outcome: MatchOutcome;
  playerRoundsWon: number;
  botRoundsWon: number;
  draws: number;
  playerWonStatSum: number;
  botWonStatSum: number;
  decidedByTiebreak: boolean;
  title: string;
}

export interface DealResult {
  pairs: DraftPair[];
  statOrder: StatKey[];
}

export type PlayerSide = Side;
