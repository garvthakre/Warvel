import { describe, expect, it } from 'vitest';
import characters from '../data/characters.json';
import {
  dealMatch,
  getBotThinkingDelayMs,
  getDraftPicker,
  getRivalSide,
  pickBotBattleCard,
  pickBotDraftCard,
  pickRivalTaunt,
  resolveDraftPick,
  resolveMatch,
  resolveRound,
  scoreCardForDraft,
  type Character,
  type RoundResult,
} from './index';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const dataset = characters as Character[];

function makeCard(
  id: string,
  side: 'hero' | 'villain',
  stats: [number, number, number, number]
): Character {
  return {
    id,
    name: id,
    side,
    team: 'Test',
    strength: stats[0],
    intellect: stats[1],
    speed: stats[2],
    magic: stats[3],
    hint: 'Hits like a truck. No head for magic.',
  };
}

describe('dealMatch', () => {
  it('deals 8 purely random distinct cards into 4 pairs and 4 unique stats', () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const { pairs, statOrder } = dealMatch(dataset, createSeededRng(seed));
      expect(pairs).toHaveLength(4);
      const dealt = pairs.flat();
      expect(dealt).toHaveLength(8);
      const uniqueIds = new Set(dealt.map((c) => c.id));
      expect(uniqueIds.size).toBe(8);

      expect(statOrder).toHaveLength(4);
      expect(new Set(statOrder).size).toBe(4);
    }
  });

  it('is deterministic for a given seeded generator', () => {
    const first = dealMatch(dataset, createSeededRng(42));
    const second = dealMatch(dataset, createSeededRng(42));
    expect(first).toEqual(second);
  });

  it('throws when dataset has fewer than 8 characters', () => {
    expect(() => dealMatch(dataset.slice(0, 7))).toThrow();
  });
});

describe('draft resolution and leftover assignment', () => {
  it('alternates pick order: pair 1 player, pair 2 bot, pair 3 player, pair 4 bot', () => {
    expect(getDraftPicker(0)).toBe('player');
    expect(getDraftPicker(1)).toBe('bot');
    expect(getDraftPicker(2)).toBe('player');
    expect(getDraftPicker(3)).toBe('bot');
  });

  it('assigns picked card to picker and leftover card to rival', () => {
    const a = makeCard('card-a', 'hero', [9, 5, 6, 2]);
    const b = makeCard('card-b', 'villain', [6, 8, 3, 5]);

    const playerTurn = resolveDraftPick([a, b], 'player', 'card-a');
    expect(playerTurn.playerCard.id).toBe('card-a');
    expect(playerTurn.botCard.id).toBe('card-b');

    const botTurn = resolveDraftPick([a, b], 'bot', 'card-a');
    expect(botTurn.botCard.id).toBe('card-a');
    expect(botTurn.playerCard.id).toBe('card-b');
  });

  it('throws if picked card is not in the pair', () => {
    const a = makeCard('card-a', 'hero', [9, 5, 6, 2]);
    const b = makeCard('card-b', 'villain', [6, 8, 3, 5]);
    expect(() => resolveDraftPick([a, b], 'player', 'card-c')).toThrow();
  });
});

describe('bot determinism', () => {
  it('computes draft score as (2 * highest) + total', () => {
    const c = makeCard('c', 'hero', [9, 5, 6, 2]);
    expect(scoreCardForDraft(c)).toBe(2 * 9 + 22);
  });

  it('picks higher draft value when rng < smartProbability and random otherwise', () => {
    const stronger = makeCard('stronger', 'hero', [10, 5, 4, 3]); // 20 + 22 = 42
    const weaker = makeCard('weaker', 'hero', [7, 6, 5, 2]); // 14 + 20 = 34

    // First rng call 0.1 (< 0.65) -> picks stronger
    expect(pickBotDraftCard([weaker, stronger], () => 0.1).id).toBe('stronger');
    // First rng call 0.9 (>= 0.65), second rng call 0.2 (< 0.5) -> picks left (weaker)
    const seq = [0.9, 0.2];
    let idx = 0;
    expect(pickBotDraftCard([weaker, stronger], () => seq[idx++]).id).toBe(
      'weaker'
    );
  });

  it('picks highest stat card in battle when smart, or random unused otherwise', () => {
    const lowSpeed = makeCard('low', 'villain', [9, 5, 2, 6]);
    const highSpeed = makeCard('high', 'villain', [3, 5, 9, 5]);

    expect(
      pickBotBattleCard([lowSpeed, highSpeed], 'speed', () => 0.1).id
    ).toBe('high');

    const seq = [0.95, 0.0];
    let idx = 0;
    expect(
      pickBotBattleCard([lowSpeed, highSpeed], 'speed', () => seq[idx++]).id
    ).toBe('low');
  });

  it('never repeats rival taunt back-to-back', () => {
    const rng = createSeededRng(7);
    let prev: string | null = null;
    for (let i = 0; i < 30; i += 1) {
      const next = pickRivalTaunt('doom', prev, rng);
      expect(next).not.toBe(prev);
      prev = next;
    }
    expect(getRivalSide('avengers')).toBe('doom');
    expect(getRivalSide('doom')).toBe('avengers');
  });

  it('produces thinking delay within 900 to 1400 ms', () => {
    expect(getBotThinkingDelayMs(() => 0)).toBe(900);
    expect(getBotThinkingDelayMs(() => 0.9999)).toBe(1400);
  });
});

describe('round and match tie-break resolution', () => {
  it('resolves round by higher stat, then total stats, then draw', () => {
    const pHigh = makeCard('p-high', 'hero', [9, 4, 5, 2]); // str 9, total 20
    const bLow = makeCard('b-low', 'villain', [7, 6, 5, 4]); // str 7, total 22
    const r1 = resolveRound(0, 'strength', pHigh, bLow);
    expect(r1.outcome).toBe('player');
    expect(r1.reason).toBe('stat');

    // Equal round stat (speed=5), higher total wins
    const r2 = resolveRound(1, 'speed', pHigh, bLow);
    expect(r2.outcome).toBe('bot');
    expect(r2.reason).toBe('total');

    // Equal round stat and equal total -> draw
    const pTie = makeCard('p-tie', 'hero', [8, 4, 6, 3]); // total 21, speed 6
    const bTie = makeCard('b-tie', 'villain', [4, 8, 6, 3]); // total 21, speed 6
    const r3 = resolveRound(2, 'speed', pTie, bTie);
    expect(r3.outcome).toBe('draw');
    expect(r3.reason).toBe('draw');
  });

  it('resolves 4-0, 3-1, 1-3, 0-4 match outcomes and titles', () => {
    const p = makeCard('p', 'hero', [9, 5, 6, 2]);
    const b = makeCard('b', 'villain', [5, 7, 4, 4]);
    const makeRounds = (outcomes: Array<'player' | 'bot' | 'draw'>): RoundResult[] =>
      outcomes.map((outcome, i) => ({
        roundIndex: i,
        stat: 'strength',
        playerCard: p,
        botCard: b,
        outcome,
        reason: outcome === 'draw' ? 'draw' : 'stat',
        playerStatValue: outcome === 'player' ? 9 : 5,
        botStatValue: outcome === 'bot' ? 8 : 5,
      }));

    expect(resolveMatch(makeRounds(['player', 'player', 'player', 'player']))).toMatchObject({
      outcome: 'win',
      title: 'Clean sweep.',
      decidedByTiebreak: false,
    });
    expect(resolveMatch(makeRounds(['player', 'player', 'player', 'bot']))).toMatchObject({
      outcome: 'win',
      title: 'Comfortable.',
      decidedByTiebreak: false,
    });
    expect(resolveMatch(makeRounds(['player', 'bot', 'bot', 'bot']))).toMatchObject({
      outcome: 'loss',
      title: "You'll live.",
      decidedByTiebreak: false,
    });
    expect(resolveMatch(makeRounds(['bot', 'bot', 'bot', 'bot']))).toMatchObject({
      outcome: 'loss',
      title: 'Rough draft.',
      decidedByTiebreak: false,
    });
  });

  it('resolves 2-2 and 1-1 tied round scores as a draw', () => {
    const p = makeCard('p', 'hero', [9, 5, 6, 2]);
    const b = makeCard('b', 'villain', [5, 7, 4, 4]);

    const twoTwoDraw: RoundResult[] = [
      { roundIndex: 0, stat: 'strength', playerCard: p, botCard: b, outcome: 'player', reason: 'stat', playerStatValue: 9, botStatValue: 5 },
      { roundIndex: 1, stat: 'speed', playerCard: p, botCard: b, outcome: 'player', reason: 'stat', playerStatValue: 8, botStatValue: 4 },
      { roundIndex: 2, stat: 'intellect', playerCard: p, botCard: b, outcome: 'bot', reason: 'stat', playerStatValue: 5, botStatValue: 7 },
      { roundIndex: 3, stat: 'magic', playerCard: p, botCard: b, outcome: 'bot', reason: 'stat', playerStatValue: 2, botStatValue: 7 },
    ];
    expect(resolveMatch(twoTwoDraw)).toMatchObject({
      outcome: 'draw',
      playerRoundsWon: 2,
      botRoundsWon: 2,
      decidedByTiebreak: false,
      title: 'Nobody blinked.',
    });

    const oneOneDraw: RoundResult[] = [
      { roundIndex: 0, stat: 'strength', playerCard: p, botCard: b, outcome: 'player', reason: 'stat', playerStatValue: 7, botStatValue: 5 },
      { roundIndex: 1, stat: 'speed', playerCard: p, botCard: b, outcome: 'draw', reason: 'draw', playerStatValue: 6, botStatValue: 6 },
      { roundIndex: 2, stat: 'intellect', playerCard: p, botCard: b, outcome: 'draw', reason: 'draw', playerStatValue: 5, botStatValue: 5 },
      { roundIndex: 3, stat: 'magic', playerCard: p, botCard: b, outcome: 'bot', reason: 'stat', playerStatValue: 3, botStatValue: 9 },
    ];
    expect(resolveMatch(oneOneDraw)).toMatchObject({
      outcome: 'draw',
      playerRoundsWon: 1,
      botRoundsWon: 1,
      decidedByTiebreak: false,
      title: 'Nobody blinked.',
    });
  });
});
