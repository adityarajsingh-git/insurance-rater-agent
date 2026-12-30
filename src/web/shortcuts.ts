// Keyboard shortcuts as pure functions, so the key handling is unit-tested without a browser.
export type ShortcutAction = 'new' | 'search' | 'next' | 'prev' | 'help' | 'home' | 'portfolio' | 'renewals' | 'attention' | 'quality' | 'placement' | 'lookup' | 'grids' | 'compare' | 'backup' | 'reconcile';

export const SHORTCUTS: { keys: string; action: ShortcutAction; label: string }[] = [
  { keys: 'n', action: 'new', label: 'New analysis (choose PDFs)' },
  { keys: '/', action: 'search', label: 'Search history' },
  { keys: 'j', action: 'next', label: 'Open the next analysis in history' },
  { keys: 'k', action: 'prev', label: 'Open the previous analysis in history' },
  { keys: 'g h', action: 'home', label: 'Go to the start screen' },
  { keys: 'g p', action: 'portfolio', label: 'Go to Portfolio' },
  { keys: 'g e', action: 'renewals', label: 'Go to Renewals' },
  { keys: 'g a', action: 'attention', label: 'Go to Needs attention' },
  { keys: 'g q', action: 'quality', label: 'Go to Data quality' },
  { keys: 'g b', action: 'placement', label: 'Go to Placement check' },
  { keys: 'g r', action: 'lookup', label: 'Go to Rate lookup' },
  { keys: 'g g', action: 'grids', label: 'Go to Grids' },
  { keys: 'g c', action: 'compare', label: 'Go to Compare' },
  { keys: 'g k', action: 'backup', label: 'Go to Backup and restore' },
  { keys: 'g y', action: 'reconcile', label: 'Go to Payout reconciliation' },
  { keys: '?', action: 'help', label: 'Show this list' },
];

export interface KeyLike { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; target?: { tagName?: string; isContentEditable?: boolean } | null }

/** True when the key press belongs to a form control or has a modifier, so a shortcut must not fire. */
export function isTyping(e: KeyLike): boolean {
  const tag = e.target?.tagName?.toLowerCase();
  return !!(e.ctrlKey || e.metaKey || e.altKey || e.target?.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select');
}

const SECOND: Record<string, ShortcutAction> = { h: 'home', p: 'portfolio', e: 'renewals', a: 'attention', q: 'quality', b: 'placement', r: 'lookup', g: 'grids', c: 'compare', k: 'backup', y: 'reconcile' };
const FIRST: Record<string, ShortcutAction> = { n: 'new', '/': 'search', j: 'next', k: 'prev', '?': 'help' };

/** Maps a key press to an action. `afterG` is true when the previous key was `g`; the caller expires it after about a second. */
export function actionFor(e: KeyLike, afterG: boolean): ShortcutAction | 'g' | null {
  if (isTyping(e)) return null;
  if (afterG) return SECOND[e.key] ?? null;
  return e.key === 'g' ? 'g' : FIRST[e.key] ?? null;
}

/** The id to open when stepping through history; with nothing open, `next` starts at the top and `prev` at the bottom. */
export function stepId(ids: string[], current: string, delta: 1 | -1): string | null {
  if (!ids.length) return null;
  const at = ids.indexOf(current);
  if (at < 0) return delta === 1 ? ids[0] : ids[ids.length - 1];
  return ids[Math.min(ids.length - 1, Math.max(0, at + delta))];
}
