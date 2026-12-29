// Pure side-by-side comparison of two different runs (their latest analyses): facts, rates and cited grid cells.
import type { Citation } from '../core/types';
import type { RunRecord } from '../server/runs';
import { FACT_LABELS, factRowsOf, fmtValue, rateDisplay } from './format';
import { csvCell } from './portfolio-data';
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

/** The comparison as a CSV: Item, first run, second run; then the cited cells with which run cites them. */
export function compareToCsv(a: RunRecord, b: RunRecord, c: RunComparison): string {
  const x = a.analyses.at(-1)!.result;
  const y = b.analyses.at(-1)!.result;
  const money = (n: number | null) => (n == null ? '' : n.toFixed(2));
  const rows: (string | number | null)[][] = [
    ['Item', a.fileName, b.fileName],
    ['Status', c.statusA, c.statusB],
    ['OD rate', rateDisplay(x.od), rateDisplay(y.od)],
    ['TP rate', rateDisplay(x.tp), rateDisplay(y.tp)],
    ['Total brokerage', money(c.brokerageA), money(c.brokerageB)],
    ...c.facts.map((f) => [FACT_LABELS[f.key], fmtValue(f.before, f.key), fmtValue(f.after, f.key)]),
    [],
    ['Cited cell', 'Part', 'Cited by'],
    ...c.cells.flatMap((p) => [
      ...p.shared.map((q) => [citationKey(q).replace(/\|+$/, ''), p.part.toUpperCase(), 'both']),
      ...p.onlyA.map((q) => [citationKey(q).replace(/\|+$/, ''), p.part.toUpperCase(), a.fileName]),
      ...p.onlyB.map((q) => [citationKey(q).replace(/\|+$/, ''), p.part.toUpperCase(), b.fileName]),
    ]),
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
