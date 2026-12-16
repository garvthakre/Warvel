'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { trackEvent } from '@/analytics';
import { Countdown } from '@/components/Countdown';
import { Footer } from '@/components/Footer';
import { PollBar, type PollData, type PollStatus } from '@/components/PollBar';
import { SideBand } from '@/components/SideBand';
import { APP_CONFIG, type Side } from '@/config';
import { fetchPoll, submitVote } from '@/pollClient';
import {
  getStoredSide,
  getVotedSide,
  setStoredSide,
  setVotedSide,
} from '@/storage';

export interface LandingPollOverride {
  status: PollStatus;
  data: PollData | null;
}

interface LandingClientProps {
  pollOverride?: LandingPollOverride;
  nowOverride?: Date;
  artMap?: Record<string, string>;
}

const subscribeNoop = () => () => {};

export function SideEmblem({
  side,
  size = 32,
  className = '',
}: {
  side: Side;
  size?: number;
  className?: string;
}) {
  if (side === 'avengers') {
    return (
      <svg
        className={`block ${className}`}
        viewBox="0 0 48 48"
        width={size}
        height={size}
        aria-hidden="true"
      >
        <polygon
          points="24,4 42,14 42,34 24,44 6,34 6,14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
        />
        <polyline
          points="15,31 24,13 33,31"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
        />
        <line
          x1="18"
          y1="26"
          x2="30"
          y2="26"
          stroke="currentColor"
          strokeWidth="2"
        />
      </svg>
    );
  }
  return (
    <svg
      className={`block ${className}`}
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <polygon
        points="24,4 41,13 41,35 24,44 7,35 7,13"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <polygon
        points="16,17 32,17 29,31 19,31"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <line
        x1="16"
        y1="22"
        x2="32"
        y2="22"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}

export function LandingClient({
  pollOverride,
  nowOverride,
  artMap = {},
}: LandingClientProps) {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );

  const [votedSideOverride, setVotedSideOverride] = useState<Side | null>(null);
  const [selectedSideOverride, setSelectedSideOverride] = useState<Side | null>(
    null
  );
  const [pollStatus, setPollStatus] = useState<PollStatus>('loading');
  const [pollData, setPollData] = useState<PollData | null>(null);

  const votedSide = mounted ? (votedSideOverride ?? getVotedSide()) : null;
  const activeSide = mounted
    ? (selectedSideOverride ?? getStoredSide() ?? votedSide)
    : null;

  const effectivePollStatus = pollOverride ? pollOverride.status : pollStatus;
  const effectivePollData = pollOverride ? pollOverride.data : pollData;

  useEffect(() => {
    trackEvent({ name: 'landing_view' });
  }, []);

  // Poll fetch on load (wakes sleeping backend) + fast cold-start retries + 15s refresh while visible
  useEffect(() => {
    if (pollOverride) {
      return;
    }

    let cancelled = false;
    let wakeRetryId: number | undefined;
    let wakeAttempts = 0;
    const maxWakeRetries = 18; // ~45s total wake-up window for sleeping free-tier instances

    const loadPoll = async () => {
      try {
        const data = await fetchPoll();
        if (!cancelled) {
          wakeAttempts = 0;
          setPollData(data);
          setPollStatus('ready');
        }
      } catch {
        if (!cancelled) {
          setPollStatus('offline');
          setPollData((prev) => prev ?? null);
          if (wakeAttempts < maxWakeRetries) {
            wakeAttempts += 1;
            wakeRetryId = window.setTimeout(() => {
              if (!cancelled && document.visibilityState === 'visible') {
                void loadPoll();
              }
            }, 2_500);
          }
        }
      }
    };

    void loadPoll();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadPoll();
      }
    }, APP_CONFIG.poll.refreshIntervalMs);

    return () => {
      cancelled = true;
      if (wakeRetryId !== undefined) window.clearTimeout(wakeRetryId);
      window.clearInterval(intervalId);
    };
  }, [pollOverride]);

  const handleSelectSide = (side: Side) => {
    setSelectedSideOverride(side);
    setStoredSide(side);
    trackEvent({ name: 'side_selected', props: { side } });
  };

  const handlePlay = () => {
    const playSide = activeSide ?? votedSide;
    if (!playSide) return;
    setStoredSide(playSide);
    trackEvent({ name: 'play_clicked', props: { side: playSide } });

    if (!votedSide) {
      setVotedSide(playSide);
      setVotedSideOverride(playSide);
      setPollData((prev) =>
        prev
          ? {
              ...prev,
              [playSide]: prev[playSide] + 1,
            }
          : prev
      );
      trackEvent({ name: 'vote_committed', props: { side: playSide } });
      if (!pollOverride) {
        void submitVote(playSide)
          .then((data) => {
            console.info('[warvel:poll] Vote stored successfully', {
              side: playSide,
              avengers: data.avengers,
              doom: data.doom,
            });
          })
          .catch((error: unknown) => {
            // Non-blocking: a poll failure must not block gameplay, but it must
            // be visible in DevTools while diagnosing production failures.
            console.error('[warvel:poll] Vote was not stored', {
              side: playSide,
              error,
            });
          });
      }
    }

    router.push('/play');
  };

  const playLabel =
    activeSide === 'avengers'
      ? 'Play as Avengers'
      : activeSide === 'doom'
        ? 'Play as Doom'
        : 'Pick a side first';

  const playButtonBg =
    activeSide === 'avengers'
      ? 'bg-avengers text-ink-dark border-avengers hover:brightness-105'
      : activeSide === 'doom'
        ? 'bg-doom text-ink-dark border-doom hover:brightness-105'
        : 'bg-surface-elevated/90 text-ink-muted border-line cursor-not-allowed';

  // Compute live background territory split (clamped 18%..82% so both factions stay visible)
  const pollTotal = effectivePollData
    ? effectivePollData.avengers + effectivePollData.doom
    : 0;
  const rawAvengersPct =
    effectivePollStatus === 'ready' && effectivePollData && pollTotal > 0
      ? (effectivePollData.avengers / pollTotal) * 100
      : activeSide === 'avengers'
        ? 60
        : activeSide === 'doom'
          ? 40
          : 50;
  const visualSplitPct = Math.max(18, Math.min(82, rawAvengersPct));

  const clashBannerSrc =
    artMap['landing-clash'] ?? artMap['Banner'] ?? artMap['banner'];
  const doomCardArt = artMap['doom'];

  return (
    <div className="relative min-h-dvh w-full overflow-x-hidden bg-surface">
      {/* Interactive Full-Viewport Territory Background (Amber-Orange vs Doom Green) */}
      <div
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        aria-hidden="true"
      >
        {clashBannerSrc && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={clashBannerSrc}
              alt=""
              className="h-full w-full object-cover object-top opacity-25 grayscale-[35%]"
            />
          </>
        )}

        {/* Left Territory: Avengers Amber-Orange */}
        <div
          className="territory-split absolute inset-y-0 left-0 bg-[radial-gradient(circle_at_25%_35%,rgba(245,130,32,0.44),rgba(36,20,9,0.80)_58%,rgba(11,13,16,0.92)_100%)]"
          style={{ width: `${visualSplitPct}%` }}
        />

        {/* Right Territory: Doom Latverian Green */}
        <div
          className="territory-split absolute inset-y-0 right-0 bg-[radial-gradient(circle_at_75%_35%,rgba(54,201,104,0.42),rgba(14,27,19,0.80)_58%,rgba(11,13,16,0.92)_100%)]"
          style={{ width: `${100 - visualSplitPct}%` }}
        />

        {/* Moving Battlefront Seam */}
        <div
          className="territory-split absolute inset-y-0 w-[2px] -translate-x-1/2 bg-gradient-to-b from-transparent via-ink-light/70 to-transparent"
          style={{ left: `${visualSplitPct}%` }}
        />

        {/* Top & Bottom Readability Scrim */}
        <div className="absolute inset-0 bg-gradient-to-b from-surface/55 via-transparent to-surface/90" />
      </div>

      {/* Foreground Content */}
      <div className="relative z-10 mx-auto flex min-h-dvh w-full max-w-[960px] flex-col justify-between px-4 pb-6 pt-4">
        <header className="flex items-baseline justify-between gap-3 border-b border-line/80 pb-3">
          <span className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/warvel-logo.svg"
              alt=""
              className="h-9 w-9 md:h-10 md:w-10"
            />
            <span className="display-text text-2xl leading-none text-ink-light md:text-[28px]">
              {APP_CONFIG.productName}
            </span>
          </span>
          <Countdown now={nowOverride} />
        </header>

        <main className="flex flex-1 flex-col justify-between gap-6 py-6 md:py-10">
          {/* Center-Top Hero + Live Territory Poll */}
          <section className="my-auto text-left">
            <h1 className="display-text text-[48px] text-ink-light drop-shadow-[0_4px_20px_rgba(0,0,0,0.75)] sm:text-[60px] md:text-[72px]">
              {votedSide ? 'Ready to play.' : 'Pick a side.'}
            </h1>
            <PollBar
              status={effectivePollStatus}
              data={effectivePollData}
              votedSide={votedSide}
            />
          </section>

          {/* Bottom Faction Cards + Play Action (Right Above Footer) */}
          <div className="flex flex-col gap-3.5">
            <section
              className="grid max-w-[856px] grid-cols-2 items-stretch gap-2.5 md:gap-4"
              aria-label="Choose your side"
            >
              <button
                type="button"
                className={`theater-btn relative flex min-h-[148px] w-full min-w-0 flex-col overflow-hidden text-left backdrop-blur-sm md:min-h-[172px] ${
                  activeSide === 'avengers'
                    ? 'border-avengers bg-avengers-deep/90 text-ink-light ring-1 ring-avengers/60'
                    : activeSide === 'doom'
                      ? 'border-line bg-surface-elevated/80 text-ink-light opacity-60'
                      : 'border-line bg-surface-elevated/85 text-ink-light hover:border-avengers'
                }`}
                aria-pressed={activeSide === 'avengers'}
                onClick={() => handleSelectSide('avengers')}
              >
                <SideBand
                  side="avengers"
                  meta={
                    votedSide === 'avengers'
                      ? 'VOTED'
                      : activeSide === 'avengers'
                        ? 'ACTIVE'
                        : 'SIDE'
                  }
                />
                <div className="relative flex flex-1 flex-col justify-between gap-2 p-3 md:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="display-text text-[26px] text-ink-light sm:text-[32px] md:text-[40px]">
                      Avengers
                    </span>
                    <SideEmblem
                      side="avengers"
                      size={28}
                      className={
                        activeSide === 'avengers'
                          ? 'text-avengers'
                          : 'text-ink-muted'
                      }
                    />
                  </div>
                  <span className="text-xs leading-snug text-ink-muted md:text-sm">
                    Plenty of heroes. Zero agreement.
                  </span>
                </div>
              </button>

              <button
                type="button"
                className={`theater-btn relative flex min-h-[148px] w-full min-w-0 flex-col overflow-hidden text-left backdrop-blur-sm md:min-h-[172px] ${
                  activeSide === 'doom'
                    ? 'border-doom bg-doom-deep/90 text-ink-light ring-1 ring-doom/60'
                    : activeSide === 'avengers'
                      ? 'border-line bg-surface-elevated/80 text-ink-light opacity-60'
                      : 'border-line bg-surface-elevated/85 text-ink-light hover:border-doom'
                }`}
                aria-pressed={activeSide === 'doom'}
                onClick={() => handleSelectSide('doom')}
              >
                {doomCardArt && (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={doomCardArt}
                      alt=""
                      className="pointer-events-none absolute right-0 top-6 h-full w-1/2 object-cover object-top opacity-20"
                    />
                    <div
                      className="pointer-events-none absolute inset-0 bg-gradient-to-r from-doom-deep via-doom-deep/75 to-transparent"
                      aria-hidden="true"
                    />
                  </>
                )}
                <SideBand
                  side="doom"
                  meta={
                    votedSide === 'doom'
                      ? 'VOTED'
                      : activeSide === 'doom'
                        ? 'ACTIVE'
                        : 'SIDE'
                  }
                />
                <div className="relative z-10 flex flex-1 flex-col justify-between gap-2 p-3 md:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="display-text text-[26px] text-ink-light sm:text-[32px] md:text-[40px]">
                      Doom
                    </span>
                    <SideEmblem
                      side="doom"
                      size={28}
                      className={
                        activeSide === 'doom' ? 'text-doom' : 'text-ink-muted'
                      }
                    />
                  </div>
                  <span className="text-xs leading-snug text-ink-muted md:text-sm">
                    One ruler. No committee.
                  </span>
                </div>
              </button>
            </section>

            <div className="mt-1 md:max-w-[420px]">
              <button
                type="button"
                disabled={!activeSide}
                className={`theater-btn w-full px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${playButtonBg}`}
                onClick={handlePlay}
              >
                {playLabel}
              </button>
            </div>
          </div>
        </main>

        <Footer />
      </div>
    </div>
  );
}
