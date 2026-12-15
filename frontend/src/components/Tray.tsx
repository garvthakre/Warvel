'use client';

import type { Character } from '@/game';

interface TrayProps {
  title: string;
  cards: readonly Character[];
  totalSlots?: number;
}

/**
 * Hand tray shown during draft (4 slots).
 * Filled slots show the card name only; rival cards never show stats until battle reveal.
 */
export function Tray({ title, cards, totalSlots = 4 }: TrayProps) {
  const slots = Array.from({ length: totalSlots }, (_, idx) => cards[idx] ?? null);

  return (
    <section
      className="theater-panel bg-surface-elevated p-3"
      aria-label={title}
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-ink-light">
          {title}
        </h2>
        <span className="mono-num text-xs font-bold text-ink-muted">
          {cards.length}/{totalSlots}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {slots.map((card, index) => (
          <div
            key={card ? card.id : `empty-${index}`}
            className={`flex min-h-[36px] items-center rounded-xs border px-2 py-1 text-xs font-semibold ${
              card
                ? 'border-line-strong bg-surface-card text-ink-light'
                : 'border-dashed border-line bg-surface/50 text-ink-muted'
            }`}
          >
            {card ? (
              <span className="truncate leading-tight">{card.name}</span>
            ) : (
              <span className="font-mono text-[10px] uppercase tracking-wider">
                Slot {index + 1}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
