'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { trackEvent } from '@/analytics';
import { Card } from '@/components/Card';
import { Footer } from '@/components/Footer';
import { SideEmblem } from '@/components/LandingClient';
import { ShareButton } from '@/components/ShareButton';
import { SideBand } from '@/components/SideBand';
import { Tray } from '@/components/Tray';
import type { Side, StatKey } from '@/config';
import charactersJson from '@/data/characters.json';
import {
  dealMatch,
  getBotThinkingDelayMs,
  getDraftPicker,
  getRivalSide,
  pickBotBattleCard,
  pickBotDraftCard,
  pickRivalTaunt,
  resolveDraftPick,
  resolveMatch,
  resolveRound,
  type Character,
  type DraftPair,
  type MatchResult,
  type Rng,
  type RoundResult,
} from '@/game';
import type { ResultMediaMap } from '@/lib/artFiles';
import { getStoredSide, getVotedSide } from '@/storage';

type GamePhase = 'DRAFT' | 'RECAP' | 'BATTLE' | 'RESULT';

interface MatchState {
  phase: GamePhase;
  pairs: DraftPair[];
  statOrder: StatKey[];
  pairIndex: number;
  selectedDraftCardId: string | null;
  botPickedCardId: string | null;
  botThinking: boolean;
  draftRevealing: boolean;
  lastTaunt: string | null;
  playerHand: Character[];
  botHand: Character[];
  roundIndex: number;
  selectedBattleCardId: string | null;
  playedPlayerIds: string[];
  playedBotIds: string[];
  currentRoundResult: RoundResult | null;
  roundResults: RoundResult[];
  matchResult: MatchResult | null;
  resultMediaRoll: number;
}

type MatchAction =
  | { type: 'RESET'; pairs: DraftPair[]; statOrder: StatKey[] }
  | { type: 'SELECT_DRAFT_CARD'; cardId: string }
  | { type: 'PLAYER_REVEAL_PICK'; cardId: string }
  | { type: 'START_BOT_THINKING' }
  | {
      type: 'BOT_REVEAL_PICK';
      cardId: string;
      taunt: string;
    }
  | { type: 'COMMIT_DRAFT_PICK'; cardId: string }
  | { type: 'START_BATTLE' }
  | { type: 'SELECT_BATTLE_CARD'; cardId: string }
  | { type: 'RESOLVE_ROUND'; result: RoundResult }
  | { type: 'NEXT_ROUND'; mediaRoll: number };

function createEmptyState(): MatchState {
  return {
    phase: 'DRAFT',
    pairs: [],
    statOrder: [],
    pairIndex: 0,
    selectedDraftCardId: null,
    botPickedCardId: null,
    botThinking: false,
    draftRevealing: false,
    lastTaunt: null,
    playerHand: [],
    botHand: [],
    roundIndex: 0,
    selectedBattleCardId: null,
    playedPlayerIds: [],
    playedBotIds: [],
    currentRoundResult: null,
    roundResults: [],
    matchResult: null,
    resultMediaRoll: 0,
  };
}

function matchReducer(state: MatchState, action: MatchAction): MatchState {
  switch (action.type) {
    case 'RESET':
      return {
        ...createEmptyState(),
        pairs: action.pairs,
        statOrder: action.statOrder,
      };
    case 'SELECT_DRAFT_CARD':
      if (state.phase !== 'DRAFT' || state.botThinking || state.draftRevealing) {
        return state;
      }
      return { ...state, selectedDraftCardId: action.cardId };
    case 'PLAYER_REVEAL_PICK':
      if (state.phase !== 'DRAFT' || state.draftRevealing) {
        return state;
      }
      return {
        ...state,
        selectedDraftCardId: action.cardId,
        draftRevealing: true,
      };
    case 'START_BOT_THINKING':
      return {
        ...state,
        botThinking: true,
        botPickedCardId: null,
        selectedDraftCardId: null,
        draftRevealing: false,
      };
    case 'BOT_REVEAL_PICK':
      return {
        ...state,
        botThinking: false,
        botPickedCardId: action.cardId,
        lastTaunt: action.taunt,
        draftRevealing: true,
      };
    case 'COMMIT_DRAFT_PICK': {
      const pair = state.pairs[state.pairIndex];
      if (!pair) return state;
      const picker = getDraftPicker(state.pairIndex);
      const { playerCard, botCard } = resolveDraftPick(
        pair,
        picker,
        action.cardId
      );
      const nextPairIndex = state.pairIndex + 1;
      const doneDraft = nextPairIndex >= state.pairs.length;

      return {
        ...state,
        playerHand: [...state.playerHand, playerCard],
        botHand: [...state.botHand, botCard],
        pairIndex: nextPairIndex,
        selectedDraftCardId: null,
        botPickedCardId: null,
        botThinking: false,
        draftRevealing: false,
        phase: doneDraft ? 'RECAP' : 'DRAFT',
      };
    }
    case 'START_BATTLE':
      return {
        ...state,
        phase: 'BATTLE',
        roundIndex: 0,
        selectedBattleCardId: null,
        currentRoundResult: null,
      };
    case 'SELECT_BATTLE_CARD':
      if (state.phase !== 'BATTLE' || state.currentRoundResult) return state;
      return { ...state, selectedBattleCardId: action.cardId };
    case 'RESOLVE_ROUND':
      return {
        ...state,
        currentRoundResult: action.result,
        roundResults: [...state.roundResults, action.result],
        playedPlayerIds: [
          ...state.playedPlayerIds,
          action.result.playerCard.id,
        ],
        playedBotIds: [...state.playedBotIds, action.result.botCard.id],
        selectedBattleCardId: null,
      };
    case 'NEXT_ROUND': {
      const nextRound = state.roundIndex + 1;
      if (nextRound >= state.statOrder.length) {
        return {
          ...state,
          phase: 'RESULT',
          currentRoundResult: null,
          matchResult: resolveMatch(state.roundResults),
          resultMediaRoll: action.mediaRoll,
        };
      }
      return {
        ...state,
        roundIndex: nextRound,
        currentRoundResult: null,
        selectedBattleCardId: null,
      };
    }
    default:
      return state;
  }
}

function statLabel(stat: StatKey): string {
  return stat.toUpperCase();
}

interface PlayClientProps {
  /** Injectable RNG & timer overrides for deterministic tests */
  rng?: Rng;
  botThinkingMsOverride?: number;
  slideMsOverride?: number;
  draftPickTimeoutMs?: number;
  draftRevealMs?: number;
  artMap?: Record<string, string>;
  resultMediaMap?: ResultMediaMap;
}

const subscribeNoop = () => () => {};
const DEFAULT_DRAFT_PICK_TIMEOUT_MS = 10_000;
const DEFAULT_DRAFT_REVEAL_MS = 2_200;

export function PlayClient({
  rng = Math.random,
  botThinkingMsOverride,
  slideMsOverride,
  draftPickTimeoutMs = DEFAULT_DRAFT_PICK_TIMEOUT_MS,
  draftRevealMs,
  artMap = {},
  resultMediaMap = {},
}: PlayClientProps) {
  const router = useRouter();
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
  const playerSide = mounted ? (getStoredSide() ?? getVotedSide()) : null;
  const [announcement, setAnnouncement] = useState('');
  const [pickSecondsLeft, setPickSecondsLeft] = useState(
    Math.ceil(draftPickTimeoutMs / 1000)
  );
  const [state, dispatch] = useReducer(matchReducer, undefined, createEmptyState);
  const startedTrackedRef = useRef(false);
  const completedTrackedRef = useRef(false);
  const selectedDraftIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedDraftIdRef.current = state.selectedDraftCardId;
  }, [state.selectedDraftCardId]);

  // Redirect to / only if the visitor has never chosen/voted a side yet;
  // otherwise deal a purely random match client-side.
  useEffect(() => {
    if (!mounted) return;
    if (!playerSide) {
      router.replace('/');
      return;
    }
    if (!startedTrackedRef.current) {
      startedTrackedRef.current = true;
      queueMicrotask(() => {
        const { pairs, statOrder } = dealMatch(
          charactersJson as Character[],
          rng
        );
        dispatch({ type: 'RESET', pairs, statOrder });
        trackEvent({ name: 'match_started', props: { side: playerSide } });
      });
    }
  }, [mounted, playerSide, rng, router]);

  const rivalSide: Side = playerSide ? getRivalSide(playerSide) : 'doom';
  const rivalName = rivalSide === 'doom' ? 'Doom' : 'Avengers';
  const revealDurationMs =
    draftRevealMs ?? (slideMsOverride !== undefined ? slideMsOverride : DEFAULT_DRAFT_REVEAL_MS);

  // Handle player draft pick timeout (Pairs 1 and 3): auto-lock highlighted or random card
  useEffect(() => {
    if (
      !playerSide ||
      state.phase !== 'DRAFT' ||
      state.pairs.length === 0 ||
      state.draftRevealing
    ) {
      return;
    }
    const picker = getDraftPicker(state.pairIndex);
    if (picker !== 'player') return;

    const pair = state.pairs[state.pairIndex];
    if (!pair) return;

    const deadline = Date.now() + draftPickTimeoutMs;
    const syncId = window.setTimeout(() => {
      setPickSecondsLeft(Math.max(1, Math.ceil(draftPickTimeoutMs / 1000)));
    }, 0);
    const tickId = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setPickSecondsLeft(remaining);
    }, 200);

    const timeoutId = window.setTimeout(() => {
      setPickSecondsLeft(0);
      const chosenId =
        selectedDraftIdRef.current ?? pair[rng() < 0.5 ? 0 : 1].id;
      const chosenCard = pair.find((c) => c.id === chosenId);
      if (chosenCard) {
        setAnnouncement(`Time up. You drafted ${chosenCard.name}.`);
      }
      trackEvent({
        name: 'draft_pick',
        props: { pair: state.pairIndex + 1, picker: 'player' },
      });
      dispatch({ type: 'PLAYER_REVEAL_PICK', cardId: chosenId });
    }, draftPickTimeoutMs);

    return () => {
      window.clearTimeout(syncId);
      window.clearInterval(tickId);
      window.clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playerSide,
    state.phase,
    state.pairIndex,
    state.draftRevealing,
    state.pairs.length,
    draftPickTimeoutMs,
  ]);

  // Handle bot turns during DRAFT (pairs 2 and 4)
  useEffect(() => {
    if (
      !playerSide ||
      state.phase !== 'DRAFT' ||
      state.pairs.length === 0 ||
      state.draftRevealing
    ) {
      return;
    }
    const picker = getDraftPicker(state.pairIndex);
    if (picker !== 'bot') return;

    dispatch({ type: 'START_BOT_THINKING' });
    const pair = state.pairs[state.pairIndex];
    const delay = botThinkingMsOverride ?? getBotThinkingDelayMs(rng);

    const thinkTimer = window.setTimeout(() => {
      const chosen = pickBotDraftCard(pair, rng);
      const taunt = pickRivalTaunt(rivalSide, state.lastTaunt, rng);
      dispatch({
        type: 'BOT_REVEAL_PICK',
        cardId: chosen.id,
        taunt,
      });
      setAnnouncement(`${rivalName} drafted ${chosen.name}. ${taunt}`);
      trackEvent({
        name: 'draft_pick',
        props: { pair: state.pairIndex + 1, picker: 'bot' },
      });
    }, delay);

    return () => {
      window.clearTimeout(thinkTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerSide, state.phase, state.pairIndex, state.pairs.length]);

  // Hold revealed pair briefly (with right-to-left timer line) before committing to trays
  useEffect(() => {
    if (
      !playerSide ||
      state.phase !== 'DRAFT' ||
      !state.draftRevealing ||
      state.pairs.length === 0
    ) {
      return;
    }
    const picker = getDraftPicker(state.pairIndex);
    const chosenId =
      picker === 'player' ? state.selectedDraftCardId : state.botPickedCardId;
    if (!chosenId) return;

    const commitTimer = window.setTimeout(() => {
      dispatch({ type: 'COMMIT_DRAFT_PICK', cardId: chosenId });
    }, Math.max(revealDurationMs, 50));

    return () => {
      window.clearTimeout(commitTimer);
    };
  }, [
    playerSide,
    state.phase,
    state.draftRevealing,
    state.pairIndex,
    state.selectedDraftCardId,
    state.botPickedCardId,
    state.pairs.length,
    revealDurationMs,
  ]);

  // Track match_completed once upon entering RESULT
  useEffect(() => {
    if (
      state.phase === 'RESULT' &&
      state.matchResult &&
      playerSide &&
      !completedTrackedRef.current
    ) {
      completedTrackedRef.current = true;
      trackEvent({
        name: 'match_completed',
        props: {
          side: playerSide,
          result: state.matchResult.outcome,
          rounds_won: state.matchResult.playerRoundsWon,
        },
      });
    }
  }, [state.phase, state.matchResult, playerSide]);

  if (!mounted || !playerSide || state.pairs.length === 0) {
    return null;
  }

  const phaseLabel =
    state.phase === 'DRAFT'
      ? `Draft ${state.pairIndex + 1} of 4`
      : state.phase === 'RECAP'
        ? 'Recap'
        : state.phase === 'BATTLE'
          ? `Round ${state.roundIndex + 1} of 4`
          : 'Result';

  const handleLockInDraft = () => {
    if (!state.selectedDraftCardId || state.draftRevealing) return;
    const chosenId = state.selectedDraftCardId;
    const currentPair = state.pairs[state.pairIndex];
    const chosenCard = currentPair.find((c) => c.id === chosenId);
    if (chosenCard) {
      setAnnouncement(`You drafted ${chosenCard.name}.`);
    }
    trackEvent({
      name: 'draft_pick',
      props: { pair: state.pairIndex + 1, picker: 'player' },
    });
    dispatch({ type: 'PLAYER_REVEAL_PICK', cardId: chosenId });
  };

  const handleContinueReveal = () => {
    if (!state.draftRevealing) return;
    const picker = getDraftPicker(state.pairIndex);
    const chosenId =
      picker === 'player' ? state.selectedDraftCardId : state.botPickedCardId;
    if (!chosenId) return;
    dispatch({ type: 'COMMIT_DRAFT_PICK', cardId: chosenId });
  };

  const unusedPlayerCards = state.playerHand.filter(
    (c) => !state.playedPlayerIds.includes(c.id)
  );
  const unusedBotCards = state.botHand.filter(
    (c) => !state.playedBotIds.includes(c.id)
  );

  const playerScore = state.roundResults.filter(
    (r) => r.outcome === 'player'
  ).length;
  const botScore = state.roundResults.filter(
    (r) => r.outcome === 'bot'
  ).length;

  const handleResolveBattleRound = (forcedCard?: Character) => {
    const stat = state.statOrder[state.roundIndex];
    const playerCard =
      forcedCard ??
      unusedPlayerCards.find((c) => c.id === state.selectedBattleCardId);
    if (!playerCard) return;

    const botCard = pickBotBattleCard(unusedBotCards, stat, rng);
    const result = resolveRound(state.roundIndex, stat, playerCard, botCard);

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {
        // Optional bonus haptic
      }
    }

    const roundOutcomeText =
      result.outcome === 'player'
        ? 'You won the round.'
        : result.outcome === 'bot'
          ? `${rivalName} won the round.`
          : 'Round drawn.';
    setAnnouncement(
      `Round ${state.roundIndex + 1} ${statLabel(stat)}: ${playerCard.name} (${result.playerStatValue}) vs ${botCard.name} (${result.botStatValue}). ${roundOutcomeText}`
    );

    trackEvent({
      name: 'battle_round',
      props: { round: state.roundIndex + 1, result: result.outcome },
    });

    dispatch({ type: 'RESOLVE_ROUND', result });
  };

  const handlePlayAgain = () => {
    completedTrackedRef.current = false;
    const { pairs, statOrder } = dealMatch(charactersJson as Character[], rng);
    trackEvent({ name: 'play_again' });
    trackEvent({ name: 'match_started', props: { side: playerSide } });
    setAnnouncement('New match dealt.');
    dispatch({ type: 'RESET', pairs, statOrder });
  };

  const currentPair = state.pairs[state.pairIndex];
  const currentPicker = getDraftPicker(state.pairIndex);
  const currentRoundStat = state.statOrder[state.roundIndex];
  const isForcedFinalRound =
    state.phase === 'BATTLE' &&
    !state.currentRoundResult &&
    unusedPlayerCards.length === 1;

  const sideActionBtnClass =
    playerSide === 'avengers'
      ? 'bg-avengers text-ink-dark border-avengers hover:brightness-105'
      : 'bg-doom text-ink-dark border-doom hover:brightness-105';

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[960px] flex-col px-4 pb-6 pt-3">
      {/* Top bar on every phase */}
      <header className="theater-panel mb-4 overflow-hidden bg-surface-elevated">
        <div className="flex items-center justify-between px-2 py-1">
          <Link
            href="/"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-start gap-1 px-2 font-mono text-sm font-bold text-ink-muted hover:text-ink-light"
            aria-label="Back to home"
          >
            ← <span className="text-xs uppercase">Home</span>
          </Link>
          <span className="display-text pr-2 text-xl tracking-tight text-ink-light">
            {phaseLabel}
          </span>
        </div>
        <SideBand side={playerSide} compact />
      </header>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <main className="flex-1">
        {state.phase === 'DRAFT' && currentPair && (
          <div className="flex flex-col gap-4">
            <p className="text-sm font-semibold text-ink-muted">
              Read the clue. Cards stay hidden until you lock in.
            </p>

            {/* Right-to-left shrinking timer line */}
            {currentPicker === 'player' && !state.draftRevealing && (
              <div
                className="sticky top-2 z-20 space-y-1.5 rounded border border-line-strong bg-surface/95 px-3 py-2 backdrop-blur-xs"
                aria-label="Pick timer"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-ink-light">
                  <span>Pick before timer ends</span>
                  <span className="mono-num text-avengers">
                    {pickSecondsLeft}s
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-xs border border-line-strong bg-surface-elevated">
                  <div
                    key={`pick-timer-${state.pairIndex}`}
                    className={`timer-line h-full w-full ${
                      playerSide === 'avengers' ? 'bg-avengers' : 'bg-doom'
                    }`}
                    style={{ animationDuration: `${draftPickTimeoutMs}ms` }}
                  />
                </div>
              </div>
            )}

            {state.draftRevealing && (
              <div
                className="sticky top-2 z-20 space-y-1.5 rounded border border-win-green/50 bg-surface/95 px-3 py-2 backdrop-blur-xs"
                aria-label="Reveal timer"
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-ink-light">
                  <span>
                    {currentPicker === 'player'
                      ? 'Operative unlocked'
                      : `${rivalName} claimed their pick`}
                  </span>
                  <span className="text-win-green">Revealing</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-xs border border-line-strong bg-surface-elevated">
                  <div
                    key={`reveal-timer-${state.pairIndex}`}
                    className="timer-line h-full w-full bg-win-green"
                    style={{ animationDuration: `${revealDurationMs}ms` }}
                  />
                </div>
              </div>
            )}

            {state.botThinking ? (
              <div
                className="theater-panel bg-surface-elevated px-3.5 py-2.5 font-mono text-sm font-bold text-ink-light"
                role="status"
              >
                {rivalName} is thinking
                <span className="block-cursor" aria-hidden="true" />
              </div>
            ) : state.lastTaunt ? (
              <div className="theater-panel bg-surface-elevated px-3.5 py-2.5 text-sm text-ink-light">
                <span
                  className={`font-mono text-xs font-bold uppercase tracking-wider ${
                    rivalSide === 'avengers' ? 'text-avengers' : 'text-doom'
                  }`}
                >
                  {rivalName}:
                </span>{' '}
                <span className="text-ink-muted">{state.lastTaunt}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              {currentPair.map((card) => {
                const isSelected =
                  state.selectedDraftCardId === card.id ||
                  state.botPickedCardId === card.id;
                const isDimmed =
                  (state.selectedDraftCardId !== null &&
                    state.selectedDraftCardId !== card.id) ||
                  (state.botPickedCardId !== null &&
                    state.botPickedCardId !== card.id);

                let draftBadge: string | undefined;
                if (state.draftRevealing) {
                  if (currentPicker === 'player') {
                    draftBadge =
                      state.selectedDraftCardId === card.id
                        ? 'YOUR PICK'
                        : 'TO RIVAL';
                  } else {
                    draftBadge =
                      state.botPickedCardId === card.id
                        ? 'TO RIVAL'
                        : 'YOUR PICK';
                  }
                }

                return (
                  <Card
                    key={card.id}
                    variant="draft"
                    card={card}
                    concealed={!state.draftRevealing}
                    draftBadge={draftBadge}
                    portraitSrc={card.image ?? artMap[card.id]}
                    selected={isSelected}
                    dimmed={isDimmed}
                    disabled={currentPicker === 'bot' || state.draftRevealing}
                    className={state.draftRevealing ? 'card-flip-in' : ''}
                    onClick={
                      currentPicker === 'player' && !state.draftRevealing
                        ? () =>
                            dispatch({
                              type: 'SELECT_DRAFT_CARD',
                              cardId: card.id,
                            })
                        : undefined
                    }
                  />
                );
              })}
            </div>

            {state.draftRevealing ? (
              <button
                type="button"
                onClick={handleContinueReveal}
                className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${sideActionBtnClass}`}
              >
                Continue
              </button>
            ) : (
              currentPicker === 'player' && (
                <button
                  type="button"
                  disabled={!state.selectedDraftCardId}
                  onClick={handleLockInDraft}
                  className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${
                    state.selectedDraftCardId
                      ? sideActionBtnClass
                      : 'cursor-not-allowed border-line bg-surface-elevated text-ink-muted'
                  }`}
                >
                  Lock in
                </button>
              )
            )}

            <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-2">
              <Tray title="Your hand" cards={state.playerHand} />
              <Tray title="Rival hand" cards={state.botHand} />
            </div>
          </div>
        )}

        {state.phase === 'RECAP' && (
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-base font-semibold text-ink-light">
                Plan your hand. Every card plays once.
              </p>
              <div
                className="mt-3 flex flex-wrap items-center gap-2"
                aria-label="Round order"
              >
                {state.statOrder.map((stat, idx) => (
                  <span key={stat} className="inline-flex items-center gap-2">
                    <span className="rounded-xs border border-line-strong bg-surface-elevated px-3 py-1 font-mono text-xs font-bold uppercase tracking-wider text-ink-light">
                      {statLabel(stat)}
                    </span>
                    {idx < state.statOrder.length - 1 && (
                      <span className="font-mono text-sm font-bold text-ink-muted">
                        →
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {state.playerHand.map((card) => (
                <Card
                  key={card.id}
                  variant="hand"
                  card={card}
                  portraitSrc={card.image ?? artMap[card.id]}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={() => dispatch({ type: 'START_BATTLE' })}
              className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${sideActionBtnClass}`}
            >
              Start battle
            </button>
          </div>
        )}

        {state.phase === 'BATTLE' && currentRoundStat && (
          <div className="flex flex-col gap-4">
            <div className="theater-panel flex items-center justify-between bg-surface-elevated px-3.5 py-3">
              <h1 className="display-text text-[28px] text-ink-light md:text-[32px]">
                ROUND {state.roundIndex + 1}: {statLabel(currentRoundStat)}
              </h1>
              <div className="mono-num text-right text-sm font-bold text-ink-light">
                {playerScore} – {botScore}
              </div>
            </div>

            {state.currentRoundResult ? (
              <div className="flex flex-col gap-4">
                <div className="theater-panel flex items-center justify-between bg-surface-elevated px-3.5 py-2.5">
                  <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink-light">
                    {state.currentRoundResult.outcome === 'player'
                      ? 'Round won'
                      : state.currentRoundResult.outcome === 'bot'
                        ? `Round lost (${rivalName})`
                        : 'Round draw'}
                    {state.currentRoundResult.reason === 'total'
                      ? ' — tiebreak on stat total'
                      : ''}
                  </span>
                  <span
                    className={`rounded-xs border px-2 py-0.5 font-mono text-xs font-bold ${
                      state.currentRoundResult.outcome === 'player'
                        ? 'border-win-green bg-win-green text-ink-light'
                        : state.currentRoundResult.outcome === 'bot'
                          ? 'border-loss-red bg-loss-red text-ink-light'
                          : 'border-line-strong bg-surface-card text-ink-muted'
                    }`}
                  >
                    {state.currentRoundResult.outcome === 'player'
                      ? 'W'
                      : state.currentRoundResult.outcome === 'bot'
                        ? 'L'
                        : 'D'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="mb-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      You
                    </p>
                    <Card
                      variant="revealed"
                      card={state.currentRoundResult.playerCard}
                      portraitSrc={
                        state.currentRoundResult.playerCard.image ??
                        artMap[state.currentRoundResult.playerCard.id]
                      }
                      highlightedStat={state.currentRoundResult.stat}
                      className="card-flip-in"
                    />
                  </div>
                  <div>
                    <p className="mb-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      {rivalName}
                    </p>
                    <Card
                      variant="revealed"
                      card={state.currentRoundResult.botCard}
                      portraitSrc={
                        state.currentRoundResult.botCard.image ??
                        artMap[state.currentRoundResult.botCard.id]
                      }
                      highlightedStat={state.currentRoundResult.stat}
                      className="card-flip-in"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    dispatch({ type: 'NEXT_ROUND', mediaRoll: rng() })
                  }
                  className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${sideActionBtnClass}`}
                >
                  {state.roundIndex === 3 ? 'See result' : 'Next round'}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="mb-2 font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                    {rivalName} remaining ({unusedBotCards.length})
                  </h2>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {unusedBotCards.map((c) => (
                      <Card
                        key={c.id}
                        variant="back"
                        backSide={rivalSide}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <h2 className="mb-2 font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                    Your unused cards
                  </h2>
                  {isForcedFinalRound ? (
                    <div className="flex flex-col gap-3">
                      <p className="font-mono text-xs font-bold uppercase tracking-wider text-ink-light">
                        Last cards standing
                      </p>
                      <div className="max-w-[320px]">
                        <Card
                          variant="hand"
                          card={unusedPlayerCards[0]}
                          portraitSrc={
                            unusedPlayerCards[0].image ??
                            artMap[unusedPlayerCards[0].id]
                          }
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleResolveBattleRound(unusedPlayerCards[0])
                        }
                        className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${sideActionBtnClass}`}
                      >
                        Reveal
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      <div className="grid grid-cols-2 gap-3">
                        {unusedPlayerCards.map((card) => (
                          <Card
                            key={card.id}
                            variant="hand"
                            card={card}
                            portraitSrc={card.image ?? artMap[card.id]}
                            selected={state.selectedBattleCardId === card.id}
                            dimmed={
                              state.selectedBattleCardId !== null &&
                              state.selectedBattleCardId !== card.id
                            }
                            onClick={() =>
                              dispatch({
                                type: 'SELECT_BATTLE_CARD',
                                cardId: card.id,
                              })
                            }
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={!state.selectedBattleCardId}
                        onClick={() => handleResolveBattleRound()}
                        className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${
                          state.selectedBattleCardId
                            ? sideActionBtnClass
                            : 'cursor-not-allowed border-line bg-surface-elevated text-ink-muted'
                        }`}
                      >
                        Play card
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {state.phase === 'RESULT' && state.matchResult && (
          <div className="flex flex-col gap-4">
            <section className="theater-panel bg-surface-elevated p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1
                    className={`display-text text-[46px] text-ink-light md:text-[54px] ${
                      state.matchResult.outcome === 'loss' ? 'loss-shake' : ''
                    }`}
                  >
                    {state.matchResult.outcome === 'win'
                      ? 'Win!'
                      : state.matchResult.outcome === 'loss'
                        ? 'Loss'
                        : 'Draw'}
                  </h1>
                  <p className="mt-1 text-base font-semibold text-ink-muted">
                    {state.matchResult.title} ·{' '}
                    <span className="mono-num font-bold text-ink-light">
                      {state.matchResult.playerRoundsWon} to{' '}
                      {state.matchResult.botRoundsWon}
                    </span>
                  </p>
                </div>

                {/* Four-cell round strip with fill, border, and letter */}
                <div
                  className="grid grid-cols-4 gap-1.5"
                  aria-label="Round results strip"
                >
                  {state.roundResults.map((round) => {
                    const letter =
                      round.outcome === 'player'
                        ? 'W'
                        : round.outcome === 'bot'
                          ? 'L'
                          : 'D';
                    const cellClass =
                      round.outcome === 'player'
                        ? 'border-win-green bg-win-green text-ink-light'
                        : round.outcome === 'bot'
                          ? 'border-loss-red bg-loss-red text-ink-light'
                          : 'border-line-strong bg-surface-card text-ink-muted';
                    return (
                      <div
                        key={round.roundIndex}
                        className={`flex h-9 w-9 items-center justify-center rounded-xs border font-mono text-sm font-bold ${cellClass}`}
                        aria-label={`Round ${round.roundIndex + 1}: ${
                          round.outcome === 'player'
                            ? 'Win'
                            : round.outcome === 'bot'
                              ? 'Loss'
                              : 'Draw'
                        }`}
                      >
                        {letter}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Outcome Reaction Meme / Video Showcase */}
              {(() => {
                const outcome = state.matchResult.outcome;
                const mediaPool = resultMediaMap[outcome] ?? [];
                const mediaSrc =
                  mediaPool.length > 0
                    ? mediaPool[
                        Math.min(
                          mediaPool.length - 1,
                          Math.floor(state.resultMediaRoll * mediaPool.length)
                        )
                      ]
                    : undefined;
                const isVideo =
                  mediaSrc !== undefined &&
                  /\.(mp4|webm)$/i.test(mediaSrc);

                if (mediaSrc && isVideo) {
                  return (
                    <div className="overflow-hidden rounded border border-line-strong bg-surface">
                      <video
                        src={mediaSrc}
                        autoPlay
                        muted
                        loop
                        playsInline
                        controls
                        className="aspect-video w-full bg-[#080A0D] object-contain"
                      />
                    </div>
                  );
                }

                if (mediaSrc) {
                  return (
                    <div className="overflow-hidden rounded border border-line-strong bg-[#080A0D]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={mediaSrc}
                        alt={
                          outcome === 'win'
                            ? 'Victory reaction meme'
                            : outcome === 'loss'
                              ? 'Defeat reaction meme'
                              : 'Draw reaction meme'
                        }
                        className="mx-auto max-h-[260px] w-full object-contain"
                      />
                    </div>
                  );
                }

                const fallbackBanner =
                  outcome === 'win'
                    ? {
                        tag: 'VICTORY',
                        quote: '“I can do this all day.”',
                        accent: 'text-win-green border-win-green/40',
                      }
                    : outcome === 'loss'
                      ? {
                          tag: 'DEFEAT',
                          quote: '“Reality is often disappointing.”',
                          accent: 'text-loss-red border-loss-red/40',
                        }
                      : {
                          tag: 'STANDOFF',
                          quote: '“Evenly matched. Run it back.”',
                          accent: 'text-ink-muted border-line-strong',
                        };

                return (
                  <div
                    className={`flex aspect-video w-full flex-col items-center justify-center gap-2 rounded border bg-[radial-gradient(circle_at_50%_35%,rgba(245,130,32,0.16),rgba(14,27,19,0.25)_60%,#0B0D10_100%)] p-4 text-center ${fallbackBanner.accent}`}
                  >
                    <span className="rounded-xs border border-current px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest">
                      {fallbackBanner.tag}
                    </span>
                    <p className="display-text text-xl text-ink-light sm:text-2xl">
                      {fallbackBanner.quote}
                    </p>
                  </div>
                );
              })()}
            </section>

            {/* Visual 4-Card Squad Recap */}
            <section className="theater-panel bg-surface-elevated p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                  Your four
                </h2>
                <span
                  className={`font-mono text-[10px] font-bold uppercase tracking-wider ${
                    playerSide === 'avengers' ? 'text-avengers' : 'text-doom'
                  }`}
                >
                  Team {playerSide === 'avengers' ? 'Avengers' : 'Doom'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {state.roundResults.map((round) => {
                  const card = round.playerCard;
                  const cardSide: Side =
                    card.side === 'hero' ? 'avengers' : 'doom';
                  const portraitSrc = card.image ?? artMap[card.id];
                  const badge =
                    round.outcome === 'player'
                      ? 'W'
                      : round.outcome === 'bot'
                        ? 'L'
                        : 'D';
                  const badgeClass =
                    round.outcome === 'player'
                      ? 'bg-win-green text-ink-light'
                      : round.outcome === 'bot'
                        ? 'bg-loss-red text-ink-light'
                        : 'bg-surface-card text-ink-muted';

                  return (
                    <div
                      key={card.id}
                      className="flex flex-col overflow-hidden rounded border border-line bg-surface-card"
                    >
                      <div
                        className={`relative aspect-[4/3] w-full overflow-hidden border-b border-line ${
                          cardSide === 'avengers'
                            ? 'bg-avengers-deep'
                            : 'bg-doom-deep'
                        }`}
                      >
                        {portraitSrc ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={portraitSrc}
                            alt={card.name}
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <SideEmblem
                              side={cardSide}
                              size={28}
                              className={
                                cardSide === 'avengers'
                                  ? 'text-avengers/45'
                                  : 'text-doom/45'
                              }
                            />
                          </div>
                        )}
                        <span
                          className={`absolute right-1.5 top-1.5 rounded-xs px-1.5 py-0.5 font-mono text-[10px] font-bold ${badgeClass}`}
                        >
                          {badge}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5 p-2">
                        <span className="display-text truncate text-sm text-ink-light">
                          {card.name}
                        </span>
                        <span className="mono-num text-[10px] font-bold text-ink-muted">
                          {statLabel(round.stat)} {round.playerStatValue}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="flex max-w-[420px] flex-col gap-3">
              <ShareButton
                playerSide={playerSide}
                match={state.matchResult}
                rounds={state.roundResults}
                playerHand={state.playerHand}
                artMap={artMap}
              />
              <button
                type="button"
                onClick={handlePlayAgain}
                className="theater-btn w-full border-line-strong bg-surface-elevated px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide text-ink-light hover:border-ink-muted"
              >
                Play again
              </button>
              <Link
                href="/"
                className="theater-btn inline-flex w-full items-center justify-center border-line bg-surface px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide text-ink-muted hover:text-ink-light"
              >
                Home
              </Link>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
