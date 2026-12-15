import type { Side } from './config';

const SIDE_KEY = 'doomsday_draft_side';
const VOTED_SIDE_KEY = 'doomsday_draft_voted_side';

function isValidSide(value: string | null): value is Side {
  return value === 'avengers' || value === 'doom';
}

export function getStoredSide(): Side | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(SIDE_KEY);
    return isValidSide(val) ? val : null;
  } catch {
    return null;
  }
}

export function setStoredSide(side: Side): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIDE_KEY, side);
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function getVotedSide(): Side | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(VOTED_SIDE_KEY);
    return isValidSide(val) ? val : null;
  } catch {
    return null;
  }
}

export function setVotedSide(side: Side): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOTED_SIDE_KEY, side);
  } catch {
    // Ignore storage quota / private mode failures
  }
}
