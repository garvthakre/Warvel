'use client';

import type { StatKey } from '@/config';

export interface StatMeta {
  key: StatKey;
  short: string;
  full: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
  pillClass: string;
}

export const STAT_META: Record<StatKey, StatMeta> = {
  strength: {
    key: 'strength',
    short: 'STR',
    full: 'Strength',
    textClass: 'text-orange-400',
    bgClass: 'bg-orange-400',
    borderClass: 'border-orange-400/50',
    pillClass: 'border-orange-400/45 bg-orange-400/12 text-orange-300',
  },
  intellect: {
    key: 'intellect',
    short: 'INT',
    full: 'Intellect',
    textClass: 'text-sky-400',
    bgClass: 'bg-sky-400',
    borderClass: 'border-sky-400/50',
    pillClass: 'border-sky-400/45 bg-sky-400/12 text-sky-300',
  },
  speed: {
    key: 'speed',
    short: 'SPD',
    full: 'Speed',
    textClass: 'text-yellow-400',
    bgClass: 'bg-yellow-400',
    borderClass: 'border-yellow-400/50',
    pillClass: 'border-yellow-400/45 bg-yellow-400/12 text-yellow-300',
  },
  magic: {
    key: 'magic',
    short: 'MAG',
    full: 'Magic',
    textClass: 'text-purple-400',
    bgClass: 'bg-purple-400',
    borderClass: 'border-purple-400/50',
    pillClass: 'border-purple-400/45 bg-purple-400/12 text-purple-300',
  },
};

export function StatIcon({
  stat,
  size = 14,
  className = '',
}: {
  stat: StatKey;
  size?: number;
  className?: string;
}) {
  if (stat === 'strength') {
    // Shield + power chevron
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-hidden="true"
      >
        <path
          d="M10 2L17 5V10.2C17 14.2 13.9 17.2 10 18.4C6.1 17.2 3 14.2 3 10.2V5L10 2Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M7 11.5L10 8.5L13 11.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (stat === 'intellect') {
    // Geometric mind/circuit core
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-hidden="true"
      >
        <rect
          x="5.5"
          y="5.5"
          width="9"
          height="9"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <circle cx="10" cy="10" r="1.8" fill="currentColor" />
        <path
          d="M10 2V5.5M10 14.5V18M2 10H5.5M14.5 10H18"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (stat === 'speed') {
    // Sharp lightning bolt
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        className={`shrink-0 ${className}`}
        aria-hidden="true"
      >
        <path
          d="M11.5 2L4.5 11H10L8.5 18L15.5 9H10L11.5 2Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Magic: 4-point mystic star + outer ring
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <circle
        cx="10"
        cy="10"
        r="7.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeDasharray="2.5 2.5"
      />
      <path
        d="M10 4L11.5 8.5L16 10L11.5 11.5L10 16L8.5 11.5L4 10L8.5 8.5L10 4Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
