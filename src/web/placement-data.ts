// Pure placement-report logic (no React): per settled policy, what the best other insurer would pay for the same risk.
import { alternativesFor, type Alternative, type QuoteInput } from '../core/placement';
import type { InsurerId } from '../core/types';
import type { RunRecord } from '../server/runs';
import { totalBrokerage } from './format';
import { csvCell } from './portfolio-data';

export interface PlacementRow {
  id: string;
  fileName: string;
  createdAt: string;
  insurer: InsurerId;
  current: number;
  alternatives: Alternative[];
  /** Best settled alternative that pays more than the current brokerage; null when none does. */
  better: Alternative | null;
  /** Rupees gained by moving to `better`; 0 when there is no better option. */
  uplift: number;
}

/** Null for runs that are not settled: without a settled current brokerage there is nothing to compare with. */
export type Quotes = Partial<Record<InsurerId, QuoteInput>>;

export function placementOf(run: RunRecord, quotes: Quotes = {}): PlacementRow | null {
  const a = run.analyses.at(-1);
  if (!a || a.result.status !== 'resolved' || !a.facts.insurer.value) return null;
  const current = totalBrokerage(a.result);
  if (current == null) return null;
  const alternatives = alternativesFor(a, quotes);
  const best = alternatives[0];
  const better = best && best.brokerage != null && best.brokerage > current ? best : null;
  return {
    id: run.id, fileName: run.fileName, createdAt: run.createdAt, insurer: a.facts.insurer.value, current, alternatives, better,
    uplift: better ? Math.round((better.brokerage! - current) * 100) / 100 : 0,
  };
}

export interface PlacementReport {
  rows: PlacementRow[]; // biggest uplift first, then those with no better option
  skipped: number; // runs that are not settled
  better: number;
  uplift: number;
  current: number;
}

export function toPlacement(runs: RunRecord[], quotes: Record<string, Quotes> = {}): PlacementReport {
  const rows = runs.flatMap((r) => placementOf(r, quotes[r.id]) ?? []).sort((a, b) => b.uplift - a.uplift || a.createdAt.localeCompare(b.createdAt));
  return {
    rows,
    skipped: runs.length - rows.length,
    better: rows.filter((r) => r.better).length,
    uplift: Math.round(rows.reduce((n, r) => n + r.uplift, 0) * 100) / 100,
    current: Math.round(rows.reduce((n, r) => n + r.current, 0) * 100) / 100,
  };
}

export interface ShiftRow {
  insurer: InsurerId;
  policies: number;
  uplift: number;
  /** Brokerage those policies earn today, so the uplift can be read against it. */
  current: number;
}

/** Where moving business would help: policies with a better option grouped by the insurer that pays more, biggest uplift first. */
export function shiftSummary(rows: PlacementRow[]): ShiftRow[] {
  const by = new Map<InsurerId, ShiftRow>();
  for (const r of rows) {
    if (!r.better) continue;
    const s = by.get(r.better.insurer) ?? { insurer: r.better.insurer, policies: 0, uplift: 0, current: 0 };
    s.policies++;
    s.uplift = Math.round((s.uplift + r.uplift) * 100) / 100;
    s.current = Math.round((s.current + r.current) * 100) / 100;
    by.set(r.better.insurer, s);
  }
  return [...by.values()].sort((a, b) => b.uplift - a.uplift || a.insurer.localeCompare(b.insurer));
}

const HEADER = ['File', 'Current insurer', 'Current brokerage', 'Best other insurer', 'Best other brokerage', 'Uplift', 'Based on quote'];

export function placementCsv(rows: PlacementRow[], name: (id: InsurerId) => string): string {
  const lines = rows.map((r) => [r.fileName, name(r.insurer), r.current, r.better ? name(r.better.insurer) : '', r.better?.brokerage ?? '', r.uplift || '', r.better?.quoted ? 'yes' : ''].map((v) => csvCell(v === '' ? null : v)).join(','));
  return [HEADER.join(','), ...lines].join('\r\n') + '\r\n';
}
