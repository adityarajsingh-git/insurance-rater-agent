import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import { alternativesFor } from '../../src/core/placement';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { placementCsv, placementOf, shiftSummary, toPlacement, type PlacementRow } from '../../src/web/placement-data';

const run = (name: string, i: number): RunRecord => {
  const pages: PageText[] = JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8'));
  return { id: `id${i}`, createdAt: `2026-03-0${i + 1}T10:00:00Z`, updatedAt: '', fileName: `${name}.pdf`, fileSize: 1, sha256: '', chunkCount: 1, uploadedChunks: [0], status: 'analysed', pages, overrides: {}, analyses: [analyse(pages)], error: null };
};

describe('placement check', () => {
  const reliance = run('pvt-car-comprehensive-reliance', 0);
  const hdfc = run('pvt-car-comprehensive-hdfc-ergo', 1); // ambiguous until the GWP slab is answered

  it('rates the saved facts at the three other insurers, never the policy\'s own', () => {
    const alts = alternativesFor(reliance.analyses[0]);
    expect(alts.map((a) => a.insurer).sort()).toEqual(['godigit', 'hdfc-ergo', 'tata-aig']);
    // The settled ones come first, ordered by brokerage.
    const money = alts.map((a) => a.brokerage ?? -1);
    expect(money).toEqual([...money].sort((a, b) => b - a));
  });

  it('only reports a better option when it pays strictly more, and totals the uplift', () => {
    const row = placementOf(reliance)!;
    expect(row.current).toBeCloseTo(824.95, 2);
    if (row.better) expect(row.better.brokerage!).toBeGreaterThan(row.current);
    else expect(row.uplift).toBe(0);
    expect(toPlacement([reliance]).uplift).toBe(row.uplift);
  });

  it('leaves out runs that are not settled and counts them', () => {
    expect(placementOf(hdfc)).toBeNull();
    expect(placementOf({ ...reliance, analyses: [] })).toBeNull();
    const rep = toPlacement([reliance, hdfc]);
    expect(rep.rows).toHaveLength(1);
    expect(rep.skipped).toBe(1);
  });

  it('re-rates an insurer with the premiums typed from its quote and marks it as quoted', () => {
    const plain = alternativesFor(reliance.analyses[0]);
    const base = plain.find((a) => a.insurer === 'godigit')!;
    expect(base.quoted).toBe(false);
    const quoted = alternativesFor(reliance.analyses[0], { godigit: { netOd: '1,00,000', netTp: ' ' } }).find((a) => a.insurer === 'godigit')!;
    expect(quoted.quoted).toBe(true);
    if (base.brokerage != null && quoted.brokerage != null) expect(quoted.brokerage).toBeGreaterThan(base.brokerage);
    // Other insurers are untouched by a quote for one.
    expect(alternativesFor(reliance.analyses[0], { godigit: { netOd: '1,00,000' } }).find((a) => a.insurer === 'tata-aig')!.quoted).toBe(false);
    // Blank-only quotes count as no quote.
    expect(alternativesFor(reliance.analyses[0], { godigit: { netOd: '  ' } }).find((a) => a.insurer === 'godigit')!.quoted).toBe(false);
  });

  it('flows quotes per run into the report', () => {
    const rep = toPlacement([reliance], { id0: { 'tata-aig': { netPremium: '50000' } } });
    expect(rep.rows[0].alternatives.find((a) => a.insurer === 'tata-aig')!.quoted).toBe(true);
  });

  it('exports a CSV with a header and one row per policy', () => {
    const csv = placementCsv(toPlacement([reliance]).rows, (id) => id);
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('pvt-car-comprehensive-reliance.pdf,reliance,824.95');
  });

  it('groups policies with a better option by the insurer that would pay more', () => {
    const alt = (insurer: PlacementRow['insurer'], brokerage: number) => ({ insurer, status: 'resolved' as const, odRate: 1, tpRate: 1, brokerage, asks: [], quoted: false });
    const row = (current: number, better: ReturnType<typeof alt> | null): PlacementRow => ({
      id: 'x', fileName: 'x.pdf', createdAt: '', insurer: 'reliance', current, alternatives: [], better, uplift: better ? better.brokerage - current : 0,
    });
    const out = shiftSummary([row(100, alt('godigit', 150)), row(200, alt('godigit', 210)), row(50, alt('tata-aig', 200)), row(80, null)]);
    expect(out).toEqual([
      { insurer: 'tata-aig', policies: 1, uplift: 150, current: 50 },
      { insurer: 'godigit', policies: 2, uplift: 60, current: 300 },
    ]);
    expect(shiftSummary([])).toEqual([]);
  });
});
