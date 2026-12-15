'use client';

import type { Side } from '@/config';

interface SideBandProps {
  side: Side;
  compact?: boolean;
  meta?: string;
}

/**
 * Sleek theatrical faction header strip with distinct geometry per side:
 * - Avengers: tactical left accent bar + angled grid hairlines
 * - Doom: symmetrical Latverian double-rule + centered crest ticks
 */
export function SideBand({ side, compact = false, meta }: SideBandProps) {
  const isAvengers = side === 'avengers';
  const label = isAvengers ? 'AVENGERS' : 'DOOM';

  return (
    <div
      className={`relative flex w-full items-center justify-between overflow-hidden border-b px-2.5 ${
        compact ? 'h-[26px]' : 'h-[32px]'
      } ${
        isAvengers
          ? 'border-avengers-line bg-avengers-deep/90'
          : 'border-doom-line bg-doom-deep/95'
      }`}
      data-side={side}
    >
      {/* Top hairline accent bar */}
      <span
        className={`absolute inset-x-0 top-0 h-[2px] ${
          isAvengers ? 'bg-avengers' : 'bg-doom'
        }`}
        aria-hidden="true"
      />

      {/* Subtle architectural accent geometry */}
      <svg
        className={`pointer-events-none absolute inset-0 h-full w-full ${
          isAvengers ? 'text-avengers/12' : 'text-doom/12'
        }`}
        aria-hidden="true"
        preserveAspectRatio="none"
      >
        {isAvengers ? (
          <line
            x1="72%"
            y1="0"
            x2="86%"
            y2="100%"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        ) : (
          <>
            <line
              x1="50%"
              y1="2"
              x2="50%"
              y2="100%"
              stroke="currentColor"
              strokeWidth="1"
            />
            <line
              x1="0"
              y1="50%"
              x2="100%"
              y2="50%"
              stroke="currentColor"
              strokeWidth="1"
            />
          </>
        )}
      </svg>

      <span className="relative z-10 inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em]">
        <span
          className={`inline-block h-1.5 w-1.5 ${
            isAvengers ? 'rotate-45 bg-avengers' : 'bg-doom'
          }`}
          aria-hidden="true"
        />
        <span className={isAvengers ? 'text-avengers' : 'text-doom'}>
          {label}
        </span>
      </span>

      {meta && (
        <span className="relative z-10 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          {meta}
        </span>
      )}
    </div>
  );
}
