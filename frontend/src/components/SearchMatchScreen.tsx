'use client';

import { useEffect, useState } from 'react';
import { SideEmblem } from '@/components/LandingClient';
import { SideBand } from '@/components/SideBand';
import type { Side } from '@/config';

export type SearchStatus = 'searching' | 'found' | 'fallback_bot';

interface SearchMatchScreenProps {
  playerSide: Side;
  rivalSide: Side | null;
  status: SearchStatus;
  wsConnected?: boolean;
  searchTimeoutMs: number;
  onCancel: () => void;
}

export function SearchMatchScreen({
  playerSide,
  rivalSide,
  status,
  wsConnected = false,
  searchTimeoutMs,
  onCancel,
}: SearchMatchScreenProps) {
  const [secondsLeft, setSecondsLeft] = useState(
    Math.max(1, Math.ceil(searchTimeoutMs / 1000))
  );
  const [scanSide, setScanSide] = useState<Side>(
    playerSide === 'avengers' ? 'doom' : 'avengers'
  );

  useEffect(() => {
    if (status !== 'searching') return;

    const deadline = Date.now() + searchTimeoutMs;
    const tickId = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(rem);
    }, 200);

    const scanId = window.setInterval(() => {
      setScanSide((prev) => (prev === 'avengers' ? 'doom' : 'avengers'));
    }, 450);

    return () => {
      window.clearInterval(tickId);
      window.clearInterval(scanId);
    };
  }, [status, searchTimeoutMs]);

  const effectiveRivalSide: Side =
    rivalSide ?? (playerSide === 'avengers' ? 'doom' : 'avengers');
  const displayRivalSide = status === 'searching' ? scanSide : effectiveRivalSide;

  const statusHeadline =
    status === 'found'
      ? 'Rival found'
      : status === 'fallback_bot'
        ? 'No rival online — deploying bot'
        : 'Searching for rival';

  const statusTag =
    status === 'found'
      ? 'LIVE PVP'
      : status === 'fallback_bot'
        ? 'BOT FALLBACK'
        : `${secondsLeft}s`;

  return (
    <div className="flex flex-col gap-5 py-2">
      {/* Status Banner + 8-Ball-Pool-style Search Countdown Line */}
      <section
        className="theater-panel bg-surface-elevated p-4 space-y-3"
        aria-label="Matchmaking search"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                status === 'found'
                  ? 'bg-win-green'
                  : status === 'fallback_bot'
                    ? 'bg-avengers'
                    : 'animate-pulse bg-doom'
              }`}
              aria-hidden="true"
            />
            <h1 className="display-text text-[26px] text-ink-light md:text-[32px]">
              {statusHeadline}
            </h1>
          </div>
          <span className="mono-num rounded-xs border border-line-strong bg-surface px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-ink-light">
            {statusTag}
          </span>
        </div>

        {status === 'searching' && (
          <div className="h-2.5 w-full overflow-hidden rounded-xs border border-line-strong bg-surface">
            <div
              className={`timer-line h-full w-full ${
                playerSide === 'avengers' ? 'bg-avengers' : 'bg-doom'
              }`}
              style={{ animationDuration: `${searchTimeoutMs}ms` }}
            />
          </div>
        )}
      </section>

      {/* Dual Player vs Rival Matchup Cards */}
      <section className="relative grid grid-cols-2 items-stretch gap-3 md:gap-4">
        {/* Player Slot */}
        <div
          className={`theater-panel flex min-h-[172px] flex-col overflow-hidden ${
            playerSide === 'avengers'
              ? 'border-avengers bg-avengers-deep/85'
              : 'border-doom bg-doom-deep/85'
          }`}
        >
          <SideBand side={playerSide} compact meta="YOU" />
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
            <SideEmblem
              side={playerSide}
              size={44}
              className={
                playerSide === 'avengers' ? 'text-avengers' : 'text-doom'
              }
            />
            <span className="display-text text-2xl text-ink-light">
              {playerSide === 'avengers' ? 'Avengers' : 'Doom'}
            </span>
            <span className="rounded-xs border border-win-green/50 bg-win-green/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-win-green">
              Ready
            </span>
          </div>
        </div>

        {/* Center VS Badge */}
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 border border-line-strong bg-surface px-2.5 py-1 font-display text-base tracking-widest text-ink-light"
          aria-hidden="true"
        >
          VS
        </div>

        {/* Rival Slot */}
        <div
          className={`theater-panel flex min-h-[172px] flex-col overflow-hidden transition-colors duration-150 ${
            status === 'found'
              ? effectiveRivalSide === 'avengers'
                ? 'border-avengers bg-avengers-deep/85'
                : 'border-doom bg-doom-deep/85'
              : 'border-line bg-surface-card'
          }`}
        >
          <SideBand
            side={displayRivalSide}
            compact
            meta={
              status === 'found'
                ? 'PLAYER'
                : status === 'fallback_bot'
                  ? 'BOT'
                  : 'SCAN'
            }
          />
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
            <SideEmblem
              side={displayRivalSide}
              size={44}
              className={
                status === 'searching'
                  ? 'opacity-50 text-ink-muted'
                  : displayRivalSide === 'avengers'
                    ? 'text-avengers'
                    : 'text-doom'
              }
            />
            <span className="display-text text-2xl text-ink-light">
              {status === 'searching'
                ? 'Scanning...'
                : status === 'found'
                  ? effectiveRivalSide === 'avengers'
                    ? 'Avengers'
                    : 'Doom'
                  : effectiveRivalSide === 'avengers'
                    ? 'Avengers Bot'
                    : 'Doom Bot'}
            </span>
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              {status === 'searching'
                ? wsConnected
                  ? 'Queue active'
                  : 'Connecting...'
                : status === 'found'
                  ? 'Matched'
                  : 'Taking over'}
            </span>
          </div>
        </div>
      </section>

      {status === 'searching' && (
        <div className="max-w-[420px]">
          <button
            type="button"
            onClick={onCancel}
            className="theater-btn w-full border-line bg-surface-elevated px-4 py-3 font-display text-[20px] font-extrabold uppercase tracking-wide text-ink-muted hover:text-ink-light"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
