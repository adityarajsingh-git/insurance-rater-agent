// Pure placement-report logic (no React): per settled policy, what the best other insurer would pay for the same risk.
import { alternativesFor, type Alternative } from '../core/placement';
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
export function placementOf(run: RunRecord): PlacementRow | null {
  const a = run.analyses.at(-1);
  if (!a || a.result.status !== 'resolved' || !a.facts.insurer.value) return null;
  const current = totalBrokerage(a.result);
  if (current == null) return null;
  const alternatives = alternativesFor(a);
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

export function toPlacement(runs: RunRecord[]): PlacementReport {
  const rows = runs.flatMap((r) => placementOf(r) ?? []).sort((a, b) => b.uplift - a.uplift || a.createdAt.localeCompare(b.createdAt));
  return {
    rows,
    skipped: runs.length - rows.length,
    better: rows.filter((r) => r.better).length,
    uplift: Math.round(rows.reduce((n, r) => n + r.uplift, 0) * 100) / 100,
    current: Math.round(rows.reduce((n, r) => n + r.current, 0) * 100) / 100,
  };
}

const HEADER = ['File', 'Current insurer', 'Current brokerage', 'Best other insurer', 'Best other brokerage', 'Uplift'];

export function placementCsv(rows: PlacementRow[], name: (id: InsurerId) => string): string {
  const lines = rows.map((r) => [r.fileName, name(r.insurer), r.current, r.better ? name(r.better.insurer) : '', r.better?.brokerage ?? '', r.uplift || ''].map((v) => csvCell(v === '' ? null : v)).join(','));
  return [HEADER.join(','), ...lines].join('\r\n') + '\r\n';
}
