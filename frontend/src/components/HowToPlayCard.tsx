'use client';

import { STAT_KEYS, type Side } from '@/config';
import { STAT_META, StatIcon } from './StatMeta';

interface HowToPlayCardProps {
  playerSide: Side;
  mode: 'briefing' | 'modal';
  ctaLabel?: string;
  onContinue: () => void;
}

const STEPS = [
  {
    num: '01',
    title: 'Blind Draft (4 Rounds)',
    body: 'Read the clue on two hidden operatives and lock in your pick. You take turns picking first — the card you leave goes to your rival.',
  },
  {
    num: '02',
    title: 'Inspect Your Hand & Order',
    body: 'Once all 4 cards are drafted, stats unlock and you see the exact 4-round stat sequence (Strength, Intellect, Speed, Magic).',
  },
  {
    num: '03',
    title: 'Play 1 Card Per Round',
    body: 'Highest value in that round’s stat wins the round. Ties break by total stats across all four bars. Each card plays once.',
  },
] as const;

export function HowToPlayCard({
  playerSide,
  mode,
  ctaLabel,
  onContinue,
}: HowToPlayCardProps) {
  const isAvengers = playerSide === 'avengers';
  const btnClass = isAvengers
    ? 'bg-avengers text-ink-dark border-avengers hover:brightness-105'
    : 'bg-doom text-ink-dark border-doom hover:brightness-105';

  const resolvedCta =
    ctaLabel ??
    (mode === 'briefing' ? 'Understood — Find Match' : 'Back to Match');

  return (
    <section
      className="theater-panel bg-surface-elevated p-4 sm:p-5 space-y-4"
      aria-label="How to play"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <span
            className={`font-mono text-[10px] font-bold uppercase tracking-[0.16em] ${
              isAvengers ? 'text-avengers' : 'text-doom'
            }`}
          >
            {mode === 'briefing' ? 'Mission Briefing' : 'Field Guide'}
          </span>
          <h1 className="display-text mt-0.5 text-[28px] text-ink-light sm:text-[34px]">
            How to Play Warvel
          </h1>
        </div>
        <span className="rounded-xs border border-line-strong bg-surface px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
          4 Cards · 4 Rounds
        </span>
      </div>

      {/* 3-Step Core Loop */}
      <ol className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {STEPS.map((step) => (
          <li
            key={step.num}
            className="flex flex-col gap-1.5 rounded border border-line bg-surface-card p-3"
          >
            <div className="flex items-center gap-2">
              <span
                className={`mono-num rounded-xs border px-1.5 py-0.5 text-[10px] font-bold ${
                  isAvengers
                    ? 'border-avengers/45 bg-avengers/15 text-avengers'
                    : 'border-doom/45 bg-doom/15 text-doom'
                }`}
              >
                {step.num}
              </span>
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-ink-light">
                {step.title}
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-ink-muted">
              {step.body}
            </p>
          </li>
        ))}
      </ol>

      {/* Stat Icon & Abbreviation Key */}
      <div className="rounded border border-line bg-surface p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-ink-muted">
            Stat Icons on Every Card
          </span>
          <span className="font-mono text-[10px] text-ink-muted">
            Scale 1–10
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STAT_KEYS.map((stat) => {
            const meta = STAT_META[stat];
            return (
              <div
                key={stat}
                className={`flex items-center gap-2 rounded-xs border px-2.5 py-1.5 ${meta.pillClass}`}
              >
                <StatIcon stat={stat} size={15} className={meta.textClass} />
                <div className="min-w-0 leading-tight">
                  <div className="font-mono text-[11px] font-bold uppercase tracking-wider">
                    {meta.short}
                  </div>
                  <div className="truncate text-[11px] text-ink-light/85">
                    {meta.full}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="pt-1">
        <button
          type="button"
          onClick={onContinue}
          className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${btnClass}`}
        >
          {resolvedCta}
        </button>
      </div>
    </section>
  );
}
