// Pure start-screen summary (no React): the numbers a broker wants before choosing a screen, and progress against a monthly target.
import type { RunRecord } from '../server/runs';
import { toAttention } from './attention-data';
import { monthlyTrend, toRow, type PortfolioRow } from './portfolio-data';
import { toRenewals } from './renewals-data';

export interface Dashboard {
  policies: number;
  /** Settled brokerage over every policy. */
  brokerage: number;
  /** Settled brokerage of policies analysed in `month` (YYYY-MM). */
  month: { month: string; policies: number; brokerage: number };
  needAttention: number;
  /** Open policies ending within 30 days, and open ones already past their end date. */
  renewalsDue: number;
  renewalsExpired: number;
  latest: PortfolioRow[];
}

/** `today` is YYYY-MM-DD so the result is deterministic in tests. */
export function summarise(runs: RunRecord[], today: string): Dashboard {
  const rows = runs.map(toRow);
  const month = today.slice(0, 7);
  const m = monthlyTrend(rows).find((t) => t.month === month);
  const open = toRenewals(runs, today).rows.filter((r) => !r.renewedBy);
  return {
    policies: rows.length,
    brokerage: Math.round(rows.reduce((n, r) => n + (r.brokerage ?? 0), 0) * 100) / 100,
    month: { month, policies: m?.policies ?? 0, brokerage: m?.brokerage ?? 0 },
    needAttention: toAttention(runs).length,
    renewalsDue: open.filter((r) => r.daysLeft >= 0 && r.daysLeft <= 30).length,
    renewalsExpired: open.filter((r) => r.daysLeft < 0).length,
    latest: [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5),
  };
}

/** "₹50,000" or "50000" -> 50000; empty, zero, negative or unreadable -> null. */
export function parseTarget(s: string): number | null {
  const digits = s.replace(/[₹,\s]|rs\.?/gi, '');
  const n = /^\d+(\.\d{1,2})?$/.test(digits) ? Number(digits) : NaN;
  return n > 0 ? n : null;
}

export interface TargetProgress {
  /** Whole percent of the target reached; may exceed 100. */
  percent: number;
  /** Rupees still to earn; 0 once met. */
  remaining: number;
  met: boolean;
}

export function targetProgress(target: number, achieved: number): TargetProgress {
  return { percent: Math.round((achieved / target) * 100), remaining: Math.max(0, Math.round((target - achieved) * 100) / 100), met: achieved >= target };
}

const KEY = 'monthly-target-v1';

export function loadTarget(): number | null {
  try {
    return parseTarget(localStorage.getItem(KEY) ?? '');
  } catch {
    return null;
  }
}

export function saveTarget(n: number | null): void {
  try {
    n == null ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, String(n));
  } catch {
    // Storage blocked: the target still shows for this session.
  }
}
