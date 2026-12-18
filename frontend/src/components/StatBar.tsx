'use client';

import type { Side, StatKey } from '@/config';
import { STAT_META, StatIcon } from './StatMeta';

interface StatBarProps {
  stat: StatKey;
  value: number;
  highlighted?: boolean;
  dimmed?: boolean;
  accentSide?: Side;
}

export function StatBar({
  stat,
  value,
  highlighted = false,
  dimmed = false,
  accentSide = 'avengers',
}: StatBarProps) {
  const clamped = Math.max(0, Math.min(10, value));
  const widthPct = `${clamped * 10}%`;
  const meta = STAT_META[stat];

  const highlightContainer =
    accentSide === 'avengers'
      ? `border ${meta.borderClass} bg-avengers/12 text-ink-light`
      : `border ${meta.borderClass} bg-doom/12 text-ink-light`;

  const fillClass = highlighted ? meta.bgClass : 'bg-[#6F7D8E]';

  return (
    <div
      title={meta.full}
      className={`flex items-center gap-1.5 rounded-xs px-1.5 py-0.5 transition-opacity duration-150 ${
        highlighted
          ? highlightContainer
          : 'border border-transparent text-ink-muted'
      } ${dimmed ? 'opacity-45' : ''}`}
      data-highlighted={highlighted ? 'true' : 'false'}
    >
      <span
        className={`inline-flex w-[52px] shrink-0 items-center gap-1 font-mono text-[11px] font-bold tracking-wider ${
          highlighted ? 'text-ink-light' : 'text-ink-muted'
        }`}
      >
        <StatIcon
          stat={stat}
          size={12}
          className={highlighted ? meta.textClass : `${meta.textClass} opacity-80`}
        />
        <span>{meta.short}</span>
      </span>
      <div
        className={`h-2 flex-1 overflow-hidden rounded-xs border ${
          highlighted ? `${meta.borderClass} bg-surface` : 'border-line bg-surface'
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
