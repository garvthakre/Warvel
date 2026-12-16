import { APP_CONFIG, type Side } from './config';
import type { PollData } from './components/PollBar';

function resolveApiBaseUrl(): string {
  const raw = APP_CONFIG.apiBaseUrl;
  if (!raw) return '';
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(raw);
      const isLocalConfig =
        parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      const browserHost = window.location.hostname;
      const isBrowserLan =
        Boolean(browserHost) &&
        browserHost !== 'localhost' &&
        browserHost !== '127.0.0.1';

      // Allow phones on the same LAN (e.g. 192.168.29.78:3000) to reach the PC backend (:8000)
      if (isLocalConfig && isBrowserLan) {
        parsed.hostname = browserHost;
        return parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      // Fall back to raw base URL if unparseable
    }
  }
  return raw;
}

function buildApiUrl(path: string): string {
  const base = resolveApiBaseUrl();
  if (!base) return path;
  return `${base}${path}`;
}

function logPollDiagnostic(
  event: string,
  details: Record<string, unknown>
): void {
  // These logs intentionally contain only public endpoint/status data. They are
  // useful in a player's browser DevTools when a cross-origin request fails.
  console.info(`[warvel:poll] ${event}`, details);
}

export function buildMatchWsUrl(side: Side): string | null {
  const base = resolveApiBaseUrl();
  if (!base) return null;
  try {
    const parsed = new URL(base);
    parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    parsed.pathname = '/ws/match';
    parsed.search = `?side=${encodeURIComponent(side)}`;
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function fetchPoll(signal?: AbortSignal): Promise<PollData> {
  const url = buildApiUrl('/api/poll');
  logPollDiagnostic('GET starting', { url });

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    console.error('[warvel:poll] GET network failure', { url, error });
    throw error;
  }

  logPollDiagnostic('GET response', { url, status: res.status, ok: res.ok });
  if (!res.ok) {
    throw new Error(`Poll request failed with ${res.status}`);
  }
  const data = (await res.json()) as Partial<PollData>;
  if (
    typeof data.avengers !== 'number' ||
    typeof data.doom !== 'number'
  ) {
    throw new Error('Malformed poll response');
  }
  return {
    avengers: data.avengers,
    doom: data.doom,
    updatedAt: data.updatedAt,
  };
}

export async function submitVote(side: Side): Promise<PollData> {
  const url = buildApiUrl('/api/vote');
  logPollDiagnostic('POST vote starting', { url, side });

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ side }),
    });
  } catch (error) {
    console.error('[warvel:poll] POST vote network failure', {
      url,
      side,
      error,
    });
    throw error;
  }

  logPollDiagnostic('POST vote response', {
    url,
    side,
    status: res.status,
    ok: res.ok,
  });
  if (!res.ok) {
    throw new Error(`Vote request failed with ${res.status}`);
  }
  const data = (await res.json()) as Partial<PollData>;
  if (
    typeof data.avengers !== 'number' ||
    typeof data.doom !== 'number'
  ) {
    throw new Error('Malformed vote response');
  }
  return {
    avengers: data.avengers,
    doom: data.doom,
    updatedAt: data.updatedAt,
  };
}
