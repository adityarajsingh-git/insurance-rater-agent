// Pure side-by-side comparison of two different runs (their latest analyses): facts, rates and cited grid cells.
import type { Citation, FactKey, InsurerId } from '../core/types';
import type { RunRecord } from '../server/runs';
import { FACT_LABELS, factRowsOf, fmtValue, insurerName, rateDisplay, totalBrokerage } from './format';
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

export function parseCompare(route: string): { a: string; b: string; ids?: string[] } | null {
  const [path, qs = ''] = route.split(/\?(.*)/s);
  if (path !== COMPARE) return null;
  const q = new URLSearchParams(qs);
  const ids = q.has('ids') ? [...new Set(q.get('ids')!.split(',').filter(Boolean))].slice(0, MAX_MATRIX) : undefined;
  return { a: q.get('a') ?? '', b: q.get('b') ?? '', ...(ids && { ids }) };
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

// ---- Three or more policies as columns -------------------------------------------------------

export const MAX_MATRIX = 6;

export interface MatrixColumn {
  id: string;
  fileName: string;
  insurer: InsurerId | null;
  status: string;
  od: string;
  tp: string;
  brokerage: number | null;
  /** Distinct grid cells the OD and TP verdicts cite, and how many of them no other column cites. */
  cells: { cited: number; unique: number };
}

export interface RunMatrix {
  columns: MatrixColumn[];
  /** Facts whose value is not identical in every column, one value per column. */
  facts: { key: FactKey; values: unknown[] }[];
  sameFacts: number;
  /** File names of runs without an analysis; they are left out of the columns. */
  skipped: string[];
}

export function compareMany(runs: RunRecord[]): RunMatrix {
  const done = runs.flatMap((r) => (r.analyses.length ? [{ r, a: r.analyses.at(-1)! }] : []));
  const rows = done.map(({ a }) => new Map(factRowsOf(a.facts).map(([k, f]) => [k, f.value])));
  const keys = [...new Set(rows.flatMap((m) => [...m.keys()]))];
  const facts = keys
    .map((key) => ({ key, values: rows.map((m) => m.get(key) ?? null) }))
    .filter((f) => f.values.some((v) => !sameValue(v, f.values[0])));
  const keysOf = (a: (typeof done)[number]['a']) => new Set([...a.result.od.citations, ...a.result.tp.citations].map(citationKey));
  const sets = done.map(({ a }) => keysOf(a));
  return {
    columns: done.map(({ r, a }, i) => ({
      cells: {
        cited: sets[i].size,
        unique: [...sets[i]].filter((k) => sets.every((o, j) => j === i || !o.has(k))).length,
      },
      id: r.id,
      fileName: r.fileName,
      insurer: a.result.insurer,
      status: a.result.status,
      od: rateDisplay(a.result.od),
      tp: rateDisplay(a.result.tp),
      brokerage: a.result.status === 'resolved' ? totalBrokerage(a.result) : null,
    })),
    facts,
    sameFacts: keys.length - facts.length,
    skipped: runs.filter((r) => !r.analyses.length).map((r) => r.fileName),
  };
}

/** `#/compare?ids=a,b,c`; the two-run `a`/`b` form stays for pairs. */
export const compareManyHash = (ids: string[]) => `#${COMPARE}?${new URLSearchParams({ ids: ids.join(',') })}`;

/** Hash for however many policies were picked: a pair keeps the side-by-side view. */
export const compareHashFor = (ids: string[]) => (ids.length === 2 ? compareHash(ids[0], ids[1]) : compareManyHash(ids));

export function matrixToCsv(m: RunMatrix): string {
  const money = (n: number | null) => (n == null ? '' : n.toFixed(2));
  const rows: (string | number | null)[][] = [
    ['Item', ...m.columns.map((c) => c.fileName)],
    ['Insurer', ...m.columns.map((c) => insurerName(c.insurer) ?? '')],
    ['Status', ...m.columns.map((c) => c.status)],
    ['OD rate', ...m.columns.map((c) => c.od)],
    ['TP rate', ...m.columns.map((c) => c.tp)],
    ['Total brokerage', ...m.columns.map((c) => money(c.brokerage))],
    ['Grid cells cited', ...m.columns.map((c) => c.cells.cited)],
    ['Cells no other policy cites', ...m.columns.map((c) => c.cells.unique)],
    ...m.facts.map((f) => [FACT_LABELS[f.key], ...f.values.map((v) => fmtValue(v, f.key))]),
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
