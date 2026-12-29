// Deep links from a cited grid cell to its row in the Grid explorer. No grid data here, so the first screen can import it.
import type { Citation, InsurerId } from '../core/types';

/** What a citation says about where its cell is; the explorer turns it into rows once the grids are loaded. */
export interface GridFocus {
  insurer: InsurerId;
  sheet?: string;
  cell?: string;
  table?: string;
  row?: string;
  column?: string;
}

const KEYS = { sheet: 's', cell: 'c', table: 't', row: 'r', column: 'k' } as const;
const INSURER_DIRS: Record<string, InsurerId> = { godigit: 'godigit', 'reliance-indusind': 'reliance', 'hdfc-ergo': 'hdfc-ergo', 'tata-aig': 'tata-aig' };

/** The insurer a citation belongs to, read from its `raters/<insurer>/…` path. */
export function focusOfCitation(c: Citation): GridFocus | null {
  const insurer = INSURER_DIRS[c.file.split('/')[1] ?? ''];
  if (!insurer || !(c.cell || c.table)) return null;
  const f: GridFocus = { insurer };
  for (const k of Object.keys(KEYS) as (keyof typeof KEYS)[]) if (c[k]) f[k] = c[k];
  return f;
}

export const GRIDS_HASH = '/grids';

export function focusToHash(f: GridFocus): string {
  const q = new URLSearchParams({ i: f.insurer });
  for (const [k, p] of Object.entries(KEYS)) { const v = f[k as keyof typeof KEYS]; if (v) q.set(p, v); }
  return `#${GRIDS_HASH}?${q}`;
}

/** Reads `#/grids?i=…` back into a focus; anything else (including a bare `#/grids`) is no focus. */
export function focusFromHash(hash: string): GridFocus | null {
  const [path, qs = ''] = hash.replace(/^#/, '').split(/\?(.*)/s);
  if (decodeURIComponent(path) !== GRIDS_HASH) return null;
  const q = new URLSearchParams(qs);
  const insurer = Object.values(INSURER_DIRS).find((id) => id === q.get('i'));
  if (!insurer) return null;
  const f: GridFocus = { insurer };
  for (const [k, p] of Object.entries(KEYS)) { const v = q.get(p); if (v) f[k as keyof typeof KEYS] = v; }
  return f;
}
