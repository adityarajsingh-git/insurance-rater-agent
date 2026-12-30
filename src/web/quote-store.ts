// Premiums the user typed from other insurers' quotes, kept per run in this browser (no server round trip).
import type { Quotes } from './placement-data';

const KEY = 'placement-quotes-v1';

export function loadQuotes(): Record<string, Quotes> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function saveQuotes(all: Record<string, Quotes>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: quotes still work for this session.
  }
}
