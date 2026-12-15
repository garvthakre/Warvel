import { existsSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';

export type ResultOutcomeKey = 'win' | 'loss' | 'draw';
export type ResultMediaMap = Partial<Record<ResultOutcomeKey, string[]>>;

const ALLOWED_IMAGE_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg', '.avif']);
const ALLOWED_RESULT_EXTS = new Set([
  '.gif',
  '.webp',
  '.png',
  '.jpg',
  '.jpeg',
  '.avif',
  '.mp4',
  '.webm',
]);

const RESULT_FILENAME_CATEGORY: Record<string, ResultOutcomeKey> = {
  'captain america dance gif': 'win',
  'chris evans avengers gif': 'win',
  'infinity war yes gif by moodman': 'win',
  'robert downey jr avengers gif': 'win',
  'angry loki gif': 'loss',
  'doctor doom gif': 'loss',
  'endgame sigh gif': 'loss',
  'blaming spider-man gif': 'draw',
  'civil war trailer gif': 'draw',
};

function classifyResultStem(stem: string): ResultOutcomeKey | null {
  const lower = stem.toLowerCase();
  if (lower in RESULT_FILENAME_CATEGORY) {
    return RESULT_FILENAME_CATEGORY[lower];
  }
  if (lower === 'win' || lower.startsWith('win-') || lower.startsWith('win_')) {
    return 'win';
  }
  if (lower === 'loss' || lower.startsWith('loss-') || lower.startsWith('loss_')) {
    return 'loss';
  }
  if (lower === 'draw' || lower.startsWith('draw-') || lower.startsWith('draw_')) {
    return 'draw';
  }
  return null;
}

/**
 * Scans `public/art/` at request/build time and maps file stems
 * (e.g. `Banner`, `doom`) to `/art/<filename>` URLs.
 */
export function getAvailableArtMap(): Record<string, string> {
  const artDir = join(process.cwd(), 'public', 'art');
  if (!existsSync(artDir)) {
    return {};
  }

  const map: Record<string, string> = {};
  for (const entry of readdirSync(artDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
    const stem = entry.name.slice(0, -ext.length);
    if (!(stem in map)) {
      map[stem] = `/art/${entry.name}`;
    }
  }
  return map;
}

/**
 * Scans `public/art/results/` (and optional `win/`, `loss/`, `draw/` subfolders)
 * and groups outcome reaction memes/clips by match result.
 */
export function getAvailableResultMediaMap(): ResultMediaMap {
  const resultsDir = join(process.cwd(), 'public', 'art', 'results');
  if (!existsSync(resultsDir)) {
    return {};
  }

  const map: ResultMediaMap = {};
  const pushItem = (key: ResultOutcomeKey, url: string) => {
    map[key] = [...(map[key] ?? []), url];
  };

  for (const entry of readdirSync(resultsDir, { withFileTypes: true })) {
    if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      if (!ALLOWED_RESULT_EXTS.has(ext)) continue;
      const stem = entry.name.slice(0, -ext.length);
      const bucket = classifyResultStem(stem);
      if (bucket) {
        pushItem(bucket, `/art/results/${encodeURIComponent(entry.name)}`);
      }
      continue;
    }

    if (entry.isDirectory()) {
      const folderName = entry.name.toLowerCase();
      if (folderName !== 'win' && folderName !== 'loss' && folderName !== 'draw') {
        continue;
      }
      const subDir = join(resultsDir, entry.name);
      for (const subEntry of readdirSync(subDir, { withFileTypes: true })) {
        if (!subEntry.isFile()) continue;
        const ext = extname(subEntry.name).toLowerCase();
        if (!ALLOWED_RESULT_EXTS.has(ext)) continue;
        pushItem(
          folderName,
          `/art/results/${entry.name}/${encodeURIComponent(subEntry.name)}`
        );
      }
    }
  }

  return map;
}
