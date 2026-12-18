import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as pollClient from '@/pollClient';
import { buildShareText } from './ShareButton';
import { PlayClient } from './PlayClient';

const mockReplace = vi.fn();
const mockTrack = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: mockReplace,
  }),
}));

vi.mock('@vercel/analytics', () => ({
  track: (...args: unknown[]) => mockTrack(...args),
}));

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe('PlayClient full match flow', () => {
  beforeEach(() => {
    window.localStorage.clear();
    // Most flow tests exercise returning players. The briefing itself has a
    // dedicated test below.
    window.localStorage.setItem('warvel_seen_how_to_play', '1');
    mockReplace.mockReset();
    mockTrack.mockReset();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('redirects to / when opened with no stored side', () => {
    render(<PlayClient rng={createSeededRng(1)} />);
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  it('shows the first-time briefing and starts matchmaking only after confirmation', async () => {
    window.localStorage.removeItem('warvel_seen_how_to_play');
    window.localStorage.setItem('doomsday_draft_side', 'avengers');

    render(<PlayClient rng={createSeededRng(4)} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('How to Play Warvel')).toBeTruthy();
    expect(mockTrack).not.toHaveBeenCalledWith(
      'match_started',
      expect.anything()
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Understood — Find Match' })
    );
    expect(window.localStorage.getItem('warvel_seen_how_to_play')).toBe('1');
    expect(mockTrack).toHaveBeenCalledWith('match_started', { side: 'avengers' });
  });

  it('plays full match start-to-finish, hides draft stats and rival stats, handles forced round 4, share, and analytics', async () => {
    window.localStorage.setItem('doomsday_draft_side', 'avengers');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(
      <PlayClient
        rng={createSeededRng(12)}
        botThinkingMsOverride={100}
        draftRevealMs={50}
        draftPickTimeoutMs={10_000}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockTrack).toHaveBeenCalledWith('match_started', { side: 'avengers' });
    expect(screen.getByText('Draft 1 of 4')).toBeTruthy();
    expect(screen.getByLabelText('Pick timer')).toBeTruthy();

    // No stat labels, stat bars, or revealed character portraits before selection
    expect(screen.queryByText('STR')).toBeNull();
    expect(screen.queryByText('INT')).toBeNull();
    expect(screen.getAllByText('Hidden operative')).toHaveLength(2);
    expect(screen.queryByText('YOUR PICK')).toBeNull();

    // Pair 1 (player): single tap selects while remaining hidden; reveals only after Lock in
    const lockIn = () => screen.getByRole('button', { name: 'Lock in' });
    expect((lockIn() as HTMLButtonElement).disabled).toBe(true);

    const draftButtons1 = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') !== null);
    expect(draftButtons1).toHaveLength(2);
    fireEvent.click(draftButtons1[0]);
    expect(screen.getByText('Draft 1 of 4')).toBeTruthy();
    expect(screen.queryByText('YOUR PICK')).toBeNull();
    expect((lockIn() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(lockIn());

    // Revealed after Lock in with reveal timer
    expect(screen.getByLabelText('Reveal timer')).toBeTruthy();
    expect(screen.getByText('YOUR PICK')).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(60);
    });

    // Pair 2 (bot turn) -> bot thinks -> reveals -> advances
    expect(screen.getByText('Draft 2 of 4')).toBeTruthy();
    expect(screen.getByText(/Doom is thinking/i)).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(110);
    });
    expect(screen.getByText('TO RIVAL')).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(60);
    });

    // Pair 3 (player turn) + taunt visible
    expect(screen.getByText('Draft 3 of 4')).toBeTruthy();
    const draftButtons3 = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') !== null);
    fireEvent.click(draftButtons3[0]);
    fireEvent.click(lockIn());
    await act(async () => {
      vi.advanceTimersByTime(60);
    });

    // Pair 4 (bot turn) -> bot thinks -> reveals -> moves to RECAP
    expect(screen.getByText('Draft 4 of 4')).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(110);
    });
    await act(async () => {
      vi.advanceTimersByTime(60);
    });

    expect(screen.getByText('Recap')).toBeTruthy();
    expect(screen.getByText('Plan your hand. Every card plays once.')).toBeTruthy();
    // Stats now visible on player's 4 cards
    expect(screen.getAllByText('STR').length).toBeGreaterThanOrEqual(4);

    fireEvent.click(screen.getByRole('button', { name: 'Start battle' }));

    // Rounds 1 to 3
    for (let round = 1; round <= 3; round += 1) {
      expect(screen.getByText(`Round ${round} of 4`)).toBeTruthy();
      expect(screen.getAllByLabelText('Face-down card')).toHaveLength(
        5 - round
      );

      const handButtons = screen
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-pressed') !== null);
      fireEvent.click(handButtons[0]);
      fireEvent.click(screen.getByRole('button', { name: 'Play card' }));
      fireEvent.click(screen.getByRole('button', { name: 'Next round' }));
    }

    // Round 4 forced
    expect(screen.getByText('Round 4 of 4')).toBeTruthy();
    expect(screen.getByText('Last cards standing')).toBeTruthy();
    expect(screen.getAllByLabelText('Face-down card')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal' }));
    fireEvent.click(screen.getByRole('button', { name: 'See result' }));

    // Result screen
    expect(screen.getByText('Result')).toBeTruthy();
    expect(screen.getByText('Your four')).toBeTruthy();
    expect(screen.getByLabelText('Round results strip')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Share Result Card (PNG)' })
    ).toBeTruthy();

    // Share copies plain text with emoji strip and no em dashes
    const shareBtn = screen.getByRole('button', { name: 'Share' });
    await act(async () => {
      fireEvent.click(shareBtn);
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    const sharedText = writeText.mock.calls[0][0] as string;
    expect(sharedText).not.toContain('—');
    expect(sharedText).toMatch(/[🟩🟥⬜]{4}/);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();

    // Play again resets match with same side
    fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(screen.getByText('Draft 1 of 4')).toBeTruthy();

    // Analytics assertions (section 12)
    const eventNames = mockTrack.mock.calls.map((c) => c[0]);
    expect(eventNames.filter((n) => n === 'match_started')).toHaveLength(2);
    expect(eventNames.filter((n) => n === 'draft_pick')).toHaveLength(4);
    expect(eventNames.filter((n) => n === 'battle_round')).toHaveLength(4);
    expect(eventNames.filter((n) => n === 'match_completed')).toHaveLength(1);
    expect(eventNames.filter((n) => n === 'share_clicked')).toHaveLength(1);
    expect(eventNames.filter((n) => n === 'play_again')).toHaveLength(1);
  });

  it('auto-locks and reveals a card when the draft pick timer expires', async () => {
    window.localStorage.setItem('doomsday_draft_side', 'doom');

    render(
      <PlayClient
        rng={createSeededRng(9)}
        botThinkingMsOverride={100}
        draftPickTimeoutMs={500}
        draftRevealMs={50}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('Draft 1 of 4')).toBeTruthy();
    expect(screen.getAllByText('Hidden operative')).toHaveLength(2);

    await act(async () => {
      vi.advanceTimersByTime(510);
    });

    expect(screen.getByText('YOUR PICK')).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.getByText('Draft 2 of 4')).toBeTruthy();
  });

  it('shows 8-10s searching screen and falls back to bot when no rival is found', async () => {
    window.localStorage.setItem('doomsday_draft_side', 'avengers');

    render(
      <PlayClient
        rng={createSeededRng(5)}
        searchTimeoutMsOverride={400}
        fallbackBeatMsOverride={40}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText('Searching for rival')).toBeTruthy();
    expect(screen.getByText('Scanning...')).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(410);
    });
    expect(screen.getByText('No rival online — deploying bot')).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(50);
    });
    expect(screen.getByText('Draft 1 of 4')).toBeTruthy();
  });

  it('connects to live PvP match over WebSocket when a rival is found', async () => {
    window.localStorage.setItem('doomsday_draft_side', 'avengers');
    vi.spyOn(pollClient, 'buildMatchWsUrl').mockReturnValue(
      'ws://localhost:8000/ws/match?side=avengers'
    );

    const sentFrames: string[] = [];
    let latestSocket: {
      readyState: number;
      onopen: (() => void) | null;
      onmessage: ((ev: { data: string }) => void) | null;
      onerror: (() => void) | null;
      onclose: (() => void) | null;
      send: (d: string) => void;
      close: () => void;
    } | null = null;

    class MockWebSocket {
      static OPEN = 1;
      readyState = 1;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        latestSocket = this;
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close() {
        this.readyState = 3;
      }
    }

    vi.stubGlobal('WebSocket', MockWebSocket);

    try {
      render(
        <StrictMode>
          <PlayClient connectTimeoutMsOverride={35_000} />
        </StrictMode>
      );
      await act(async () => {
        await Promise.resolve();
      });

      expect(screen.getByText('Connecting to arena')).toBeTruthy();
      expect(latestSocket).not.toBeNull();

      await act(async () => {
        latestSocket?.onopen?.();
        latestSocket?.onmessage?.({
          data: JSON.stringify({
            type: 'SEARCHING',
            queueTimeoutMs: 15_000,
            queueDepth: 1,
            workerPid: 42,
          }),
        });
      });

      expect(screen.getByText('Searching for rival')).toBeTruthy();
      expect(screen.getByText('Queue active · #42')).toBeTruthy();
      expect(screen.getByText('15s')).toBeTruthy();

      await act(async () => {
        latestSocket?.onmessage?.({
          data: JSON.stringify({
            type: 'MATCH_FOUND',
            matchId: 'm1',
            yourSide: 'avengers',
            rivalSide: 'avengers',
            statOrder: ['strength', 'intellect', 'speed', 'magic'],
          }),
        });
      });

      expect(screen.getByText('Rival found')).toBeTruthy();

      await act(async () => {
        latestSocket?.onmessage?.({
          data: JSON.stringify({
            type: 'DRAFT_PAIR',
            pairIndex: 0,
            picker: 'you',
            timeoutMs: 10000,
            pair: [
              { id: 'thor', hint: 'Calls down storm lightning; skips the strategy.' },
              { id: 'doctor-doom', hint: 'Iron monarch forged in science and dark magic.' },
            ],
          }),
        });
      });

      expect(screen.getByText('LIVE PVP')).toBeTruthy();
      expect(screen.getByText('Draft 1 of 4')).toBeTruthy();

      const draftButtons = screen
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-pressed') !== null);
      fireEvent.click(draftButtons[0]);
      fireEvent.click(screen.getByRole('button', { name: 'Lock in' }));

      expect(sentFrames.some((f) => f.includes('"DRAFT_PICK"') && f.includes('"thor"'))).toBe(
        true
      );
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it('formats share text per section 11 without em dashes', () => {
    const dummyCard = {
      id: 'a',
      name: 'Alpha',
      side: 'hero' as const,
      team: 'T',
      strength: 8,
      intellect: 5,
      speed: 5,
      magic: 3,
      hint: 'Hits like a truck. No head for magic.',
    };
    const text = buildShareText({
      playerSide: 'doom',
      match: {
        outcome: 'win',
        playerRoundsWon: 3,
        botRoundsWon: 1,
        draws: 0,
        playerWonStatSum: 24,
        botWonStatSum: 7,
        decidedByTiebreak: false,
        title: 'Comfortable.',
      },
      rounds: [
        { roundIndex: 0, stat: 'strength', playerCard: dummyCard, botCard: dummyCard, outcome: 'player', reason: 'stat', playerStatValue: 8, botStatValue: 6 },
        { roundIndex: 1, stat: 'intellect', playerCard: dummyCard, botCard: dummyCard, outcome: 'bot', reason: 'stat', playerStatValue: 5, botStatValue: 8 },
        { roundIndex: 2, stat: 'speed', playerCard: dummyCard, botCard: dummyCard, outcome: 'player', reason: 'stat', playerStatValue: 7, botStatValue: 4 },
        { roundIndex: 3, stat: 'magic', playerCard: dummyCard, botCard: dummyCard, outcome: 'draw', reason: 'draw', playerStatValue: 3, botStatValue: 3 },
      ],
      playerHand: [dummyCard, dummyCard, dummyCard, dummyCard],
      siteUrl: 'https://doomsdaydraft.example',
    });

    expect(text).toContain(
      'Warvel: I played Team Doom and won 3-1 against the Avengers bot.'
    );
    expect(text).toContain('🟩🟥🟩⬜');
    expect(text).toContain('My four: Alpha, Alpha, Alpha, Alpha');
    expect(text).toContain('https://doomsdaydraft.example');
    expect(text).not.toContain('—');
  });
});
