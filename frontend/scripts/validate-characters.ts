import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface RawCharacter {
  id?: unknown;
  name?: unknown;
  side?: unknown;
  team?: unknown;
  strength?: unknown;
  intellect?: unknown;
  speed?: unknown;
  magic?: unknown;
  hint?: unknown;
  placeholder?: unknown;
}

export interface ValidationOptions {
  allowPlaceholder?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

const KEBAB_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STAT_KEYS = ['strength', 'intellect', 'speed', 'magic'] as const;

/**
 * Validates character dataset entries against all section 8 rules.
 */
export function validateCharacters(
  entries: unknown,
  options: ValidationOptions = {}
): ValidationResult {
  const { allowPlaceholder = true } = options;
  const errors: string[] = [];

  if (!Array.isArray(entries)) {
    return { valid: false, errors: ['Dataset must be a JSON array.'] };
  }

  const seenIds = new Set<string>();
  const validStatEntries: Array<{
    id: string;
    side: 'hero' | 'villain';
    stats: [number, number, number, number];
  }> = [];

  let heroCount = 0;
  let villainCount = 0;

  entries.forEach((raw, index) => {
    const item = raw as RawCharacter;
    const label =
      typeof item?.id === 'string' && item.id.length > 0
        ? item.id
        : `entry[${index}]`;

    if (typeof item?.id !== 'string' || !KEBAB_RE.test(item.id)) {
      errors.push(`${label}: id must be a non-empty kebab-case string.`);
    } else if (seenIds.has(item.id)) {
      errors.push(`${label}: duplicate id "${item.id}".`);
    } else {
      seenIds.add(item.id);
    }

    if (typeof item?.name !== 'string' || item.name.trim().length === 0) {
      errors.push(`${label}: name must be a non-empty string.`);
    }

    if (item?.side !== 'hero' && item?.side !== 'villain') {
      errors.push(`${label}: side must be "hero" or "villain".`);
    } else if (item.side === 'hero') {
      heroCount += 1;
    } else {
      villainCount += 1;
    }

    if (
      typeof item?.team !== 'string' ||
      item.team.trim().length === 0 ||
      item.team.length > 14
    ) {
      errors.push(`${label}: team must be a string of 1 to 14 characters.`);
    }

    if (
      typeof item?.hint !== 'string' ||
      item.hint.trim().length === 0 ||
      item.hint.length > 48
    ) {
      errors.push(`${label}: hint must be a string of 1 to 48 characters.`);
    } else if (/\d/.test(item.hint)) {
      errors.push(`${label}: hint must never contain a number.`);
    }

    if (
      item?.placeholder !== undefined &&
      typeof item.placeholder !== 'boolean'
    ) {
      errors.push(`${label}: placeholder must be a boolean if provided.`);
    } else if (!allowPlaceholder && item?.placeholder === true) {
      errors.push(
        `${label}: placeholder=true is not allowed in a production build.`
      );
    }

    const stats: number[] = [];
    let statsValid = true;
    for (const key of STAT_KEYS) {
      const val = item?.[key];
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 1 || val > 10) {
        errors.push(`${label}: ${key} must be an integer from 1 to 10.`);
        statsValid = false;
      } else {
        stats.push(val);
      }
    }

    if (statsValid) {
      const total = stats[0] + stats[1] + stats[2] + stats[3];
      if (total < 20 || total > 24) {
        errors.push(
          `${label}: total stats (${total}) must be between 20 and 24.`
        );
      }

      const sortedDesc = [...stats].sort((a, b) => b - a);
      const highest = sortedDesc[0];
      const secondHighest = sortedDesc[1];
      if (highest < 7 || highest > 10) {
        errors.push(
          `${label}: highest stat (${highest}) must be between 7 and 10.`
        );
      }
      if (highest - secondHighest < 1) {
        errors.push(
          `${label}: highest stat (${highest}) must exceed second highest (${secondHighest}) by at least 1.`
        );
      }

      const lowest = sortedDesc[3];
      const secondLowest = sortedDesc[2];
      if (lowest < 2 || lowest > 5) {
        errors.push(
          `${label}: lowest stat (${lowest}) must be between 2 and 5.`
        );
      }
      if (secondLowest - lowest < 1) {
        errors.push(
          `${label}: lowest stat (${lowest}) must be at least 1 below second lowest (${secondLowest}).`
        );
      }

      if (item.side === 'hero' || item.side === 'villain') {
        validStatEntries.push({
          id: label,
          side: item.side,
          stats: [stats[0], stats[1], stats[2], stats[3]],
        });
      }
    }
  });

  // Rule 4: No card dominates another
  for (let i = 0; i < validStatEntries.length; i += 1) {
    for (let j = i + 1; j < validStatEntries.length; j += 1) {
      const a = validStatEntries[i];
      const b = validStatEntries[j];
      const aBeatsB = a.stats.some((val, idx) => val > b.stats[idx]);
      const bBeatsA = b.stats.some((val, idx) => val > a.stats[idx]);
      if (!aBeatsB) {
        errors.push(
          `Dominance violation: ${b.id} dominates or ties ${a.id} across all stats.`
        );
      }
      if (!bBeatsA) {
        errors.push(
          `Dominance violation: ${a.id} dominates or ties ${b.id} across all stats.`
        );
      }
    }
  }

  // Rule 6: At least 3 heroes and 3 villains (and at least 8 total cards for a match)
  if (heroCount < 3) {
    errors.push(`At least 3 heroes must exist (found ${heroCount}).`);
  }
  if (villainCount < 3) {
    errors.push(`At least 3 villains must exist (found ${villainCount}).`);
  }
  if (entries.length < 8) {
    errors.push(`At least 8 characters must exist to deal a match (found ${entries.length}).`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function runCli(): void {
  const args = process.argv.slice(2);
  const isProd = args.includes('--prod');
  const fileArg = args.find((arg) => !arg.startsWith('--'));
  const targetPath = resolve(
    process.cwd(),
    fileArg ?? 'src/data/characters.json'
  );

  let parsed: unknown;
  try {
    const raw = readFileSync(targetPath, 'utf-8');
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`Failed to read ${targetPath}:`, (err as Error).message);
    process.exit(1);
  }

  const result = validateCharacters(parsed, { allowPlaceholder: !isProd });
  if (!result.valid) {
    console.error(
      `Character validation failed (${result.errors.length} issue${result.errors.length === 1 ? '' : 's'}):`
    );
    for (const error of result.errors) {
      console.error(`  - ${error}`);
    }
    process.exit(1);
  }

  console.log(
    `Character validation passed (${Array.isArray(parsed) ? parsed.length : 0} entries, mode=${isProd ? 'production' : 'dev'}).`
  );
}

const isCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
  runCli();
}
