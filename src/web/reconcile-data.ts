// Pure payout-reconciliation logic (no React): read an insurer's commission statement and compare each paid line with the
// brokerage the grid says the policy should earn. Policies are matched on the registration number.
import type { RunRecord } from '../server/runs';
import { insurerName, totalBrokerage } from './format';
import { csvCell } from './portfolio-data';
import type { InsurerId } from '../core/types';

/** Splits CSV text into rows. The delimiter (comma, semicolon or tab) is taken from the header line; quoted cells may hold delimiters and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const head = src.split(/\r?\n/, 1)[0];
  const delim = [',', ';', '\t'].map((d) => [d, head.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') (src[i + 1] === '"' ? ((cell += '"'), i++) : (quoted = false));
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) (row.push(cell), (cell = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** "₹1,234.50", "Rs. 1234", "(250.00)" -> number; anything else -> null. */
export function parseAmount(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const digits = t.replace(/[^0-9.]/g, '');
  const n = Number(digits);
  if (!digits || !Number.isFinite(n)) return null;
  return /^\(.*\)$/.test(t) || t.startsWith('-') ? -n : n;
}

export const regKey = (s: string | null | undefined) => (s ? s.replace(/[^A-Za-z0-9]/g, '').toUpperCase() : '');

/** Guesses which header holds the registration number and which the paid amount; -1 when nothing looks right. */
export function guessColumns(header: string[]): { reg: number; amount: number } {
  const find = (re: RegExp) => header.findIndex((h) => re.test(h));
  return {
    reg: find(/reg|vehicle\s*(no|num)|rc\s*no/i),
    amount: [/commission|brokerage|payout/i, /amount|amt/i].map(find).find((i) => i >= 0) ?? -1,
  };
}

export interface StatementLine {
  line: number; // 1-based row in the file, header counted
  registration: string;
  amount: number;
}

/** Turns the rows after the header into lines; rows with an unreadable amount or no registration are counted in `skipped`. */
export function toLines(rows: string[][], reg: number, amount: number): { lines: StatementLine[]; skipped: number } {
  const lines: StatementLine[] = [];
  let skipped = 0;
  rows.slice(1).forEach((r, i) => {
    const registration = r[reg]?.trim() ?? '';
    const amt = parseAmount(r[amount] ?? '');
    if (!registration || amt == null) skipped++;
    else lines.push({ line: i + 2, registration, amount: amt });
  });
  return { lines, skipped };
}

export type PayoutStatus = 'match' | 'short' | 'excess' | 'unsettled' | 'unpaid';
export const PAYOUT_LABEL: Record<PayoutStatus, string> = {
  match: 'Matches',
  short: 'Paid less',
  excess: 'Paid more',
  unsettled: 'Rate not settled',
  unpaid: 'Not in statement',
};

export interface PayoutRow {
  id: string;
  fileName: string;
  insurer: InsurerId | null;
  registration: string;
  expected: number | null; // settled brokerage of the latest analysis
  paid: number; // sum of the statement lines for this registration
  lines: number;
  diff: number | null; // paid - expected
  status: PayoutStatus;
}

export interface Reconciliation {
  rows: PayoutRow[];
  /** Statement lines whose registration matches none of the analysed policies. */
  unmatched: StatementLine[];
  /** Analysed policies with no registration number, which can never be matched. */
  noRegistration: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * `tolerance` is the rupee difference still counted as a match (payouts are often rounded to whole rupees).
 * When several runs share a registration (a policy and its renewal) the one ending last is used.
 */
export function reconcile(runs: RunRecord[], lines: StatementLine[], tolerance = 1): Reconciliation {
  const latest = new Map<string, { run: RunRecord; end: string }>();
  let noRegistration = 0;
  for (const run of runs) {
    const f = run.analyses.at(-1)?.facts;
    if (!f) continue;
    const key = regKey(f.registrationNumber.value);
    if (!key) {
      noRegistration++;
      continue;
    }
    const end = f.policyEnd.value ?? '';
    const cur = latest.get(key);
    if (!cur || end > cur.end || (end === cur.end && run.createdAt > cur.run.createdAt)) latest.set(key, { run, end });
  }
  const paid = new Map<string, { sum: number; n: number }>();
  const unmatched: StatementLine[] = [];
  for (const l of lines) {
    const key = regKey(l.registration);
    if (!latest.has(key)) {
      unmatched.push(l);
      continue;
    }
    const p = paid.get(key) ?? { sum: 0, n: 0 };
    paid.set(key, { sum: round2(p.sum + l.amount), n: p.n + 1 });
  }
  const rows: PayoutRow[] = [];
  for (const [key, { run }] of latest) {
    const a = run.analyses.at(-1)!;
    const expected = a.result.status === 'resolved' ? totalBrokerage(a.result) : null;
    const p = paid.get(key);
    const amount = p?.sum ?? 0;
    const diff = expected == null || !p ? null : round2(amount - expected);
    const status: PayoutStatus = !p ? 'unpaid' : expected == null ? 'unsettled' : Math.abs(diff!) <= tolerance ? 'match' : diff! < 0 ? 'short' : 'excess';
    // A settled policy that was never paid is a shortfall of its whole brokerage.
    rows.push({ id: run.id, fileName: run.fileName, insurer: a.result.insurer ?? a.facts.insurer.value ?? null, registration: a.facts.registrationNumber.value ?? '', expected, paid: amount, lines: p?.n ?? 0, diff, status });
  }
  const order: Record<PayoutStatus, number> = { short: 0, unpaid: 1, excess: 2, unsettled: 3, match: 4 };
  rows.sort((a, b) => order[a.status] - order[b.status] || (a.diff ?? 0) - (b.diff ?? 0) || a.fileName.localeCompare(b.fileName));
  return { rows, unmatched, noRegistration };
}

export interface ReconTotals {
  expected: number; // settled brokerage of policies that appear in the statement
  paid: number;
  shortfall: number; // sum of negative differences
  excess: number; // sum of positive differences
  missing: number; // expected brokerage of settled policies that were not paid at all
}

export function reconTotals(rows: PayoutRow[]): ReconTotals {
  const t: ReconTotals = { expected: 0, paid: 0, shortfall: 0, excess: 0, missing: 0 };
  for (const r of rows) {
    if (r.status === 'unpaid') t.missing += r.expected ?? 0;
    else {
      t.paid += r.paid;
      t.expected += r.expected ?? 0;
      if (r.diff != null) r.diff < 0 ? (t.shortfall += r.diff) : (t.excess += r.diff);
    }
  }
  return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, round2(v)])) as unknown as ReconTotals;
}

export function reconToCsv(rec: Reconciliation): string {
  const head = 'Policy file,Insurer,Registration,Expected brokerage,Paid,Difference,Status';
  const rows = rec.rows.map((r) => [r.fileName, insurerName(r.insurer), r.registration, r.expected, r.paid, r.diff, PAYOUT_LABEL[r.status]].map(csvCell).join(','));
  const extra = rec.unmatched.map((l) => [`statement line ${l.line}`, '', l.registration, '', l.amount, '', 'Not an analysed policy'].map(csvCell).join(','));
  return [head, ...rows, ...extra].join('\r\n') + '\r\n';
}
