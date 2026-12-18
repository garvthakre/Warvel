'use client';

import { STAT_KEYS, type Side, type StatKey } from '@/config';
import type { Character } from '@/game';
import { SideEmblem } from './LandingClient';
import { SideBand } from './SideBand';
import { StatBar } from './StatBar';

export type CardVariant = 'draft' | 'hand' | 'back' | 'revealed';

interface CardProps {
  variant: CardVariant;
  card?: Character;
  /** Resolved portrait path (e.g. from card.image or artMap[card.id]) */
  portraitSrc?: string;
  /** Hide identity (portrait, name, faction) before draft selection */
  concealed?: boolean;
  /** Optional status tag shown on revealed draft cards (e.g. "YOUR PICK" / "TO RIVAL") */
  draftBadge?: string;
  /** Used for the face-down "back" variant */
  backSide?: Side;
  highlightedStat?: StatKey;
  selected?: boolean;
  dimmed?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}

export function Card({
  variant,
  card,
  portraitSrc,
  concealed = false,
  draftBadge,
  backSide = 'doom',
  highlightedStat,
  selected = false,
  dimmed = false,
  disabled = false,
  onClick,
  className = '',
}: CardProps) {
  if (variant === 'back') {
    const isAvengers = backSide === 'avengers';

    return (
      <div
        className={`theater-panel relative flex min-h-[118px] min-w-0 items-center justify-center overflow-hidden ${
          isAvengers
            ? 'border-avengers-line bg-avengers-deep'
            : 'border-doom-line bg-doom-deep'
        } ${className}`}
        aria-label="Face-down card"
      >
        {/* Top metallic hairline */}
        <span
          className={`absolute inset-x-0 top-0 h-[2px] ${
            isAvengers ? 'bg-avengers/80' : 'bg-doom/80'
          }`}
          aria-hidden="true"
        />

        {/* Subtle inner architectural frame */}
        <div
          className={`pointer-events-none absolute inset-2 rounded-xs border ${
            isAvengers ? 'border-avengers/20' : 'border-doom/20'
          }`}
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-col items-center gap-1.5">
          <SideEmblem
            side={backSide}
            size={34}
            className={isAvengers ? 'text-avengers/70' : 'text-doom/70'}
          />
        </div>
      </div>
    );
  }

  if (!card) return null;

  const bandSide: Side = card.side === 'hero' ? 'avengers' : 'doom';
  const isAvengers = bandSide === 'avengers';
  const isInteractive = typeof onClick === 'function';
  const resolvedSrc = portraitSrc ?? card.image;

  // Concealed blind-draft card: hides character portrait, name, and faction;
  // centers the one-liner clue in the middle of the image stage.
  if (variant === 'draft' && concealed) {
    const concealedClasses = `theater-panel flex min-w-0 flex-col overflow-hidden text-left transition-all duration-150 ${
      selected
        ? 'border-ink-light bg-surface-card ring-1 ring-ink-light/40 -translate-y-0.5'
        : 'border-line bg-surface-card hover:border-line-strong'
    } ${dimmed ? 'opacity-50' : ''} ${
      isInteractive ? 'theater-btn w-full cursor-pointer' : ''
    } ${className}`;

    const concealedInner = (
      <>
        <div className="relative flex h-[26px] w-full items-center justify-between border-b border-line bg-surface-elevated px-2.5">
          <span
            className={`absolute inset-x-0 top-0 h-[2px] ${
              selected ? 'bg-ink-light' : 'bg-line-strong'
            }`}
            aria-hidden="true"
          />
          <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-ink-light">
            CLASSIFIED
          </span>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            CLUE
          </span>
        </div>

        {/* 4:3 Mystery Stage with One-Liner Centered Inside */}
        <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden border-b border-line bg-[radial-gradient(circle_at_50%_40%,rgba(148,163,184,0.14),#121720_65%,#0B0D10_100%)] p-3 text-center">
          {/* Subtle corner framing ticks */}
          <span
            className="pointer-events-none absolute left-2 top-2 h-2.5 w-2.5 border-l border-t border-line-strong"
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute right-2 top-2 h-2.5 w-2.5 border-r border-t border-line-strong"
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute bottom-2 left-2 h-2.5 w-2.5 border-b border-l border-line-strong"
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute bottom-2 right-2 h-2.5 w-2.5 border-b border-r border-line-strong"
            aria-hidden="true"
          />

          <p className="relative z-10 max-w-[22ch] text-xs font-semibold leading-snug text-ink-light md:text-sm">
            “{card.hint}”
          </p>
        </div>

        <div className="flex flex-1 items-center justify-between gap-2 p-2.5 md:p-3">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            {selected ? 'Selected' : 'Hidden operative'}
          </span>
          <span
            className={`h-2 w-2 rounded-full ${
              selected ? 'bg-ink-light' : 'bg-line-strong'
            }`}
            aria-hidden="true"
          />
        </div>
      </>
    );

    if (isInteractive) {
      return (
        <button
          type="button"
          className={concealedClasses}
          onClick={onClick}
          disabled={disabled}
          aria-pressed={selected}
        >
          {concealedInner}
        </button>
      );
    }

    return <div className={concealedClasses}>{concealedInner}</div>;
  }

  const selectedStyle = isAvengers
    ? 'border-avengers bg-avengers-deep/55 ring-1 ring-avengers/50 -translate-y-0.5'
    : 'border-doom bg-doom-deep/65 ring-1 ring-doom/50 -translate-y-0.5';

  const baseSurface = selected
    ? selectedStyle
    : 'border-line bg-surface-card hover:border-line-strong';

  const classes = `theater-panel flex min-w-0 flex-col overflow-hidden text-left transition-all duration-150 ${baseSurface} ${
    dimmed ? 'opacity-50' : ''
  } ${isInteractive ? 'theater-btn w-full cursor-pointer' : ''} ${className}`;

  const spotlightBg = isAvengers
    ? 'bg-[radial-gradient(circle_at_50%_30%,rgba(229,169,59,0.20),rgba(18,29,49,0.92)_65%,#0F141B_100%)]'
    : 'bg-[radial-gradient(circle_at_50%_30%,rgba(54,201,104,0.20),rgba(14,27,19,0.94)_65%,#0C120E_100%)]';

  const inner = (
    <>
      <SideBand side={bandSide} compact meta={card.team} />

      {/* 4:3 Studio Portrait Stage */}
      <div
        className={`relative aspect-[4/3] w-full overflow-hidden border-b border-line ${spotlightBg}`}
      >
        {resolvedSrc ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={resolvedSrc}
              alt={card.name}
              className="h-full w-full object-cover object-top"
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-surface-card/90 to-transparent"
              aria-hidden="true"
            />
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-2">
            <SideEmblem
              side={bandSide}
              size={38}
              className={isAvengers ? 'text-avengers/35' : 'text-doom/35'}
            />
            <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-muted/65">
              {card.team}
            </span>
          </div>
        )}

        {draftBadge && (
          <span
            className={`absolute left-2 top-2 z-10 rounded-xs border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
              draftBadge === 'YOUR PICK'
                ? 'border-win-green bg-surface/90 text-win-green'
                : 'border-line-strong bg-surface/90 text-ink-muted'
            }`}
          >
            {draftBadge}
          </span>
        )}
      </div>

      {/* Card Identity + Payload */}
      <div className="flex flex-1 flex-col gap-2 p-2.5 md:p-3">
        <h3 className="display-text line-clamp-2 text-[19px] leading-[1.02] text-ink-light md:text-[22px]">
          {card.name}
        </h3>

        {variant === 'draft' ? (
          <p className="mt-0.5 text-xs leading-snug text-ink-muted md:text-sm">
            {card.hint}
          </p>
        ) : (
          <div className="mt-0.5 flex flex-col gap-1">
            {STAT_KEYS.map((stat) => (
              <StatBar
                key={stat}
                stat={stat}
                value={card[stat]}
                accentSide={bandSide}
                highlighted={
                  (variant === 'revealed' || variant === 'hand') &&
                  highlightedStat === stat
                }
                dimmed={
                  (variant === 'revealed' || variant === 'hand') &&
                  highlightedStat !== undefined &&
                  highlightedStat !== stat
                }
              />
            ))}
          </div>
        )}
      </div>
    </>
  );

  if (isInteractive) {
    return (
      <button
        type="button"
        className={classes}
        onClick={onClick}
        disabled={disabled}
        aria-pressed={selected}
      >
        {inner}
      </button>
    );
  }

  return <div className={classes}>{inner}</div>;
}
