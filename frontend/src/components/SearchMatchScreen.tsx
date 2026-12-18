'use client';

import { useEffect, useState } from 'react';
import { SideEmblem } from '@/components/LandingClient';
import { SideBand } from '@/components/SideBand';
import type { Side } from '@/config';

export type SearchStatus = 'connecting' | 'searching' | 'found' | 'fallback_bot';

interface SearchMatchScreenProps {
  playerSide: Side;
  rivalSide: Side | null;
  status: SearchStatus;
  wsConnected?: boolean;
  searchTimeoutMs: number;
  queueDepth?: number | null;
  workerPid?: number | null;
  fallbackReason?: string | null;
  onPlayBotNow?: () => void;
  onCancel: () => void;
}

export function SearchMatchScreen({
  playerSide,
  rivalSide,
  status,
  wsConnected = false,
  searchTimeoutMs,
  queueDepth = null,
  workerPid = null,
  fallbackReason = null,
  onPlayBotNow,
  onCancel,
}: SearchMatchScreenProps) {
  const [secondsLeft, setSecondsLeft] = useState(
    Math.max(1, Math.ceil(searchTimeoutMs / 1000))
  );
  const [connectElapsedSec, setConnectElapsedSec] = useState(0);
  const [scanSide, setScanSide] = useState<Side>(
    playerSide === 'avengers' ? 'doom' : 'avengers'
  );

  useEffect(() => {
    if (status !== 'connecting') return;

    const startedAt = Date.now();
    const syncId = window.setTimeout(() => {
      setConnectElapsedSec(0);
    }, 0);
    const tickId = window.setInterval(() => {
      setConnectElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 400);
    const scanId = window.setInterval(() => {
      setScanSide((prev) => (prev === 'avengers' ? 'doom' : 'avengers'));
    }, 450);

    return () => {
      window.clearTimeout(syncId);
      window.clearInterval(tickId);
      window.clearInterval(scanId);
    };
  }, [status]);

  useEffect(() => {
    if (status !== 'searching') return;

    const deadline = Date.now() + searchTimeoutMs;
    const syncId = window.setTimeout(() => {
      setSecondsLeft(Math.max(1, Math.ceil(searchTimeoutMs / 1000)));
    }, 0);
    const tickId = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(rem);
    }, 200);

    const scanId = window.setInterval(() => {
      setScanSide((prev) => (prev === 'avengers' ? 'doom' : 'avengers'));
    }, 450);

    return () => {
      window.clearTimeout(syncId);
      window.clearInterval(tickId);
      window.clearInterval(scanId);
    };
  }, [status, searchTimeoutMs]);

  const effectiveRivalSide: Side =
    rivalSide ?? (playerSide === 'avengers' ? 'doom' : 'avengers');
  const displayRivalSide =
    status === 'connecting' || status === 'searching'
      ? scanSide
      : effectiveRivalSide;

  const isWakingSlow = status === 'connecting' && connectElapsedSec >= 3;

  const statusHeadline =
    status === 'found'
      ? 'Rival found'
      : status === 'fallback_bot'
        ? 'No rival online — deploying bot'
        : status === 'connecting'
          ? isWakingSlow
            ? 'Waking server'
            : 'Connecting to arena'
          : 'Searching for rival';

  const statusTag =
    status === 'found'
      ? 'LIVE PVP'
      : status === 'fallback_bot'
        ? 'BOT FALLBACK'
        : status === 'connecting'
          ? isWakingSlow
            ? `WAKE ${connectElapsedSec}s`
            : 'CONNECTING'
          : `${secondsLeft}s`;

  const rivalSubLabel =
    status === 'found'
      ? 'Matched'
      : status === 'fallback_bot'
        ? fallbackReason ?? 'Taking over'
        : status === 'connecting'
          ? isWakingSlow
            ? 'Cold start (~30s max)'
            : 'Opening socket...'
          : wsConnected
            ? workerPid !== null
              ? `Queue active · #${workerPid}`
              : 'Queue active'
            : 'Connecting...';

  return (
    <div className="flex flex-col gap-5 py-2">
      {/* Status Banner + Two-Phase Connection / Search Timer */}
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
                    : status === 'connecting'
                      ? 'animate-pulse bg-ink-muted'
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

        {status === 'connecting' && (
          <div className="space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-xs border border-line-strong bg-surface">
              <div
                className={`h-full w-1/3 animate-pulse ${
                  playerSide === 'avengers' ? 'bg-avengers/70' : 'bg-doom/70'
                }`}
              />
            </div>
            <p className="font-mono text-[11px] text-ink-muted">
              {isWakingSlow
                ? 'Waiting for server wake-up before the 15s player search starts.'
                : 'Linking to matchmaking queue...'}
            </p>
          </div>
        )}

        {status === 'searching' && (
          <div className="space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-xs border border-line-strong bg-surface">
              <div
                key={`search-bar-${searchTimeoutMs}`}
                className={`timer-line h-full w-full ${
                  playerSide === 'avengers' ? 'bg-avengers' : 'bg-doom'
                }`}
                style={{ animationDuration: `${searchTimeoutMs}ms` }}
              />
            </div>
            {queueDepth !== null && (
              <p className="font-mono text-[11px] text-ink-muted">
                In live queue ({queueDepth} waiting) · Bot fallback if no rival joins
              </p>
            )}
          </div>
        )}

        {status === 'fallback_bot' && fallbackReason && (
          <p className="font-mono text-[11px] text-ink-muted">
            Reason: {fallbackReason}
          </p>
        )}
      </section>

      {(status === 'connecting' || status === 'searching') && (
        <section
          className="rounded border border-line bg-surface-card p-3"
          aria-label="Match briefing"
        >
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">
            While we find a rival
          </p>
          <ol className="mt-2 grid grid-cols-3 gap-2 text-[11px] leading-snug text-ink-light">
            <li><span className="text-avengers">01</span> Draft blind</li>
            <li><span className="text-avengers">02</span> Save your cards</li>
            <li><span className="text-avengers">03</span> Win each stat</li>
          </ol>
        </section>
      )}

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
                status === 'connecting' || status === 'searching'
                  ? 'opacity-50 text-ink-muted'
                  : displayRivalSide === 'avengers'
                    ? 'text-avengers'
                    : 'text-doom'
              }
            />
            <span className="display-text text-2xl text-ink-light">
              {status === 'connecting' || status === 'searching'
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
              {rivalSubLabel}
            </span>
          </div>
        </div>
      </section>

      {(status === 'connecting' || status === 'searching') && (
        <div className="flex max-w-[420px] flex-col gap-2 sm:flex-row">
          {onPlayBotNow && (
            <button
              type="button"
              onClick={onPlayBotNow}
              className="theater-btn flex-1 border-line-strong bg-surface px-4 py-3 font-display text-[18px] font-extrabold uppercase tracking-wide text-ink-light hover:brightness-110"
            >
              Play bot now
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="theater-btn flex-1 border-line bg-surface-elevated px-4 py-3 font-display text-[18px] font-extrabold uppercase tracking-wide text-ink-muted hover:text-ink-light"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
