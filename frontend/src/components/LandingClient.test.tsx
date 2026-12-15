import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { formatCountdown, getTargetDate } from './Countdown';
import { APP_CONFIG } from '@/config';
import { LandingClient } from './LandingClient';

const mockPush = vi.fn();
const mockTrack = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
  }),
}));

vi.mock('@vercel/analytics', () => ({
  track: (...args: unknown[]) => mockTrack(...args),
}));

describe('Countdown', () => {
  it('shows remaining time before target and "In theaters now" at/after target', () => {
    const target = getTargetDate();
    const before = new Date(
      target.getTime() - (2 * 86400 + 3 * 3600 + 4 * 60) * 1000
    );
    expect(formatCountdown(before, target)).toEqual({
      released: false,
      text: '2d 03h 04m',
    });

    expect(formatCountdown(new Date(target.getTime()), target)).toEqual({
      released: true,
      text: 'In theaters now',
    });

    expect(formatCountdown(new Date(target.getTime() + 60_000), target)).toEqual({
      released: true,
      text: 'In theaters now',
    });
  });
});

describe('LandingClient states, poll integration, and analytics', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockTrack.mockReset();
    vi.restoreAllMocks();
  });

  it('state 1: no side chosen -> Play disabled ("Pick a side first"), poll shows % with no side marked', () => {
    render(
      <LandingClient
        pollOverride={{ status: 'ready', data: { avengers: 60, doom: 40 } }}
      />
    );

    const playBtn = screen.getByRole('button', { name: 'Pick a side first' });
    expect((playBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('60%')).toBeTruthy();
    expect(screen.getByText('40%')).toBeTruthy();
    expect(screen.queryByText('YOUR VOTE')).toBeNull();
    expect(mockTrack).toHaveBeenCalledWith('landing_view');
  });

  it('state 2: choosing a side updates Play label, outlines selected card, dims other, and fires side_selected', () => {
    render(
      <LandingClient
        pollOverride={{ status: 'ready', data: { avengers: 20, doom: 20 } }}
      />
    );

    const avengersCard = screen.getByRole('button', { name: /Avengers/i });
    const doomCard = screen.getByRole('button', { name: /Doom/i });

    fireEvent.click(avengersCard);
    expect(avengersCard.className).toContain('bg-avengers-deep');
    expect(doomCard.className).toContain('opacity-60');
    expect(mockTrack).toHaveBeenCalledWith('side_selected', { side: 'avengers' });

    const playBtn = screen.getByRole('button', { name: 'Play as Avengers' });
    expect((playBtn as HTMLButtonElement).disabled).toBe(false);
  });

  it('state 3: already voted on device blocks second vote API call while keeping side selection working', async () => {
    window.localStorage.setItem('doomsday_draft_voted_side', 'avengers');
    window.localStorage.setItem('doomsday_draft_side', 'avengers');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ avengers: 30, doom: 20 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(<LandingClient />);

    await waitFor(() => {
      expect(screen.getByText('YOUR VOTE')).toBeTruthy();
    });

    const avengersCard = screen.getByRole('button', {
      name: /Plenty of heroes/i,
    }) as HTMLButtonElement;
    const doomCard = screen.getByRole('button', {
      name: /One ruler/i,
    }) as HTMLButtonElement;
    expect(avengersCard.disabled).toBe(false);
    expect(doomCard.disabled).toBe(false);

    // Side cards remain interactive for match play, without re-voting
    fireEvent.click(doomCard);
    fireEvent.click(screen.getByRole('button', { name: 'Play as Doom' }));

    expect(mockPush).toHaveBeenCalledWith('/play');
    expect(mockTrack).toHaveBeenCalledWith('play_clicked', { side: 'doom' });
    expect(mockTrack).not.toHaveBeenCalledWith(
      'vote_committed',
      expect.anything()
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1); // Only initial GET /api/poll
  });

  it('state 4: when poll API is down, landing page still works and shows local territory bar', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network down'));

    render(<LandingClient />);

    await waitFor(() => {
      expect(screen.getByText('LOCAL SPLIT')).toBeTruthy();
    });
    expect(screen.getByLabelText('Side poll')).toBeTruthy();
    expect(screen.getByText('Pick a side.')).toBeTruthy();
    expect(screen.getByText(APP_CONFIG.footer.credit)).toBeTruthy();
    expect(screen.getByLabelText('X')).toBeTruthy();
    expect(screen.getByLabelText('LinkedIn')).toBeTruthy();
  });

  it('state 5: zero total votes shows prompt instead of vote counts', () => {
    render(
      <LandingClient
        pollOverride={{ status: 'ready', data: { avengers: 0, doom: 0 } }}
      />
    );
    expect(
      screen.getByText('Be one of the first to pick a side.')
    ).toBeTruthy();
  });

  it('commits vote once on first Play click when not yet voted', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ avengers: 10, doom: 10 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ avengers: 10, doom: 11 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    render(<LandingClient />);

    await waitFor(() => {
      expect(screen.getAllByText('50%')).toHaveLength(2);
    });

    fireEvent.click(screen.getByRole('button', { name: /Doom/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Play as Doom' }));

    expect(window.localStorage.getItem('doomsday_draft_voted_side')).toBe('doom');
    expect(mockTrack).toHaveBeenCalledWith('vote_committed', { side: 'doom' });
    expect(mockPush).toHaveBeenCalledWith('/play');
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });
});
