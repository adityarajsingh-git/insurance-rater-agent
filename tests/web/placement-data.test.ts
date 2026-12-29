import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import { alternativesFor } from '../../src/core/placement';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { placementCsv, placementOf, toPlacement } from '../../src/web/placement-data';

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

  it('exports a CSV with a header and one row per policy', () => {
    const csv = placementCsv(toPlacement([reliance]).rows, (id) => id);
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('pvt-car-comprehensive-reliance.pdf,reliance,824.95');
  });
});
