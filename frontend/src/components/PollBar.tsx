'use client';

import { APP_CONFIG, type Side } from '@/config';

export type PollStatus = 'loading' | 'ready' | 'offline';

export interface PollData {
  avengers: number;
  doom: number;
  updatedAt?: number;
}

interface PollBarProps {
  status: PollStatus;
  data: PollData | null;
  votedSide: Side | null;
}

export function PollBar({ status, data, votedSide }: PollBarProps) {
  // Always keep the territory bar visible, even offline or before vote #1
  const isOffline = status === 'offline';
  const isLoading = status === 'loading' || (!data && !isOffline);

  const avengersCount = data
    ? data.avengers
    : votedSide === 'avengers'
      ? 1
      : 0;
  const doomCount = data ? data.doom : votedSide === 'doom' ? 1 : 0;
  const total = avengersCount + doomCount;

  const hasVotes = total >= APP_CONFIG.poll.minVotesForPercentages && total > 0;
  const avengersPct = hasVotes ? Math.round((avengersCount / total) * 100) : 50;
  const doomPct = 100 - avengersPct;

  return (
    <section
      className="theater-panel mt-4 max-w-[856px] bg-surface/85 p-3.5 backdrop-blur-sm"
      aria-label="Side poll"
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[11px] font-bold tracking-wider text-avengers">
            AVENGERS
          </span>
          {!isLoading && (
            <span className="mono-num text-sm font-bold text-ink-light">
              {avengersPct}%
            </span>
          )}
          {votedSide === 'avengers' && (
            <span className="rounded-xs border border-avengers/45 bg-avengers/15 px-1.5 py-px font-mono text-[10px] font-bold tracking-wide text-avengers">
              YOUR VOTE
            </span>
          )}
        </span>

        <span className="font-mono text-[9px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[10px] sm:tracking-widest">
          {isLoading
            ? 'SYNCING'
            : isOffline
              ? 'LOCAL SPLIT'
              : hasVotes
                ? 'LIVE SPLIT'
                : 'FIRST VOTE OPEN'}
        </span>

        <span className="inline-flex flex-wrap items-center justify-end gap-1.5 text-right">
          {votedSide === 'doom' && (
            <span className="rounded-xs border border-doom/45 bg-doom/15 px-1.5 py-px font-mono text-[10px] font-bold tracking-wide text-doom">
              YOUR VOTE
            </span>
          )}
          {!isLoading && (
            <span className="mono-num text-sm font-bold text-ink-light">
              {doomPct}%
            </span>
          )}
          <span className="font-mono text-[11px] font-bold tracking-wider text-doom">
            DOOM
          </span>
        </span>
      </div>

      <div
        className="relative flex h-3 w-full overflow-hidden rounded-xs border border-line bg-surface"
        role="img"
        aria-label={`Avengers ${avengersPct} percent, Doom ${doomPct} percent`}
      >
        <div
          className="poll-fill h-full bg-avengers"
          style={{ width: `${avengersPct}%` }}
        />
        <div
          className="poll-fill h-full border-l-2 border-ink-light/85 bg-doom"
          style={{ width: `${doomPct}%` }}
        />
      </div>

      {!isLoading && !hasVotes && (
        <p className="mt-2 font-mono text-[11px] text-ink-muted">
          Be one of the first to pick a side.
        </p>
      )}
    </section>
  );
}
