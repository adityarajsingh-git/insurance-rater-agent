import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { bucketOf, daysBetween, forecastCsv, groupByBucket, renewalForecast, toIcs, toRenewals, type RenewalRow } from '../../src/web/renewals-data';

const NAMES = ['pvt-car-satp-go-digit', 'pvt-car-comprehensive-reliance', 'pvt-car-comprehensive-hdfc-ergo', 'pvt-car-satp-tata-aig'];
const run = (name: string, i: number): RunRecord => {
  const pages: PageText[] = JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8'));
  return { id: `id${i}`, createdAt: '2026-03-01T10:00:00Z', updatedAt: '', fileName: `${name}.pdf`, fileSize: 1, sha256: '', chunkCount: 1, uploadedChunks: [0], status: 'analysed', pages, overrides: {}, analyses: [analyse(pages)], error: null };
};
const runs = NAMES.map(run);

describe('renewal buckets', () => {
  it('counts whole days and buckets them', () => {
    expect(daysBetween('2026-12-30', '2027-01-29')).toBe(30);
    expect(daysBetween('2026-12-30', '2026-12-29')).toBe(-1);
    expect([-1, 0, 30, 31, 60, 61, 90, 91].map(bucketOf)).toEqual(['expired', 'd30', 'd30', 'd60', 'd60', 'd90', 'd90', 'later']);
  });

  it('tracks the sample policies by their end date and sorts them soonest first', () => {
    const { rows, undated } = toRenewals(runs, '2026-12-30');
    expect(rows.length + undated.length).toBe(4);
    expect(rows.map((r) => r.policyEnd)).toEqual([...rows.map((r) => r.policyEnd)].sort());
    for (const r of rows) expect(r.daysLeft).toBe(daysBetween('2026-12-30', r.policyEnd));
    expect(groupByBucket(rows).flatMap((g) => g.rows)).toHaveLength(rows.length);
  });

  it('skips runs without an analysis and lists runs without an end date as undated', () => {
    const noEnd = structuredClone(runs[0]);
    noEnd.analyses[0].facts.policyEnd = { value: null, status: 'missing', evidence: [] };
    const set = toRenewals([{ ...runs[1], analyses: [] }, noEnd], '2026-12-30');
    expect(set.rows).toEqual([]);
    expect(set.undated).toEqual([{ id: 'id0', fileName: `${NAMES[0]}.pdf` }]);
  });

  it('marks a policy renewed when a later one exists for the same registration', () => {
    const old = structuredClone(runs[0]);
    const next = structuredClone(runs[0]);
    next.id = 'next';
    old.analyses[0].facts.registrationNumber = { value: 'DL 9C AB 1234', status: 'found', evidence: [] };
    next.analyses[0].facts.registrationNumber = { value: 'DL9CAB1234', status: 'found', evidence: [] };
    old.analyses[0].facts.policyEnd = { value: '2026-02-01', status: 'found', evidence: [] };
    next.analyses[0].facts.policyEnd = { value: '2027-02-01', status: 'found', evidence: [] };
    const { rows } = toRenewals([old, next], '2026-12-30');
    expect(rows.find((r) => r.id === 'id0')?.renewedBy).toBe('next');
    expect(rows.find((r) => r.id === 'next')?.renewedBy).toBeNull();
  });
});

describe('iCalendar export', () => {
  it('writes one all-day event per row with CRLF lines and an exclusive end date', () => {
    const { rows } = toRenewals(runs, '2026-12-30');
    const ics = toIcs(rows, '20261230T000000Z');
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(rows.length);
    expect(ics).not.toMatch(/[^\r]\n/);
  });
  it('escapes commas and semicolons and rolls DTEND over month ends', () => {
    const r = { ...toRenewals(runs, '2026-12-30').rows[0], fileName: 'a,b;c.pdf', insurer: null, registration: null, vehicle: null, policyEnd: '2026-12-31' };
    const ics = toIcs([r], '20261230T000000Z');
    expect(ics).toContain('SUMMARY:Policy expires: a\\,b\\;c.pdf');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
  });
});

describe('renewal pipeline', () => {
  const row = (id: string, policyEnd: string, brokerage: number | null, renewedBy: string | null = null): RenewalRow => ({
    id, fileName: `${id}.pdf`, insurer: null, registration: null, vehicle: null, policyEnd, daysLeft: 0, bucket: 'd30', renewedBy, brokerage,
  });

  it('adds settled brokerage per end month, counts unsettled ones and skips renewed policies', () => {
    const f = renewalForecast([row('c', '2027-02-10', 50), row('a', '2027-01-05', 100.1), row('b', '2027-01-20', 200.2), row('d', '2027-01-25', null), row('e', '2027-01-26', 999, 'a')]);
    expect(f).toEqual([
      { month: '2027-01', policies: 3, brokerage: 300.3, unsettled: 1 },
      { month: '2027-02', policies: 1, brokerage: 50, unsettled: 0 },
    ]);
    expect(renewalForecast([])).toEqual([]);
  });

  it('exports a CSV with a header row', () => {
    expect(forecastCsv([{ month: '2027-01', policies: 2, brokerage: 300.3, unsettled: 1 }])).toBe('Policy end month,Policies,Settled brokerage,Not settled\r\n2027-01,2,300.3,1\r\n');
  });

  it('carries each sample policy\'s settled brokerage into its row', () => {
    const { rows } = toRenewals(runs, '2026-12-30');
    expect(rows.some((r) => r.brokerage != null)).toBe(true);
    expect(rows.every((r) => r.brokerage == null || r.brokerage >= 0)).toBe(true);
  });
});
