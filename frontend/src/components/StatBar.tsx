'use client';

import type { Side, StatKey } from '@/config';

const STAT_LABELS: Record<StatKey, string> = {
  strength: 'STR',
  intellect: 'INT',
  speed: 'SPD',
  magic: 'MAG',
};

interface StatBarProps {
  stat: StatKey;
  value: number;
  highlighted?: boolean;
  accentSide?: Side;
}

export function StatBar({
  stat,
  value,
  highlighted = false,
  accentSide = 'avengers',
}: StatBarProps) {
  const clamped = Math.max(0, Math.min(10, value));
  const widthPct = `${clamped * 10}%`;

  const highlightContainer =
    accentSide === 'avengers'
      ? 'border border-avengers/50 bg-avengers/12 text-ink-light'
      : 'border border-doom/50 bg-doom/12 text-ink-light';

  const fillClass = highlighted
    ? accentSide === 'avengers'
      ? 'bg-avengers'
      : 'bg-doom'
    : 'bg-[#6F7D8E]';

  return (
    <div
      className={`flex items-center gap-2 rounded-xs px-1.5 py-0.5 ${
        highlighted ? highlightContainer : 'border border-transparent text-ink-muted'
      }`}
      data-highlighted={highlighted ? 'true' : 'false'}
    >
      <span
        className={`w-7 shrink-0 font-mono text-[11px] font-bold tracking-wider ${
          highlighted ? 'text-ink-light' : 'text-ink-muted'
        }`}
      >
        {STAT_LABELS[stat]}
      </span>
      <div
        className={`h-2 flex-1 overflow-hidden rounded-xs border ${
          highlighted
            ? accentSide === 'avengers'
              ? 'border-avengers/40 bg-surface'
              : 'border-doom/40 bg-surface'
            : 'border-line bg-surface'
        }`}
        aria-hidden="true"
      >
        <div className={`h-full ${fillClass}`} style={{ width: widthPct }} />
      </div>
      <span
        className={`mono-num w-5 text-right text-xs font-bold ${
          highlighted ? 'text-ink-light' : 'text-ink-light/90'
        }`}
      >
        {value}
      </span>
    </div>
  );
}
