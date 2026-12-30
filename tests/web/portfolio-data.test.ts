import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { allTags, csvCell, describeFilter, monthLabel, monthlyTrend, trendToCsv, statementGroups, filterRows, mapLimit, toCsv, toRow, totals } from '../../src/web/portfolio-data';

const SAMPLES = ['pvt-car-satp-go-digit', 'pvt-car-comprehensive-reliance', 'pvt-car-comprehensive-hdfc-ergo', 'pvt-car-satp-tata-aig'];

const run = (name: string, i: number): RunRecord => {
  const pages: PageText[] = JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8'));
  return {
    id: `id${i}`, createdAt: '2026-03-0' + (i + 1) + 'T10:00:00Z', updatedAt: '', fileName: `${name}.pdf`, fileSize: 1, sha256: '', chunkCount: 1,
    uploadedChunks: [0], status: 'analysed', pages, overrides: {}, analyses: [analyse(pages)], error: null,
  };
};
const rows = SAMPLES.map((n, i) => toRow(run(n, i)));

describe('portfolio rows and totals', () => {
  it('uses the settled brokerage of the sample policies', () => {
    expect(rows.map((r) => r.brokerage)).toEqual([1007.72, 824.95, null, 818.52]);
    expect(rows[2]).toMatchObject({ status: 'ambiguous', needsAnswer: true, odBrokerage: null });
  });
  it('totals settled amounts only and counts the unsettled policy', () => {
    const t = totals(rows);
    expect(t).toMatchObject({ policies: 4, brokerage: 2651.19, unsettled: 1 });
    expect(t.byInsurer[0]).toMatchObject({ insurer: 'godigit', brokerage: 1007.72 });
  });
  it('filters by insurer and status', () => {
    expect(filterRows(rows, { insurer: 'hdfc-ergo', status: 'all' })).toHaveLength(1);
    expect(filterRows(rows, { insurer: 'all', status: 'needs_answer' }).map((r) => r.insurer)).toEqual(['hdfc-ergo']);
    expect(filterRows(rows, { insurer: 'all', status: 'resolved' })).toHaveLength(3);
    expect(filterRows(rows, { insurer: 'godigit', status: 'needs_answer' })).toEqual([]);
  });
  it('rows for runs without an analysis carry the run status', () => {
    const r = toRow({ ...run(SAMPLES[0], 0), analyses: [], status: 'awaiting_text' });
    expect(r).toMatchObject({ status: 'awaiting_text', insurer: null, brokerage: null });
    expect(totals([r])).toMatchObject({ brokerage: 0, unsettled: 1 });
  });
});

describe('csv export', () => {
  it('quotes commas, quotes and newlines, and neutralises formula starts', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell(null)).toBe('');
    expect(csvCell(-5)).toBe('-5'); // numbers are never prefixed
  });
  it('writes a header and one line per row', () => {
    const lines = toCsv(rows).trimEnd().split('\r\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatch(/^File,Analysed on,Insurer/);
    expect(lines[1]).toContain('pvt-car-satp-go-digit.pdf,2026-03-01,Go Digit');
    expect(lines[0].endsWith(',Tags,Note')).toBe(true);
    expect(lines[1].endsWith(',1007.72,,')).toBe(true);
    expect(lines[3].endsWith(',,,')).toBe(true); // ambiguous: empty total, tags and note
  });
});

describe('mapLimit', () => {
  it('keeps order and never exceeds the limit', async () => {
    let live = 0;
    let peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      peak = Math.max(peak, ++live);
      await new Promise((r) => setTimeout(r, 5 - (n % 3)));
      live--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBeLessThanOrEqual(3);
  });
  it('handles an empty list', async () => expect(await mapLimit([], 6, async () => 1)).toEqual([]));
});

describe('byPolicyType', () => {
  it('sums settled brokerage per type and the effective rate on settled bases', async () => {
    const { byPolicyType } = await import('../../src/web/portfolio-data');
    const row = (policyType: string, brokerage: number | null, odBase: number | null, tpBase: number | null) =>
      ({ policyType, brokerage, odBase, tpBase }) as never;
    const t = byPolicyType([row('package', 10, 100, 100), row('package', null, 500, 500), row('satp', 5, null, 50)]);
    expect(t[0]).toEqual({ policyType: 'package', policies: 2, brokerage: 10, effectiveRate: 5 });
    expect(t[1]).toEqual({ policyType: 'satp', policies: 1, brokerage: 5, effectiveRate: 10 });
  });
});

describe('date, policy type filters and statement', () => {
  const base = { insurer: 'all', status: 'all' } as const;
  it('filters by an inclusive analysed-on day range', () => {
    expect(filterRows(rows, { ...base, from: '2026-03-02', to: '2026-03-03' }).map((r) => r.id)).toEqual(['id1', 'id2']);
    expect(filterRows(rows, { ...base, from: '2026-03-05' })).toHaveLength(0);
    expect(filterRows(rows, { ...base, from: '', to: '' })).toHaveLength(4);
  });
  it('filters by policy type', () => {
    const satp = filterRows(rows, { ...base, policyType: rows[0].policyType! });
    expect(satp.length).toBeGreaterThan(0);
    expect(satp.every((r) => r.policyType === rows[0].policyType)).toBe(true);
    expect(filterRows(rows, { ...base, policyType: 'all' })).toHaveLength(4);
  });
  it('groups the statement per insurer with settled subtotals and counts unsettled', () => {
    const g = statementGroups(rows);
    expect(g).toHaveLength(4);
    expect(g[0]).toMatchObject({ insurer: 'godigit', brokerage: 1007.72, unsettled: 0 });
    expect(g.find((x) => x.insurer === 'hdfc-ergo')).toMatchObject({ brokerage: 0, unsettled: 1 });
    expect(g.reduce((n, x) => n + x.brokerage, 0)).toBeCloseTo(2651.19, 2);
  });
  it('describes the active filters', () => {
    expect(describeFilter(base)).toBe('');
    expect(describeFilter({ ...base, insurer: 'godigit', from: '2026-03-01' })).toContain('from 2026-03-01');
  });
});

describe('notes in the csv', () => {
  it('adds tags and the note, and neutralises a formula in the note', () => {
    const r = toRow({ ...run(SAMPLES[0], 0), tags: ['fleet', 'renewal call'], note: '=1+1, check' });
    expect(toCsv([r]).split('\r\n')[1].endsWith(`,fleet; renewal call,"'=1+1, check"`)).toBe(true);
  });
});

describe('tag filter', () => {
  it('keeps only tagged rows, lists tags once, and shows in the filter sentence', () => {
    const tagged = [toRow({ ...run(SAMPLES[0], 0), tags: ['fleet'] }), toRow({ ...run(SAMPLES[1], 1), tags: ['fleet', 'vip'] }), toRow(run(SAMPLES[2], 2))];
    const f = { insurer: 'all', status: 'all', tag: 'vip' } as const;
    expect(filterRows(tagged, f)).toHaveLength(1);
    expect(filterRows(tagged, { ...f, tag: 'fleet' })).toHaveLength(2);
    expect(filterRows(tagged, { ...f, tag: '' })).toHaveLength(3);
    expect(allTags(tagged)).toEqual(['fleet', 'vip']);
    expect(describeFilter(f)).toContain('vip');
  });
});

describe('monthly trend', () => {
  it('groups settled brokerage by analysed-on month and insurer', () => {
    const moved = rows.map((r, i) => ({ ...r, createdAt: i < 2 ? '2026-02-10T00:00:00Z' : '2026-03-05T00:00:00Z' }));
    const t = monthlyTrend(moved);
    expect(t.map((m) => [m.month, m.policies, m.brokerage])).toEqual([['2026-02', 2, 1832.67], ['2026-03', 2, 818.52]]);
    expect(t[0].byInsurer.map((i) => i.insurer)).toEqual(['godigit', 'reliance']);
    expect(monthLabel('2026-02')).toBe('Feb 2026');
    expect(trendToCsv(t).split('\r\n')[1]).toBe('2026-02,Go Digit,1007.72');
  });
  it('is empty with no rows and skips unparseable dates', () => {
    expect(monthlyTrend([])).toEqual([]);
    expect(monthlyTrend([{ ...rows[0], createdAt: '' }])).toEqual([]);
  });
});
