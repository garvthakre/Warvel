'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { trackEvent } from '@/analytics';
import { Card } from '@/components/Card';
import { Footer } from '@/components/Footer';
import { HowToPlayCard } from '@/components/HowToPlayCard';
import { SideEmblem } from '@/components/LandingClient';
import { SearchMatchScreen, type SearchStatus } from '@/components/SearchMatchScreen';
import { ShareButton } from '@/components/ShareButton';
import { SideBand } from '@/components/SideBand';
import { STAT_META, StatIcon } from '@/components/StatMeta';
import { Tray } from '@/components/Tray';
import { APP_CONFIG, type Side, type StatKey } from '@/config';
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
import { buildMatchWsUrl } from '@/pollClient';
import { getStoredSide, getVotedSide, hasSeenHowToPlay, setSeenHowToPlay } from '@/storage';

type GamePhase = 'BRIEFING' | 'SEARCHING' | 'DRAFT' | 'RECAP' | 'BATTLE' | 'RESULT';
type MatchMode = 'bot' | 'pvp';

interface MatchState {
  mode: MatchMode;
  phase: GamePhase;
  searchStatus: SearchStatus;
  pvpRivalSide: Side | null;
  pvpPicker: 'you' | 'rival';
  pvpDraftTimeoutMs: number;
  pvpRevealMs: number;
  pvpRecapTimeoutMs: number;
  pvpBattleTimeoutMs: number;
  pvpRoundResultTimeoutMs: number;
  pvpUnusedRivalCount: number;
  pvpWaitingRival: boolean;
  pvpRivalLockedIn: boolean;
  pvpBotTakeover: boolean;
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
  | { type: 'SHOW_BRIEFING' }
  | { type: 'START_SEARCHING'; status?: SearchStatus }
  | { type: 'SET_SEARCH_STATUS'; status: SearchStatus; rivalSide?: Side | null }
  | { type: 'RESET_BOT'; pairs: DraftPair[]; statOrder: StatKey[] }
  | { type: 'PVP_MATCH_FOUND'; rivalSide: Side; statOrder: StatKey[] }
  | {
      type: 'PVP_DRAFT_PAIR';
      pairIndex: number;
      picker: 'you' | 'rival';
      timeoutMs: number;
      pair: DraftPair;
    }
  | {
      type: 'PVP_DRAFT_REVEAL';
      pairIndex: number;
      picker: 'you' | 'rival';
      revealMs: number;
      cards: DraftPair;
      pickedCardId: string;
      yourHand: Character[];
      rivalCard: Character;
    }
  | { type: 'PVP_RECAP'; statOrder: StatKey[]; yourHand: Character[]; timeoutMs: number }
  | {
      type: 'PVP_BATTLE_ROUND';
      roundIndex: number;
      stat: StatKey;
      timeoutMs: number;
      unusedRivalCount: number;
    }
  | { type: 'PVP_RIVAL_LOCKED_IN' }
  | { type: 'PVP_SET_WAITING'; waiting: boolean }
  | { type: 'PVP_ROUND_RESULT'; result: RoundResult; nextTimeoutMs: number }
  | {
      type: 'PVP_MATCH_RESULT';
      matchResult: MatchResult;
      roundResults: RoundResult[];
      mediaRoll: number;
    }
  | { type: 'PVP_RIVAL_BOT_TAKEOVER' }
  | { type: 'SELECT_DRAFT_CARD'; cardId: string }
  | { type: 'PLAYER_REVEAL_PICK'; cardId: string }
  | { type: 'START_BOT_THINKING' }
  | { type: 'BOT_REVEAL_PICK'; cardId: string; taunt: string }
  | { type: 'COMMIT_DRAFT_PICK'; cardId: string }
  | { type: 'START_BATTLE' }
  | { type: 'SELECT_BATTLE_CARD'; cardId: string }
  | { type: 'RESOLVE_ROUND'; result: RoundResult }
  | { type: 'NEXT_ROUND'; mediaRoll: number };

function createEmptyState(): MatchState {
  return {
    mode: 'bot',
    phase: 'SEARCHING',
    searchStatus: 'connecting',
    pvpRivalSide: null,
    pvpPicker: 'you',
    pvpDraftTimeoutMs: 25_000,
    pvpRevealMs: 5_000,
    pvpRecapTimeoutMs: 15_000,
    pvpBattleTimeoutMs: 30_000,
    pvpRoundResultTimeoutMs: 7_000,
    pvpUnusedRivalCount: 4,
    pvpWaitingRival: false,
    pvpRivalLockedIn: false,
    pvpBotTakeover: false,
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

function maskToDraftCharacter(raw: { id: string; hint: string }): Character {
  return {
    id: raw.id,
    name: '',
    side: 'hero',
    team: '',
    strength: 0,
    intellect: 0,
    speed: 0,
    magic: 0,
    hint: raw.hint,
  };
}

function matchReducer(state: MatchState, action: MatchAction): MatchState {
  switch (action.type) {
    case 'SHOW_BRIEFING':
      return {
        ...createEmptyState(),
        phase: 'BRIEFING',
      };
    case 'START_SEARCHING':
      return {
        ...createEmptyState(),
        phase: 'SEARCHING',
        searchStatus: action.status ?? 'connecting',
      };
    case 'SET_SEARCH_STATUS':
      return {
        ...state,
        searchStatus: action.status,
        pvpRivalSide:
          action.rivalSide !== undefined ? action.rivalSide : state.pvpRivalSide,
      };
    case 'RESET_BOT':
      return {
        ...createEmptyState(),
        mode: 'bot',
        phase: 'DRAFT',
        pairs: action.pairs,
        statOrder: action.statOrder,
      };
    case 'PVP_MATCH_FOUND':
      return {
        ...createEmptyState(),
        mode: 'pvp',
        phase: 'SEARCHING',
        searchStatus: 'found',
        pvpRivalSide: action.rivalSide,
        statOrder: action.statOrder,
      };
    case 'PVP_DRAFT_PAIR': {
      const nextPairs = [...state.pairs];
      nextPairs[action.pairIndex] = action.pair;
      return {
        ...state,
        mode: 'pvp',
        phase: 'DRAFT',
        pairs: nextPairs,
        pairIndex: action.pairIndex,
        pvpPicker: action.picker,
        pvpDraftTimeoutMs: action.timeoutMs,
        pvpWaitingRival: false,
        selectedDraftCardId: null,
        botPickedCardId: null,
        botThinking: action.picker === 'rival',
        draftRevealing: false,
      };
    }
    case 'PVP_DRAFT_REVEAL': {
      const nextPairs = [...state.pairs];
      nextPairs[action.pairIndex] = action.cards;
      return {
        ...state,
        pairs: nextPairs,
        pairIndex: action.pairIndex,
        pvpPicker: action.picker,
        pvpRevealMs: action.revealMs,
        botThinking: false,
        draftRevealing: true,
        pvpWaitingRival: false,
        selectedDraftCardId:
          action.picker === 'you' ? action.pickedCardId : null,
        botPickedCardId:
          action.picker === 'rival' ? action.pickedCardId : null,
        playerHand: action.yourHand,
        botHand: [...state.botHand, action.rivalCard],
      };
    }
    case 'PVP_RECAP':
      return {
        ...state,
        phase: 'RECAP',
        statOrder: action.statOrder,
        playerHand: action.yourHand,
        pvpRecapTimeoutMs: action.timeoutMs,
        draftRevealing: false,
        botThinking: false,
        pvpWaitingRival: false,
        selectedDraftCardId: null,
        botPickedCardId: null,
      };
    case 'PVP_BATTLE_ROUND':
      return {
        ...state,
        phase: 'BATTLE',
        roundIndex: action.roundIndex,
        pvpBattleTimeoutMs: action.timeoutMs,
        pvpUnusedRivalCount: action.unusedRivalCount,
        pvpWaitingRival: false,
        pvpRivalLockedIn: false,
        currentRoundResult: null,
        selectedBattleCardId: null,
      };
    case 'PVP_RIVAL_LOCKED_IN':
      return {
        ...state,
        pvpRivalLockedIn: true,
      };
    case 'PVP_SET_WAITING':
      return {
        ...state,
        pvpWaitingRival: action.waiting,
      };
    case 'PVP_ROUND_RESULT':
      return {
        ...state,
        currentRoundResult: action.result,
        roundResults: [...state.roundResults, action.result],
        pvpRoundResultTimeoutMs: action.nextTimeoutMs,
        playedPlayerIds: [
          ...state.playedPlayerIds,
          action.result.playerCard.id,
        ],
        playedBotIds: [...state.playedBotIds, action.result.botCard.id],
        pvpWaitingRival: false,
        pvpRivalLockedIn: false,
        selectedBattleCardId: null,
      };
    case 'PVP_MATCH_RESULT':
      return {
        ...state,
        phase: 'RESULT',
        currentRoundResult: null,
        roundResults: action.roundResults,
        matchResult: action.matchResult,
        resultMediaRoll: action.mediaRoll,
        pvpWaitingRival: false,
      };
    case 'PVP_RIVAL_BOT_TAKEOVER':
      return {
        ...state,
        pvpBotTakeover: true,
      };
    case 'SELECT_DRAFT_CARD':
      if (
        state.phase !== 'DRAFT' ||
        state.botThinking ||
        state.draftRevealing ||
        (state.mode === 'pvp' && state.pvpPicker !== 'you')
      ) {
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
      if (
        state.phase !== 'BATTLE' ||
        state.currentRoundResult ||
        (state.mode === 'pvp' && state.pvpWaitingRival)
      ) {
        return state;
      }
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
  connectTimeoutMsOverride?: number;
  searchTimeoutMsOverride?: number;
  fallbackBeatMsOverride?: number;
  skipMatchmaking?: boolean;
  artMap?: Record<string, string>;
  resultMediaMap?: ResultMediaMap;
}

const subscribeNoop = () => () => {};
const DEFAULT_DRAFT_PICK_TIMEOUT_MS = 25_000;
const DEFAULT_DRAFT_REVEAL_MS = 5_000;
const URGENT_SECONDS_THRESHOLD = 8;

function useCountdownSeconds(active: boolean, durationMs: number): number {
  const [secondsLeft, setSecondsLeft] = useState(
    Math.max(1, Math.ceil(durationMs / 1000))
  );

  useEffect(() => {
    if (!active) return;
    const deadline = Date.now() + durationMs;
    const syncId = window.setTimeout(() => {
      setSecondsLeft(Math.max(1, Math.ceil(durationMs / 1000)));
    }, 0);
    const tickId = window.setInterval(() => {
      setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 200);
    return () => {
      window.clearTimeout(syncId);
      window.clearInterval(tickId);
    };
  }, [active, durationMs]);

  return secondsLeft;
}

export function PlayClient({
  rng = Math.random,
  botThinkingMsOverride,
  slideMsOverride,
  draftPickTimeoutMs = DEFAULT_DRAFT_PICK_TIMEOUT_MS,
  draftRevealMs,
  connectTimeoutMsOverride,
  searchTimeoutMsOverride,
  fallbackBeatMsOverride,
  skipMatchmaking = false,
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
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [pickSecondsLeft, setPickSecondsLeft] = useState(
    Math.ceil(draftPickTimeoutMs / 1000)
  );
  const [battleSecondsLeft, setBattleSecondsLeft] = useState(30);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeSearchMs, setActiveSearchMs] = useState<number>(
    searchTimeoutMsOverride ?? APP_CONFIG.matchmaking.searchTimeoutMs
  );
  const [searchQueueDepth, setSearchQueueDepth] = useState<number | null>(null);
  const [searchWorkerPid, setSearchWorkerPid] = useState<number | null>(null);
  const [searchFallbackReason, setSearchFallbackReason] = useState<string | null>(null);
  const [state, dispatch] = useReducer(matchReducer, undefined, createEmptyState);
  const completedTrackedRef = useRef(false);
  const selectedDraftIdRef = useRef<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const searchCleanupRef = useRef<(() => void) | null>(null);
  const rngRef = useRef(rng);

  useEffect(() => {
    rngRef.current = rng;
  }, [rng]);

  useEffect(() => {
    selectedDraftIdRef.current = state.selectedDraftCardId;
  }, [state.selectedDraftCardId]);

  const closeActiveWs = useCallback(() => {
    // Cancel timers & mark settled BEFORE closing the socket so unmount never triggers bot fallback
    if (searchCleanupRef.current) {
      searchCleanupRef.current();
      searchCleanupRef.current = null;
    }
    if (wsRef.current) {
      const sock = wsRef.current;
      wsRef.current = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(JSON.stringify({ type: 'CANCEL_SEARCH' }));
        }
        sock.close();
      } catch {
        // Ignore close errors
      }
    }
    setWsConnected(false);
  }, []);

  const launchBotMatch = useCallback((side: Side) => {
    const { pairs, statOrder } = dealMatch(
      charactersJson as Character[],
      rngRef.current
    );
    dispatch({ type: 'RESET_BOT', pairs, statOrder });
    trackEvent({ name: 'match_started', props: { side } });
  }, []);

  const startMatchmakingOrBot = useCallback(
    (side: Side) => {
      closeActiveWs();
      const wsUrl = buildMatchWsUrl(side);
      console.info('[warvel:matchmaking] starting search', { side, wsUrl });
      const searchWindowMs =
        searchTimeoutMsOverride ?? APP_CONFIG.matchmaking.searchTimeoutMs;
      const connectWindowMs =
        connectTimeoutMsOverride ?? APP_CONFIG.matchmaking.connectTimeoutMs;
      const fallbackBeatMs =
        fallbackBeatMsOverride ?? APP_CONFIG.matchmaking.fallbackBeatMs;

      // Skip straight to bot when requested or when no backend URL is configured in unit tests
      if (
        skipMatchmaking ||
        (searchTimeoutMsOverride === undefined && wsUrl === null)
      ) {
        launchBotMatch(side);
        return;
      }

      setActiveSearchMs(searchWindowMs);
      setSearchQueueDepth(null);
      setSearchWorkerPid(null);
      setSearchFallbackReason(null);
      setWsConnected(false);

      let settled = false;
      let inMatch = false;
      let currentSearchMs = searchWindowMs;
      let fallbackBeatTimer: number | undefined;
      let connectDeadlineTimer: number | undefined;
      let retryTimer: number | undefined;
      let searchSafetyTimer: number | undefined;
      let pingInterval: number | undefined;

      const clearQueueTimers = () => {
        if (connectDeadlineTimer !== undefined) {
          window.clearTimeout(connectDeadlineTimer);
          connectDeadlineTimer = undefined;
        }
        if (retryTimer !== undefined) {
          window.clearTimeout(retryTimer);
          retryTimer = undefined;
        }
        if (searchSafetyTimer !== undefined) {
          window.clearTimeout(searchSafetyTimer);
          searchSafetyTimer = undefined;
        }
        if (pingInterval !== undefined) {
          window.clearInterval(pingInterval);
          pingInterval = undefined;
        }
      };

      const closeSocketCleanly = (sendCancel: boolean) => {
        if (wsRef.current) {
          const sock = wsRef.current;
          wsRef.current = null;
          sock.onopen = null;
          sock.onmessage = null;
          sock.onerror = null;
          sock.onclose = null;
          try {
            if (sendCancel && sock.readyState === WebSocket.OPEN) {
              sock.send(JSON.stringify({ type: 'CANCEL_SEARCH' }));
            }
            if (sock.readyState === WebSocket.OPEN) {
              sock.close();
            }
          } catch {
            // Ignore close errors
          }
        }
      };

      const triggerBotFallback = (reason: string) => {
        if (settled) return;
        console.warn('[warvel:matchmaking] falling back to bot', {
          side,
          reason,
        });
        settled = true;
        setWsConnected(false);
        setSearchFallbackReason(reason);
        clearQueueTimers();
        closeSocketCleanly(true);
        dispatch({ type: 'SET_SEARCH_STATUS', status: 'fallback_bot' });
        setAnnouncement(`No online rival found (${reason}). Starting bot match.`);
        fallbackBeatTimer = window.setTimeout(() => {
          launchBotMatch(side);
        }, Math.max(fallbackBeatMs, 20));
      };

      // Offline test path when no backend URL is set but searchTimeoutMsOverride is provided
      if (!wsUrl || typeof WebSocket === 'undefined') {
        dispatch({ type: 'START_SEARCHING', status: 'searching' });
        searchSafetyTimer = window.setTimeout(() => {
          triggerBotFallback('No backend URL configured');
        }, searchWindowMs);
        searchCleanupRef.current = () => {
          settled = true;
          clearQueueTimers();
          if (fallbackBeatTimer !== undefined) window.clearTimeout(fallbackBeatTimer);
        };
        return;
      }

      dispatch({ type: 'START_SEARCHING', status: 'connecting' });
      const connectDeadlineAt = Date.now() + connectWindowMs;
      connectDeadlineTimer = window.setTimeout(() => {
        if (!settled) {
          triggerBotFallback('Server wake-up timed out');
        }
      }, connectWindowMs);

      const connectSocket = () => {
        if (settled) return;
        let opened = false;
        let retriedThisAttempt = false;

        const handlePreOpenDropOrClose = (reason: string) => {
          if (settled || inMatch || retriedThisAttempt) return;
          console.warn('[warvel:matchmaking] socket dropped', {
            side,
            reason,
            opened,
          });
          retriedThisAttempt = true;
          setWsConnected(false);
          if (pingInterval !== undefined) {
            window.clearInterval(pingInterval);
            pingInterval = undefined;
          }
          closeSocketCleanly(false);

          if (!opened && Date.now() + 250 < connectDeadlineAt) {
            retryTimer = window.setTimeout(
              connectSocket,
              APP_CONFIG.matchmaking.connectRetryMs
            );
            return;
          }
          triggerBotFallback(opened ? reason : 'Server unreachable');
        };

        try {
          console.info('[warvel:matchmaking] opening socket', { side, wsUrl });
          const ws = new WebSocket(wsUrl);
          wsRef.current = ws;

          ws.onopen = () => {
            opened = true;
            console.info('[warvel:matchmaking] socket open', { side, wsUrl });
            if (connectDeadlineTimer !== undefined) {
              window.clearTimeout(connectDeadlineTimer);
              connectDeadlineTimer = undefined;
            }
            if (retryTimer !== undefined) {
              window.clearTimeout(retryTimer);
              retryTimer = undefined;
            }
            if (settled) return;
            setWsConnected(true);
            pingInterval = window.setInterval(() => {
              if (
                !settled &&
                !inMatch &&
                ws.readyState === WebSocket.OPEN
              ) {
                try {
                  ws.send(JSON.stringify({ type: 'PING' }));
                } catch {
                  // Ignore send failures; onclose handles fallback
                }
              }
            }, APP_CONFIG.matchmaking.wsPingIntervalMs);
          };

          ws.onerror = (event) => {
            console.error('[warvel:matchmaking] socket error', {
              side,
              wsUrl,
              event,
            });
            handlePreOpenDropOrClose('Connection error');
          };

          ws.onclose = (event) => {
            console.warn('[warvel:matchmaking] socket closed', {
              side,
              code: event.code,
              reason: event.reason,
              wasClean: event.wasClean,
            });
            handlePreOpenDropOrClose('Connection closed');
          };

          ws.onmessage = (event) => {
            try {
              const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
              const type = String(msg.type ?? '');

              if (
                type === 'SEARCHING' ||
                type === 'MATCH_FOUND' ||
                type === 'BOT_FALLBACK'
              ) {
                console.info('[warvel:matchmaking] server message', {
                  side,
                  type,
                  queueDepth: msg.queueDepth,
                  workerPid: msg.workerPid,
                  matchId: msg.matchId,
                  reason: msg.reason,
                });
              }

              if (type === 'PING') {
                if (typeof msg.queueDepth === 'number') {
                  setSearchQueueDepth(msg.queueDepth);
                }
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: 'PONG' }));
                }
                return;
              }

              if (type === 'PONG') {
                if (typeof msg.queueDepth === 'number') {
                  setSearchQueueDepth(msg.queueDepth);
                }
                return;
              }

              if (type === 'SEARCHING') {
                const serverMs = Number(msg.queueTimeoutMs ?? 0);
                const resolvedMs =
                  searchTimeoutMsOverride ??
                  (serverMs > 0 ? serverMs : APP_CONFIG.matchmaking.searchTimeoutMs);
                currentSearchMs = resolvedMs;
                setActiveSearchMs(resolvedMs);
                if (typeof msg.queueDepth === 'number') {
                  setSearchQueueDepth(msg.queueDepth);
                }
                if (typeof msg.workerPid === 'number') {
                  setSearchWorkerPid(msg.workerPid);
                }
                dispatch({ type: 'SET_SEARCH_STATUS', status: 'searching' });

                if (searchSafetyTimer === undefined) {
                  const safetyDelay =
                    searchTimeoutMsOverride !== undefined
                      ? resolvedMs
                      : resolvedMs + 4_000;
                  searchSafetyTimer = window.setTimeout(() => {
                    triggerBotFallback(
                      `No rival joined in ${Math.max(1, Math.round(resolvedMs / 1000))}s`
                    );
                  }, safetyDelay);
                }
                return;
              }

              if (type === 'BOT_FALLBACK') {
                const secs = Math.max(1, Math.round(currentSearchMs / 1000));
                triggerBotFallback(
                  msg.reason === 'queue_timeout'
                    ? `No rival joined in ${secs}s`
                    : 'No rival online'
                );
                return;
              }

              if (type === 'MATCH_FOUND') {
                settled = true;
                inMatch = true;
                clearQueueTimers();
                const rSide = (msg.rivalSide as Side) ?? getRivalSide(side);
                setAnnouncement('Online rival found.');
                trackEvent({ name: 'match_started', props: { side } });
                dispatch({
                  type: 'PVP_MATCH_FOUND',
                  rivalSide: rSide,
                  statOrder: (msg.statOrder as StatKey[]) ?? [],
                });
                return;
              }

              if (type === 'QUEUE_FULL') {
                triggerBotFallback('Queue full');
                return;
              }

              if (type === 'DRAFT_PAIR') {
                const rawPair = msg.pair as Array<{ id: string; hint: string }>;
                dispatch({
                  type: 'PVP_DRAFT_PAIR',
                  pairIndex: Number(msg.pairIndex ?? 0),
                  picker: msg.picker === 'you' ? 'you' : 'rival',
                  timeoutMs: Number(msg.timeoutMs ?? 25_000),
                  pair: [
                    maskToDraftCharacter(rawPair[0]),
                    maskToDraftCharacter(rawPair[1]),
                  ],
                });
                return;
              }

              if (type === 'DRAFT_REVEAL') {
                const cards = msg.cards as [Character, Character];
                const yourCard = msg.yourCard as Character;
                setAnnouncement(`You drafted ${yourCard.name}.`);
                dispatch({
                  type: 'PVP_DRAFT_REVEAL',
                  pairIndex: Number(msg.pairIndex ?? 0),
                  picker: msg.picker === 'you' ? 'you' : 'rival',
                  revealMs: Number(msg.revealMs ?? 5_000),
                  cards: [cards[0], cards[1]],
                  pickedCardId: String(msg.pickedCardId ?? ''),
                  yourHand: (msg.yourHand as Character[]) ?? [],
                  rivalCard: msg.rivalCard as Character,
                });
                return;
              }

              if (type === 'RECAP') {
                dispatch({
                  type: 'PVP_RECAP',
                  statOrder: (msg.statOrder as StatKey[]) ?? [],
                  yourHand: (msg.yourHand as Character[]) ?? [],
                  timeoutMs: Number(msg.timeoutMs ?? 15_000),
                });
                return;
              }

              if (type === 'BATTLE_ROUND') {
                dispatch({
                  type: 'PVP_BATTLE_ROUND',
                  roundIndex: Number(msg.roundIndex ?? 0),
                  stat: msg.stat as StatKey,
                  timeoutMs: Number(msg.timeoutMs ?? 30_000),
                  unusedRivalCount: Number(msg.unusedRivalCount ?? 1),
                });
                return;
              }

              if (type === 'RIVAL_LOCKED_IN') {
                dispatch({ type: 'PVP_RIVAL_LOCKED_IN' });
                return;
              }

              if (type === 'ROUND_RESULT') {
                const res = msg.result as RoundResult;
                dispatch({
                  type: 'PVP_ROUND_RESULT',
                  result: res,
                  nextTimeoutMs: Number(msg.nextTimeoutMs ?? 7_000),
                });
                return;
              }

              if (type === 'MATCH_RESULT') {
                dispatch({
                  type: 'PVP_MATCH_RESULT',
                  matchResult: msg.matchResult as MatchResult,
                  roundResults: (msg.roundResults as RoundResult[]) ?? [],
                  mediaRoll: rngRef.current(),
                });
                return;
              }

              if (type === 'RIVAL_BOT_TAKEOVER') {
                setAnnouncement('Rival disconnected. Bot took over.');
                dispatch({ type: 'PVP_RIVAL_BOT_TAKEOVER' });
              }
            } catch {
              // Ignore malformed frames
            }
          };
        } catch {
          handlePreOpenDropOrClose('Connection error');
        }
      };

      connectSocket();

      searchCleanupRef.current = () => {
        settled = true;
        clearQueueTimers();
        if (fallbackBeatTimer !== undefined) window.clearTimeout(fallbackBeatTimer);
      };
    },
    [
      closeActiveWs,
      connectTimeoutMsOverride,
      fallbackBeatMsOverride,
      launchBotMatch,
      searchTimeoutMsOverride,
      skipMatchmaking,
    ]
  );

  const startMatchRef = useRef(startMatchmakingOrBot);
  const closeWsRef = useRef(closeActiveWs);
  const routerRef = useRef(router);
  useEffect(() => {
    startMatchRef.current = startMatchmakingOrBot;
    closeWsRef.current = closeActiveWs;
    routerRef.current = router;
  }, [startMatchmakingOrBot, closeActiveWs, router]);

  // Redirect to / if no stored/voted side; show first-time briefing before matchmaking, or start matchmaking directly
  useEffect(() => {
    if (!mounted) return;
    if (!playerSide) {
      routerRef.current.replace('/');
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        if (!hasSeenHowToPlay()) {
          dispatch({ type: 'SHOW_BRIEFING' });
        } else {
          startMatchRef.current(playerSide);
        }
      }
    });
    return () => {
      cancelled = true;
      closeWsRef.current();
    };
  }, [mounted, playerSide]);

  const rivalSide: Side =
    state.mode === 'pvp' && state.pvpRivalSide
      ? state.pvpRivalSide
      : playerSide
        ? getRivalSide(playerSide)
        : 'doom';
  const rivalBaseName = rivalSide === 'doom' ? 'Doom' : 'Avengers';
  const rivalName =
    state.mode === 'pvp'
      ? state.pvpBotTakeover
        ? `${rivalBaseName} Bot`
        : `Rival (${rivalBaseName})`
      : rivalBaseName;

  const activeDraftTimeoutMs =
    state.mode === 'pvp' ? state.pvpDraftTimeoutMs : draftPickTimeoutMs;
  const revealDurationMs =
    state.mode === 'pvp'
      ? state.pvpRevealMs
      : draftRevealMs ??
        (slideMsOverride !== undefined ? slideMsOverride : DEFAULT_DRAFT_REVEAL_MS);

  // Local bot-mode player draft pick timeout (Pairs 1 and 3) & PvP visual countdown readout
  useEffect(() => {
    if (
      !playerSide ||
      state.phase !== 'DRAFT' ||
      state.pairs.length === 0 ||
      state.draftRevealing
    ) {
      return;
    }
    const picker =
      state.mode === 'pvp'
        ? state.pvpPicker === 'you'
          ? 'player'
          : 'bot'
        : getDraftPicker(state.pairIndex);
    if (picker !== 'player') return;

    const pair = state.pairs[state.pairIndex];
    if (!pair) return;

    const deadline = Date.now() + activeDraftTimeoutMs;
    const syncId = window.setTimeout(() => {
      setPickSecondsLeft(Math.max(1, Math.ceil(activeDraftTimeoutMs / 1000)));
    }, 0);
    const tickId = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setPickSecondsLeft(remaining);
    }, 200);

    let timeoutId: number | undefined;
    if (state.mode === 'bot') {
      timeoutId = window.setTimeout(() => {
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
      }, activeDraftTimeoutMs);
    }

    return () => {
      window.clearTimeout(syncId);
      window.clearInterval(tickId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playerSide,
    state.mode,
    state.phase,
    state.pairIndex,
    state.pvpPicker,
    state.draftRevealing,
    state.pairs.length,
    activeDraftTimeoutMs,
  ]);

  // PvP battle round countdown readout
  useEffect(() => {
    if (
      state.mode !== 'pvp' ||
      state.phase !== 'BATTLE' ||
      state.currentRoundResult !== null
    ) {
      return;
    }
    const deadline = Date.now() + state.pvpBattleTimeoutMs;
    const syncId = window.setTimeout(() => {
      setBattleSecondsLeft(
        Math.max(1, Math.ceil(state.pvpBattleTimeoutMs / 1000))
      );
    }, 0);
    const tickId = window.setInterval(() => {
      setBattleSecondsLeft(
        Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      );
    }, 200);
    return () => {
      window.clearTimeout(syncId);
      window.clearInterval(tickId);
    };
  }, [
    state.mode,
    state.phase,
    state.roundIndex,
    state.currentRoundResult,
    state.pvpBattleTimeoutMs,
  ]);

  // Handle bot turns during local bot DRAFT (pairs 2 and 4)
  useEffect(() => {
    if (
      state.mode !== 'bot' ||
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
  }, [state.mode, playerSide, state.phase, state.pairIndex, state.pairs.length]);

  // Hold revealed pair briefly in local bot mode before committing to trays
  useEffect(() => {
    if (
      state.mode !== 'bot' ||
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
    state.mode,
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

  const recapSecondsLeft = useCountdownSeconds(
    state.mode === 'pvp' && state.phase === 'RECAP',
    state.pvpRecapTimeoutMs
  );
  const roundResultSecondsLeft = useCountdownSeconds(
    state.mode === 'pvp' &&
      state.phase === 'BATTLE' &&
      state.currentRoundResult !== null,
    state.pvpRoundResultTimeoutMs
  );

  if (!mounted || !playerSide) {
    return null;
  }

  if (
    state.phase !== 'BRIEFING' &&
    state.phase !== 'SEARCHING' &&
    state.pairs.length === 0 &&
    state.playerHand.length === 0
  ) {
    return null;
  }

  const phaseLabel =
    state.phase === 'BRIEFING'
      ? 'How to Play'
      : state.phase === 'SEARCHING'
        ? 'Matchmaking'
        : state.phase === 'DRAFT'
          ? `Draft ${state.pairIndex + 1} of 4`
          : state.phase === 'RECAP'
            ? 'Recap'
            : state.phase === 'BATTLE'
              ? `Round ${state.roundIndex + 1} of 4`
              : 'Result';

  const handleFinishBriefing = () => {
    setSeenHowToPlay(true);
    setAnnouncement('Starting match.');
    startMatchmakingOrBot(playerSide);
  };

  const renderRoundStepper = () => (
    <ol
      className="flex flex-wrap items-center gap-1.5"
      aria-label="Four round stat order"
    >
      {state.statOrder.map((stat, index) => {
        const meta = STAT_META[stat];
        const isCurrent = index === state.roundIndex;
        const isComplete = index < state.roundIndex;
        return (
          <li key={`${stat}-${index}`} className="inline-flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-xs border px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider ${
                isCurrent
                  ? `${meta.pillClass} ring-1 ring-current/25`
                  : isComplete
                    ? 'border-win-green/40 bg-win-green/10 text-win-green'
                    : 'border-line bg-surface-card text-ink-muted'
              }`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              <StatIcon stat={stat} size={12} className={isCurrent ? meta.textClass : ''} />
              {isComplete ? '✓ ' : ''}{meta.short}
            </span>
            {index < state.statOrder.length - 1 && (
              <span className="text-xs text-ink-muted" aria-hidden="true">→</span>
            )}
          </li>
        );
      })}
    </ol>
  );

  const handleCancelSearch = () => {
    closeActiveWs();
    router.replace('/');
  };

  const handlePlayBotNow = () => {
    closeActiveWs();
    setAnnouncement('Starting bot match.');
    launchBotMatch(playerSide);
  };

  const handleLockInDraft = () => {
    if (!state.selectedDraftCardId || state.draftRevealing) return;
    const chosenId = state.selectedDraftCardId;
    trackEvent({
      name: 'draft_pick',
      props: { pair: state.pairIndex + 1, picker: 'player' },
    });

    if (state.mode === 'pvp') {
      wsRef.current?.send(
        JSON.stringify({
          type: 'DRAFT_PICK',
          pairIndex: state.pairIndex,
          cardId: chosenId,
        })
      );
      return;
    }

    const currentPair = state.pairs[state.pairIndex];
    const chosenCard = currentPair.find((c) => c.id === chosenId);
    if (chosenCard) {
      setAnnouncement(`You drafted ${chosenCard.name}.`);
    }
    dispatch({ type: 'PLAYER_REVEAL_PICK', cardId: chosenId });
  };

  const handleContinueReveal = () => {
    if (!state.draftRevealing) return;
    if (state.mode === 'pvp') {
      dispatch({ type: 'PVP_SET_WAITING', waiting: true });
      wsRef.current?.send(JSON.stringify({ type: 'DRAFT_CONTINUE' }));
      return;
    }
    const picker = getDraftPicker(state.pairIndex);
    const chosenId =
      picker === 'player' ? state.selectedDraftCardId : state.botPickedCardId;
    if (!chosenId) return;
    dispatch({ type: 'COMMIT_DRAFT_PICK', cardId: chosenId });
  };

  const handleStartBattle = () => {
    if (state.mode === 'pvp') {
      dispatch({ type: 'PVP_SET_WAITING', waiting: true });
      wsRef.current?.send(JSON.stringify({ type: 'START_BATTLE' }));
      return;
    }
    dispatch({ type: 'START_BATTLE' });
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

    if (state.mode === 'pvp') {
      dispatch({ type: 'PVP_SET_WAITING', waiting: true });
      wsRef.current?.send(
        JSON.stringify({
          type: 'BATTLE_PICK',
          roundIndex: state.roundIndex,
          cardId: playerCard.id,
        })
      );
      trackEvent({
        name: 'battle_round',
        props: { round: state.roundIndex + 1, result: 'draw' },
      });
      return;
    }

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

  const handleNextRound = () => {
    if (state.mode === 'pvp') {
      dispatch({ type: 'PVP_SET_WAITING', waiting: true });
      wsRef.current?.send(JSON.stringify({ type: 'NEXT_ROUND' }));
      return;
    }
    dispatch({ type: 'NEXT_ROUND', mediaRoll: rng() });
  };

  const handlePlayAgain = () => {
    completedTrackedRef.current = false;
    trackEvent({ name: 'play_again' });
    setAnnouncement('Starting new match.');
    startMatchmakingOrBot(playerSide);
  };

  const currentPair = state.pairs[state.pairIndex];
  const currentPicker =
    state.mode === 'pvp'
      ? state.pvpPicker === 'you'
        ? 'player'
        : 'bot'
      : getDraftPicker(state.pairIndex);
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
            onClick={() => closeActiveWs()}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-start gap-1 px-2 font-mono text-sm font-bold text-ink-muted hover:text-ink-light"
            aria-label="Back to home"
          >
            ← <span className="text-xs uppercase">Home</span>
          </Link>
          <div className="flex items-center gap-2 pr-2">
            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              className="inline-flex min-h-[36px] items-center rounded-xs border border-line px-2 font-mono text-xs font-bold uppercase tracking-wider text-ink-muted hover:border-line-strong hover:text-ink-light"
              aria-label="Open how to play guide"
            >
              ? <span className="ml-1 hidden sm:inline">Rules</span>
            </button>
            {state.phase !== 'SEARCHING' && (
              <span
                className={`rounded-xs border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                  state.mode === 'pvp' && !state.pvpBotTakeover
                    ? 'border-win-green/50 bg-win-green/15 text-win-green'
                    : 'border-line-strong bg-surface text-ink-muted'
                }`}
              >
                {state.mode === 'pvp'
                  ? state.pvpBotTakeover
                    ? 'BOT TAKEOVER'
                    : 'LIVE PVP'
                  : 'BOT'}
              </span>
            )}
            <span className="display-text text-xl tracking-tight text-ink-light">
              {phaseLabel}
            </span>
          </div>
        </div>
        <SideBand side={playerSide} compact />
      </header>

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {state.mode === 'pvp' && state.pvpBotTakeover && state.phase !== 'RESULT' && (
        <div className="mb-3 rounded border border-avengers/50 bg-avengers-deep/70 px-3 py-2 font-mono text-xs font-semibold text-avengers">
          Rival disconnected — Bot took over for the remaining turns.
        </div>
      )}

      <main className="flex-1">
        {state.phase === 'BRIEFING' && (
          <HowToPlayCard
            playerSide={playerSide}
            mode="briefing"
            ctaLabel="Understood — Find Match"
            onContinue={handleFinishBriefing}
          />
        )}

        {state.phase === 'SEARCHING' && (
          <SearchMatchScreen
            playerSide={playerSide}
            rivalSide={state.pvpRivalSide}
            status={state.searchStatus}
            wsConnected={wsConnected}
            searchTimeoutMs={activeSearchMs}
            queueDepth={searchQueueDepth}
            workerPid={searchWorkerPid}
            fallbackReason={searchFallbackReason}
            onPlayBotNow={handlePlayBotNow}
            onCancel={handleCancelSearch}
          />
        )}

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
                    style={{ animationDuration: `${activeDraftTimeoutMs}ms` }}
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
                {state.mode === 'pvp' && !state.pvpBotTakeover
                  ? `${rivalName} is picking`
                  : `${rivalName} is thinking`}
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
                disabled={state.pvpWaitingRival}
                onClick={handleContinueReveal}
                className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${
                  state.pvpWaitingRival
                    ? 'cursor-not-allowed border-line bg-surface-elevated text-ink-muted'
                    : sideActionBtnClass
                }`}
              >
                {state.pvpWaitingRival ? 'Waiting for rival...' : 'Continue'}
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
              <div className="mt-3">{renderRoundStepper()}</div>
              {state.mode === 'pvp' && (
                <p
                  className={`mt-3 font-mono text-xs font-bold uppercase tracking-wider ${
                    recapSecondsLeft <= URGENT_SECONDS_THRESHOLD
                      ? 'text-loss-red'
                      : 'text-ink-muted'
                  }`}
                >
                  Battle begins in {recapSecondsLeft}s
                </p>
              )}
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
              disabled={state.pvpWaitingRival}
              onClick={handleStartBattle}
              className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${
                state.pvpWaitingRival
                  ? 'cursor-not-allowed border-line bg-surface-elevated text-ink-muted'
                  : sideActionBtnClass
              }`}
            >
              {state.pvpWaitingRival ? 'Waiting for rival...' : 'Start battle'}
            </button>
          </div>
        )}

        {state.phase === 'BATTLE' && currentRoundStat && (
          <div className="flex flex-col gap-4">
            <div className="theater-panel bg-surface-elevated px-3.5 py-3">
              <div className="flex items-center justify-between gap-3">
                <h1 className="display-text inline-flex items-center gap-2 text-[28px] text-ink-light md:text-[32px]">
                  <StatIcon
                    stat={currentRoundStat}
                    size={25}
                    className={STAT_META[currentRoundStat].textClass}
                  />
                  ROUND {state.roundIndex + 1}:{' '}
                  {STAT_META[currentRoundStat].full.toUpperCase()}
                </h1>
                <div className="mono-num shrink-0 text-right text-sm font-bold text-ink-light">
                  {playerScore} – {botScore}
                </div>
              </div>
              <div className="mt-3">{renderRoundStepper()}</div>
            </div>

            {state.mode === 'pvp' && !state.currentRoundResult && (
              <div className="sticky top-2 z-20 space-y-1.5 rounded border border-line-strong bg-surface/95 px-3 py-2 backdrop-blur-xs">
                <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-ink-light">
                  <span>
                    {state.pvpWaitingRival
                      ? 'Card locked — waiting for rival'
                      : state.pvpRivalLockedIn
                        ? 'Rival locked in — pick your card'
                        : 'Play your card before timer ends'}
                  </span>
                  <span
                    className={`mono-num ${
                      battleSecondsLeft <= URGENT_SECONDS_THRESHOLD
                        ? 'animate-pulse text-loss-red'
                        : 'text-ink-light'
                    }`}
                  >
                    {battleSecondsLeft}s
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-xs border border-line-strong bg-surface-elevated">
                  <div
                    key={`battle-timer-${state.roundIndex}`}
                    className={`timer-line h-full w-full ${
                      playerSide === 'avengers' ? 'bg-avengers' : 'bg-doom'
                    }`}
                    style={{ animationDuration: `${state.pvpBattleTimeoutMs}ms` }}
                  />
                </div>
              </div>
            )}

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

                {state.mode === 'pvp' && (
                  <p
                    className={`font-mono text-xs font-bold uppercase tracking-wider ${
                      roundResultSecondsLeft <= URGENT_SECONDS_THRESHOLD
                        ? 'text-loss-red'
                        : 'text-ink-muted'
                    }`}
                  >
                    {state.roundIndex === 3
                      ? 'Results finalize'
                      : 'Next round begins'}{' '}
                    in {roundResultSecondsLeft}s
                  </p>
                )}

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
                  disabled={state.pvpWaitingRival}
                  onClick={handleNextRound}
                  className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${
                    state.pvpWaitingRival
                      ? 'cursor-not-allowed border-line bg-surface-elevated text-ink-muted'
                      : sideActionBtnClass
                  }`}
                >
                  {state.pvpWaitingRival
                    ? 'Waiting for rival...'
                    : state.roundIndex === 3
                      ? 'See result'
                      : 'Next round'}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="mb-2 font-mono text-xs font-bold uppercase tracking-wider text-ink-muted">
                    {rivalName} remaining (
                    {state.mode === 'pvp'
                      ? state.pvpUnusedRivalCount
                      : unusedBotCards.length}
                    )
                  </h2>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                    {Array.from(
                      {
                        length:
                          state.mode === 'pvp'
                            ? state.pvpUnusedRivalCount
                            : unusedBotCards.length,
                      },
                      (_, idx) => (
                        <Card
                          key={`rival-back-${idx}`}
                          variant="back"
                          backSide={rivalSide}
                        />
                      )
                    )}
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
                          highlightedStat={currentRoundStat}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={state.pvpWaitingRival}
                        onClick={() =>
                          handleResolveBattleRound(unusedPlayerCards[0])
                        }
                        className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${
                          state.pvpWaitingRival
                            ? 'cursor-not-allowed border-line bg-surface-elevated text-ink-muted'
                            : sideActionBtnClass
                        }`}
                      >
                        {state.pvpWaitingRival ? 'Waiting for rival...' : 'Reveal'}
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
                            highlightedStat={currentRoundStat}
                            selected={state.selectedBattleCardId === card.id}
                            dimmed={
                              state.selectedBattleCardId !== null &&
                              state.selectedBattleCardId !== card.id
                            }
                            disabled={state.pvpWaitingRival}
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
                        disabled={
                          !state.selectedBattleCardId || state.pvpWaitingRival
                        }
                        onClick={() => handleResolveBattleRound()}
                        className={`theater-btn w-full max-w-[420px] px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide ${
                          state.selectedBattleCardId && !state.pvpWaitingRival
                            ? sideActionBtnClass
                            : 'cursor-not-allowed border-line bg-surface-elevated text-ink-muted'
                        }`}
                      >
                        {state.pvpWaitingRival
                          ? 'Waiting for rival...'
                          : 'Play card'}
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
                onClick={() => closeActiveWs()}
                className="theater-btn inline-flex w-full items-center justify-center border-line bg-surface px-4 py-3 font-display text-[22px] font-extrabold uppercase tracking-wide text-ink-muted hover:text-ink-light"
              >
                Home
              </Link>
            </div>
          </div>
        )}
      </main>

      {showRulesModal && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/65 p-4 backdrop-blur-sm sm:items-center sm:justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="How to play guide"
        >
          <div className="max-h-[90dvh] w-full max-w-[760px] overflow-y-auto">
            <HowToPlayCard
              playerSide={playerSide}
              mode="modal"
              ctaLabel="Close guide"
              onContinue={() => setShowRulesModal(false)}
            />
          </div>
        </div>
      )}
      <Footer />
    </div>
  );
}
