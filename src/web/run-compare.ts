// Pure side-by-side comparison of two different runs (their latest analyses): facts, rates and cited grid cells.
import type { Citation } from '../core/types';
import type { RunRecord } from '../server/runs';
import { factRowsOf } from './format';
import { diffAnalyses, type FactChange, type RateChange } from './revision-diff';

export interface CitedCell {
  key: string;
  citation: Citation;
}

export interface PartCitations {
  part: 'od' | 'tp';
  shared: Citation[];
  onlyA: Citation[];
  onlyB: Citation[];
}

export interface RunComparison {
  facts: FactChange[]; // only facts whose value differs
  sameFacts: number;
  rates: RateChange[];
  statusA: string;
  statusB: string;
  brokerageA: number | null;
  brokerageB: number | null;
  cells: PartCitations[];
  sameInsurer: boolean;
}

export const citationKey = (c: Citation) => [c.file, c.sheet, c.cell, c.table, c.row, c.column].map((x) => x ?? '').join('|');

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Null while either run has no analysis yet. */
export function compareRuns(a: RunRecord, b: RunRecord): RunComparison | null {
  const x = a.analyses.at(-1);
  const y = b.analyses.at(-1);
  if (!x || !y) return null;
  const d = diffAnalyses(x, y);
  const facts = d.facts.filter((f) => !sameValue(f.before, f.after));
  const cells = (['od', 'tp'] as const).map((part): PartCitations => {
    const ca = x.result[part].citations;
    const cb = y.result[part].citations;
    const kb = new Set(cb.map(citationKey));
    const ka = new Set(ca.map(citationKey));
    return {
      part,
      shared: ca.filter((c) => kb.has(citationKey(c))),
      onlyA: ca.filter((c) => !kb.has(citationKey(c))),
      onlyB: cb.filter((c) => !ka.has(citationKey(c))),
    };
  });
  return {
    facts,
    sameFacts: factRowsOf(x.facts).length - facts.length,
    rates: d.rates,
    statusA: d.statusBefore,
    statusB: d.statusAfter,
    brokerageA: d.brokerageBefore,
    brokerageB: d.brokerageAfter,
    cells,
    sameInsurer: x.result.insurer === y.result.insurer,
  };
}

export const COMPARE = '/compare';

/** `#/compare?a=…&b=…` ; either id may be empty. */
export const compareHash = (a: string, b: string) => `#${COMPARE}?${new URLSearchParams({ a, b })}`;

export function parseCompare(route: string): { a: string; b: string } | null {
  const [path, qs = ''] = route.split(/\?(.*)/s);
  if (path !== COMPARE) return null;
  const q = new URLSearchParams(qs);
  return { a: q.get('a') ?? '', b: q.get('b') ?? '' };
}
