// Pure renewal-tracker logic (no React): bucket analysed policies by their policy end date and write an iCalendar file.
import type { InsurerId } from '../core/types';
import type { RunRecord } from '../server/runs';
import { insurerName, totalBrokerage } from './format';
import { csvCell } from './portfolio-data';

export type Bucket = 'expired' | 'd30' | 'd60' | 'd90' | 'later';
export const BUCKETS: { id: Bucket; label: string }[] = [
  { id: 'expired', label: 'Expired' },
  { id: 'd30', label: 'Within 30 days' },
  { id: 'd60', label: '31–60 days' },
  { id: 'd90', label: '61–90 days' },
  { id: 'later', label: 'Later than 90 days' },
];

export interface RenewalRow {
  id: string;
  fileName: string;
  insurer: InsurerId | null;
  registration: string | null;
  vehicle: string | null;
  policyEnd: string; // ISO yyyy-mm-dd
  /** Whole days from `today` to the end date; negative once expired. */
  daysLeft: number;
  bucket: Bucket;
  /** A later policy for the same registration number was analysed, so nothing is due. */
  renewedBy: string | null;
  /** Settled expected brokerage of the latest analysis (rupees); null while a question is open or no base was read. */
  brokerage: number | null;
}

export interface RenewalSet {
  rows: RenewalRow[];
  /** Runs whose policy end date could not be read, so they cannot be tracked. */
  undated: { id: string; fileName: string }[];
}

const DAY = 86_400_000;
const utcDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

export function daysBetween(today: string, end: string): number {
  return Math.round((utcDay(end) - utcDay(today)) / DAY);
}

export function bucketOf(days: number): Bucket {
  return days < 0 ? 'expired' : days <= 30 ? 'd30' : days <= 60 ? 'd60' : days <= 90 ? 'd90' : 'later';
}

const regKey = (s: string | null) => (s ? s.replace(/[^A-Za-z0-9]/g, '').toUpperCase() : null);

/** `today` is a YYYY-MM-DD day so the result is deterministic in tests. */
export function toRenewals(runs: RunRecord[], today: string): RenewalSet {
  const rows: RenewalRow[] = [];
  const undated: RenewalSet['undated'] = [];
  for (const run of runs) {
    const last = run.analyses.at(-1);
    const f = last?.facts;
    if (!last || !f) continue; // not analysed yet: nothing to track
    const end = f.policyEnd.value;
    if (!end || Number.isNaN(utcDay(end))) {
      undated.push({ id: run.id, fileName: run.fileName });
      continue;
    }
    const days = daysBetween(today, end);
    rows.push({
      id: run.id,
      fileName: run.fileName,
      insurer: f.insurer.value ?? null,
      registration: f.registrationNumber.value ?? null,
      vehicle: [f.make.value, f.model.value].filter(Boolean).join(' ') || null,
      policyEnd: end.slice(0, 10),
      daysLeft: days,
      bucket: bucketOf(days),
      renewedBy: null,
      brokerage: last.result.status === 'resolved' ? totalBrokerage(last.result) : null,
    });
  }
  // A policy is renewed when another run for the same registration number ends later.
  for (const r of rows) {
    const k = regKey(r.registration);
    if (!k) continue;
    const later = rows.find((o) => o.id !== r.id && regKey(o.registration) === k && o.policyEnd > r.policyEnd);
    if (later) r.renewedBy = later.id;
  }
  rows.sort((a, b) => a.policyEnd.localeCompare(b.policyEnd) || a.fileName.localeCompare(b.fileName));
  return { rows, undated };
}

export function groupByBucket(rows: RenewalRow[]): { id: Bucket; label: string; rows: RenewalRow[] }[] {
  return BUCKETS.map((b) => ({ ...b, rows: rows.filter((r) => r.bucket === b.id) })).filter((g) => g.rows.length);
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDay = (iso: string) => iso.replace(/-/g, '');

/** An all-day event on each end date, with a reminder 14 days before. `now` is the DTSTAMP, e.g. 20261230T000000Z. */
// ponytail: lines are not folded at 75 octets; every mainstream calendar reads long lines, add folding if one refuses a file.
export function toIcs(rows: RenewalRow[], now: string): string {
  const events = rows.flatMap((r) => {
    const end = new Date(utcDay(r.policyEnd) + DAY).toISOString().slice(0, 10); // DTEND of an all-day event is exclusive
    const what = [insurerName(r.insurer), r.registration, r.vehicle].filter(Boolean).join(' · ') || r.fileName;
    return [
      'BEGIN:VEVENT',
      `UID:${r.id}@insurance-rater-agent`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${icsDay(r.policyEnd)}`,
      `DTEND;VALUE=DATE:${icsDay(end)}`,
      `SUMMARY:${esc(`Policy expires: ${what}`)}`,
      `DESCRIPTION:${esc(`Source file ${r.fileName}. Renew or re-quote before the end date.`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Policy expires in 14 days', 'TRIGGER:-P14D', 'END:VALARM',
      'END:VEVENT',
    ];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//insurance-rater-agent//renewals//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}

export interface ForecastMonth {
  month: string; // YYYY-MM of the policy end date
  policies: number;
  /** Settled brokerage of the policies ending that month: what a renewal at the same terms would roughly earn again. */
  brokerage: number;
  /** Policies in the month whose brokerage is not settled, so they are not in `brokerage`. */
  unsettled: number;
}

/** Open (not yet renewed) policies grouped by the month they end, earliest first. Expired ones are in their own month, so overdue renewals stay visible. */
export function renewalForecast(rows: RenewalRow[]): ForecastMonth[] {
  const by = new Map<string, ForecastMonth>();
  for (const r of rows) {
    if (r.renewedBy) continue;
    const month = r.policyEnd.slice(0, 7);
    const m = by.get(month) ?? { month, policies: 0, brokerage: 0, unsettled: 0 };
    m.policies++;
    if (r.brokerage == null) m.unsettled++;
    else m.brokerage = Math.round((m.brokerage + r.brokerage) * 100) / 100;
    by.set(month, m);
  }
  return [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function forecastCsv(months: ForecastMonth[]): string {
  const lines = months.map((m) => [m.month, m.policies, m.brokerage, m.unsettled].map((v) => csvCell(v)).join(','));
  return ['Policy end month,Policies,Settled brokerage,Not settled'].concat(lines).join('\r\n') + '\r\n';
}
