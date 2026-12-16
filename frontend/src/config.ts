export type Side = 'avengers' | 'doom';
export type StatKey = 'strength' | 'intellect' | 'speed' | 'magic';

export const APP_CONFIG = {
  /** Product display name */
  productName: 'WARVEL',
  /** Default release countdown target: 18 Dec 2026, 00:00 in the player's local time */
  releaseTarget: {
    year: 2026,
    month: 12,
    day: 18,
    hour: 0,
    minute: 0,
    second: 0,
  },
  /** Number of rounds and cards per hand */
  roundCount: 4,
  /** Bot odds */
  bot: {
    draftSmartProbability: 0.65,
    battleSmartProbability: 0.7,
    thinkingMinMs: 900,
    thinkingMaxMs: 1400,
  },
  /** Online matchmaking timings (separate server wake-up vs 15s active queue + bot fallback) */
  matchmaking: {
    connectTimeoutMs: 35_000,
    connectRetryMs: 2_000,
    searchTimeoutMs: 15_000,
    wsPingIntervalMs: 4_000,
    foundBeatMs: 900,
    fallbackBeatMs: 750,
  },
  /** Poll thresholds and intervals */
  poll: {
    minVotesForPercentages: 1,
    refreshIntervalMs: 15_000,
  },
  /** Base URL of the separately deployed Python poll backend (e.g. https://api.example.com) */
  apiBaseUrl: (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/+$/, ''),
  /** Simple footer credit & social links */
  footer: {
    credit: 'Built by Garv',
    links: {
      github: 'https://github.com/garvthakre',
      x: 'https://x.com/Garvthakre2',
      linkedin: 'https://www.linkedin.com/in/garv-thakre/',
    },
  },
} as const;

export const STAT_KEYS: readonly StatKey[] = [
  'strength',
  'intellect',
  'speed',
  'magic',
];
