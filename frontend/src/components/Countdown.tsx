'use client';

import { useEffect, useState } from 'react';
import { APP_CONFIG } from '@/config';

export interface ReleaseTargetConfig {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function getTargetDate(
  target: ReleaseTargetConfig = APP_CONFIG.releaseTarget
): Date {
  return new Date(
    target.year,
    target.month - 1,
    target.day,
    target.hour,
    target.minute,
    target.second
  );
}

export function formatCountdown(
  now: Date,
  target: Date = getTargetDate()
): { released: boolean; text: string } {
  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) {
    return { released: true, text: 'In theaters now' };
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return {
      released: false,
      text: `${days}d ${pad(hours)}h ${pad(minutes)}m`,
    };
  }
  return {
    released: false,
    text: `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`,
  };
}

interface CountdownProps {
  now?: Date;
}

export function Countdown({ now }: CountdownProps) {
  const [tickNow, setTickNow] = useState<Date | null>(null);

  useEffect(() => {
    if (now) return;
    const update = () => setTickNow(new Date());
    const initId = window.setTimeout(update, 0);
    const intervalId = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(initId);
      window.clearInterval(intervalId);
    };
  }, [now]);

  const effectiveNow = now ?? tickNow;

  if (!effectiveNow) {
    return (
      <div
        className="mono-num min-w-[104px] text-right text-[13px] font-semibold"
        aria-label="Release countdown"
      >
        &nbsp;
      </div>
    );
  }

  const { released, text } = formatCountdown(effectiveNow);

  return (
    <div
      className={
        released
          ? 'rounded-xs border border-avengers/60 bg-surface/90 px-2 py-1 text-right font-mono text-xs font-bold uppercase tracking-wider text-avengers'
          : 'mono-num shrink-0 whitespace-nowrap rounded-xs border border-line-strong bg-surface/85 px-2 py-1 text-right text-xs font-bold tracking-wider text-ink-light'
      }
      aria-label={released ? text : `Release countdown: ${text}`}
    >
      {text}
    </div>
  );
}
