'use client';

import { useState } from 'react';
import { trackEvent } from '@/analytics';
import type { Side } from '@/config';
import type { Character, MatchResult, RoundResult } from '@/game';
import { renderResultPosterBlob } from '@/lib/resultPoster';

export function buildShareText(params: {
  playerSide: Side;
  match: MatchResult;
  rounds: readonly RoundResult[];
  playerHand: readonly Character[];
  siteUrl: string;
}): string {
  const { playerSide, match, rounds, playerHand, siteUrl } = params;
  const sideLabel = playerSide === 'avengers' ? 'Avengers' : 'Doom';
  const rivalLabel = playerSide === 'avengers' ? 'Doom' : 'Avengers';

  const scoreVerb =
    match.outcome === 'win'
      ? `won ${match.playerRoundsWon}-${match.botRoundsWon}`
      : match.outcome === 'loss'
        ? `lost ${match.playerRoundsWon}-${match.botRoundsWon}`
        : `drew ${match.playerRoundsWon}-${match.botRoundsWon}`;

  // Emoji strip appears ONLY in the share text, never in the UI chrome
  const emojiStrip = rounds
    .map((r) =>
      r.outcome === 'player' ? '🟩' : r.outcome === 'bot' ? '🟥' : '⬜'
    )
    .join('');

  const fourNames = playerHand.map((c) => c.name).join(', ');

  return [
    `Warvel: I played Team ${sideLabel} and ${scoreVerb} against the ${rivalLabel} bot.`,
    emojiStrip,
    `My four: ${fourNames}`,
    siteUrl,
  ].join('\n');
}

interface ShareButtonProps {
  playerSide: Side;
  match: MatchResult;
  rounds: readonly RoundResult[];
  playerHand: readonly Character[];
  artMap?: Record<string, string>;
}

export function ShareButton({
  playerSide,
  match,
  rounds,
  playerHand,
  artMap = {},
}: ShareButtonProps) {
  const [copied, setCopied] = useState(false);
  const [cardStatus, setCardStatus] = useState<
    'idle' | 'generating' | 'shared' | 'saved'
  >('idle');

  const handleShareCardPng = async () => {
    if (cardStatus === 'generating') return;
    setCardStatus('generating');

    const siteUrl =
      typeof window !== 'undefined' ? window.location.origin : '';
    const siteHost =
      typeof window !== 'undefined' ? window.location.host : '';
    const shareText = buildShareText({
      playerSide,
      match,
      rounds,
      playerHand,
      siteUrl,
    });

    try {
      const blob = await renderResultPosterBlob({
        playerSide,
        match,
        rounds,
        artMap,
        siteHost,
      });

      if (blob) {
        const fileName = `warvel-${match.outcome}.png`;
        const file =
          typeof File !== 'undefined'
            ? new File([blob], fileName, { type: 'image/png' })
            : null;

        if (
          file &&
          typeof navigator !== 'undefined' &&
          typeof navigator.canShare === 'function' &&
          typeof navigator.share === 'function' &&
          navigator.canShare({ files: [file] })
        ) {
          try {
            await navigator.share({
              files: [file],
              title: 'Warvel',
              text: shareText,
            });
            setCardStatus('shared');
            trackEvent({
              name: 'share_clicked',
              props: { method: 'card_png_native' },
            });
            window.setTimeout(() => setCardStatus('idle'), 2000);
            return;
          } catch (err) {
            if ((err as Error)?.name === 'AbortError') {
              setCardStatus('idle');
              return;
            }
          }
        }

        // Desktop / unsupported native file share fallback: download PNG
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(objectUrl);

        setCardStatus('saved');
        trackEvent({
          name: 'share_clicked',
          props: { method: 'card_png_download' },
        });
        window.setTimeout(() => setCardStatus('idle'), 2000);
        return;
      }
    } catch {
      // Ignore canvas/download failures
    }

    setCardStatus('idle');
  };

  const handleShare = async () => {
    const siteUrl =
      typeof window !== 'undefined' ? window.location.origin : '';
    const text = buildShareText({
      playerSide,
      match,
      rounds,
      playerHand,
      siteUrl,
    });

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ text });
        trackEvent({ name: 'share_clicked', props: { method: 'native' } });
        return;
      } catch (err) {
        // User cancellation shouldn't show error; fall back to clipboard only if unsupported
        if ((err as Error)?.name === 'AbortError') {
          return;
        }
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        trackEvent({ name: 'share_clicked', props: { method: 'copy' } });
        window.setTimeout(() => setCopied(false), 2000);
        return;
      } catch {
        // Clipboard permission denied
      }
    }
  };

  const primaryClass =
    playerSide === 'avengers'
      ? 'bg-avengers text-ink-dark border-avengers hover:brightness-105'
      : 'bg-doom text-ink-dark border-doom hover:brightness-105';

  const cardBtnLabel =
    cardStatus === 'generating'
      ? 'Creating card...'
      : cardStatus === 'shared'
        ? 'Card shared'
        : cardStatus === 'saved'
          ? 'Saved PNG'
          : 'Share Result Card (PNG)';

  return (
    <div className="flex flex-col gap-2.5">
      <button
        type="button"
        onClick={handleShareCardPng}
        disabled={cardStatus === 'generating'}
        className={`theater-btn w-full px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${primaryClass}`}
      >
        {cardBtnLabel}
      </button>
      <button
        type="button"
        onClick={handleShare}
        className="theater-btn w-full border-line-strong bg-surface-elevated px-4 py-3 font-display text-[20px] font-extrabold uppercase tracking-wide text-ink-light hover:border-ink-muted"
      >
        {copied ? 'Copied' : 'Share'}
      </button>
    </div>
  );
}
