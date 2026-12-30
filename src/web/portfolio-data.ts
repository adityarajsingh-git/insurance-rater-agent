// Pure portfolio maths and CSV export (no React), so they can be unit-tested in Node.
import type { InsurerId, ResultStatus } from '../core/types';
import type { RunRecord } from '../server/runs';
import { insurerName, policyTypeLabel, totalBrokerage } from './format';

export interface PortfolioRow {
  id: string;
  fileName: string;
  createdAt: string;
  insurer: InsurerId | null;
  policyType: string | null;
  /** Result status once analysed, otherwise the run status (uploading, awaiting_text, failed). */
  status: ResultStatus | RunRecord['status'];
  odRate: number | null;
  odBase: number | null;
  odBrokerage: number | null;
  tpRate: number | null;
  tpBase: number | null;
  tpBrokerage: number | null;
  /** Null while the rate is ambiguous or unsupported: only settled amounts are counted. */
  brokerage: number | null;
  needsAnswer: boolean;
  tags: string[];
  note: string;
}

export function toRow(run: RunRecord): PortfolioRow {
  const a = run.analyses.at(-1);
  const r = a?.result;
  const settled = r?.status === 'resolved';
  const money = (c: { expectedBrokerage: number | null } | undefined) => (settled ? (c?.expectedBrokerage ?? null) : null);
  return {
    id: run.id,
    fileName: run.fileName,
    createdAt: run.createdAt,
    insurer: r?.insurer ?? a?.facts.insurer.value ?? null,
    policyType: a?.facts.policyType.value ?? null,
    status: r?.status ?? run.status,
    odRate: r?.od.ratePercent ?? null,
    odBase: r?.od.premiumBase ?? null,
    odBrokerage: money(r?.od),
    tpRate: r?.tp.ratePercent ?? null,
    tpBase: r?.tp.premiumBase ?? null,
    tpBrokerage: money(r?.tp),
    brokerage: r && settled ? totalBrokerage(r) : null,
    needsAnswer: r?.status === 'ambiguous',
    tags: run.tags ?? [],
    note: run.note ?? '',
  };
}

export interface InsurerTotal {
  insurer: InsurerId | null;
  policies: number;
  brokerage: number;
}

export interface PortfolioTotals {
  policies: number;
  brokerage: number;
  /** Policies whose rate is not settled yet (ambiguous, unsupported, failed or still running). */
  unsettled: number;
  byInsurer: InsurerTotal[];
}

const paise = (n: number) => Math.round(n * 100) / 100;

export function totals(rows: PortfolioRow[]): PortfolioTotals {
  const by = new Map<InsurerId | null, InsurerTotal>();
  let brokerage = 0;
  for (const row of rows) {
    const t = by.get(row.insurer) ?? { insurer: row.insurer, policies: 0, brokerage: 0 };
    t.policies++;
    t.brokerage = paise(t.brokerage + (row.brokerage ?? 0));
    by.set(row.insurer, t);
    brokerage += row.brokerage ?? 0;
  }
  return {
    policies: rows.length,
    brokerage: paise(brokerage),
    unsettled: rows.filter((r) => r.brokerage == null).length,
    byInsurer: [...by.values()].sort((a, b) => b.brokerage - a.brokerage || b.policies - a.policies),
  };
}

export interface TypeTotal {
  policyType: string | null;
  policies: number;
  brokerage: number;
  /** Brokerage as a share of the premium base (OD + TP) of the settled policies, in percent; null with no settled base. */
  effectiveRate: number | null;
}

/** Totals per policy type (package, SATP, SAOD). Only settled policies add to brokerage and to the base the effective rate divides by. */
export function byPolicyType(rows: PortfolioRow[]): TypeTotal[] {
  const by = new Map<string | null, { policies: number; brokerage: number; base: number }>();
  for (const r of rows) {
    const t = by.get(r.policyType) ?? { policies: 0, brokerage: 0, base: 0 };
    t.policies++;
    if (r.brokerage != null) {
      t.brokerage += r.brokerage;
      t.base += (r.odBase ?? 0) + (r.tpBase ?? 0);
    }
    by.set(r.policyType, t);
  }
  return [...by.entries()]
    .map(([policyType, t]) => ({ policyType, policies: t.policies, brokerage: paise(t.brokerage), effectiveRate: t.base ? paise((t.brokerage / t.base) * 100) : null }))
    .sort((a, b) => b.brokerage - a.brokerage || b.policies - a.policies);
}

export interface PortfolioFilter {
  insurer: InsurerId | 'all';
  status: 'all' | 'resolved' | 'needs_answer' | 'other';
  /** Analysed-on day range, inclusive, as YYYY-MM-DD; empty or absent means open-ended. */
  from?: string;
  to?: string;
  policyType?: string | 'all';
  /** Only policies carrying this tag; empty or absent means any. */
  tag?: string;
}

/** The filter as a short sentence for a printed statement header; empty when nothing is filtered. */
export function describeFilter(f: PortfolioFilter): string {
  const parts = [
    f.insurer !== 'all' && insurerName(f.insurer),
    f.policyType && f.policyType !== 'all' && policyTypeLabel(f.policyType as never, 'long'),
    f.status !== 'all' && { resolved: 'resolved only', needs_answer: 'needing an answer', other: 'unsupported or incomplete' }[f.status],
    f.tag && `tagged “${f.tag}”`,
    f.from && `from ${f.from}`,
    f.to && `to ${f.to}`,
  ].filter(Boolean);
  return parts.join(' · ');
}

export interface StatementGroup {
  insurer: InsurerId | null;
  rows: PortfolioRow[];
  brokerage: number;
  unsettled: number;
}

/** Rows grouped per insurer (largest brokerage first), each group oldest policy first, with settled subtotals. */
export function statementGroups(rows: PortfolioRow[]): StatementGroup[] {
  const by = new Map<InsurerId | null, PortfolioRow[]>();
  for (const r of rows) by.set(r.insurer, [...(by.get(r.insurer) ?? []), r]);
  return [...by.entries()]
    .map(([insurer, rs]) => ({
      insurer,
      rows: [...rs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      brokerage: paise(rs.reduce((n, r) => n + (r.brokerage ?? 0), 0)),
      unsettled: rs.filter((r) => r.brokerage == null).length,
    }))
    .sort((a, b) => b.brokerage - a.brokerage || b.rows.length - a.rows.length);
}

export function filterRows(rows: PortfolioRow[], f: PortfolioFilter): PortfolioRow[] {
  return rows.filter(
    (r) =>
      (f.insurer === 'all' || r.insurer === f.insurer) &&
      (f.status === 'all' ||
        (f.status === 'resolved' && r.status === 'resolved') ||
        (f.status === 'needs_answer' && r.needsAnswer) ||
        (f.status === 'other' && r.status !== 'resolved' && !r.needsAnswer)) &&
      (!f.policyType || f.policyType === 'all' || r.policyType === f.policyType) &&
      (!f.tag || r.tags.includes(f.tag)) &&
      (!f.from || r.createdAt.slice(0, 10) >= f.from) &&
      (!f.to || r.createdAt.slice(0, 10) <= f.to),
  );
}

const HEADER = ['File', 'Analysed on', 'Insurer', 'Policy type', 'Status', 'OD rate %', 'OD base', 'OD brokerage', 'TP rate %', 'TP base', 'TP brokerage', 'Total brokerage', 'Tags', 'Note'];

/** One CSV cell, quoted when needed. A leading = + - @ is prefixed with ' so spreadsheets never run a file name as a formula. */
export function csvCell(v: string | number | null): string {
  if (v == null) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: PortfolioRow[]): string {
  const lines = rows.map((r) =>
    [
      r.fileName, r.createdAt.slice(0, 10), insurerName(r.insurer), policyTypeLabel(r.policyType as never), r.status.replace(/_/g, ' '),
      r.odRate, r.odBase, r.odBrokerage, r.tpRate, r.tpBase, r.tpBrokerage, r.brokerage, r.tags.join('; '), r.note,
    ].map(csvCell).join(','),
  );
  return [HEADER.join(','), ...lines].join('\r\n') + '\r\n';
}

/** Runs `fn` over `items` with at most `limit` in flight, keeping input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** Every tag in use across the rows, alphabetical, for the filter menu. */
export const allTags = (rows: PortfolioRow[]): string[] => [...new Set(rows.flatMap((r) => r.tags))].sort();

export interface MonthTotal {
  /** YYYY-MM of the analysed-on date. */
  month: string;
  policies: number;
  brokerage: number;
  byInsurer: { insurer: InsurerId | null; brokerage: number }[];
}

/** Settled brokerage per analysed-on month (oldest first), split by insurer (largest first). Unsettled policies still count as policies. */
export function monthlyTrend(rows: PortfolioRow[]): MonthTotal[] {
  const by = new Map<string, { policies: number; ins: Map<InsurerId | null, number> }>();
  for (const r of rows) {
    const m = r.createdAt.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) continue;
    const t = by.get(m) ?? { policies: 0, ins: new Map() };
    t.policies++;
    t.ins.set(r.insurer, (t.ins.get(r.insurer) ?? 0) + (r.brokerage ?? 0));
    by.set(m, t);
  }
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, t]) => {
      const byInsurer = [...t.ins.entries()].map(([insurer, b]) => ({ insurer, brokerage: paise(b) })).sort((a, b) => b.brokerage - a.brokerage);
      return { month, policies: t.policies, brokerage: paise(byInsurer.reduce((n, i) => n + i.brokerage, 0)), byInsurer };
    });
}

/** "2026-03" as "Mar 2026". */
export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The trend as CSV: one row per month and insurer. */
export function trendToCsv(trend: MonthTotal[]): string {
  const lines = trend.flatMap((t) => t.byInsurer.map((i) => [t.month, insurerName(i.insurer) ?? 'Not identified', i.brokerage].map(csvCell).join(',')));
  return ['Month,Insurer,Expected brokerage', ...lines].join('\r\n') + '\r\n';
}
