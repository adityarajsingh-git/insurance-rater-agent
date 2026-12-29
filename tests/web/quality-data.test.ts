import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { parseRunHash, qualityOf, runPageHash, toQuality } from '../../src/web/quality-data';

const run = (name: string, i: number, tweak: (p: PageText[]) => PageText[] = (p) => p): RunRecord => {
  const pages = tweak(JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8')) as PageText[]);
  return { id: `id${i}`, createdAt: `2026-03-0${i + 1}T10:00:00Z`, updatedAt: '', fileName: `${name}.pdf`, fileSize: 1, sha256: '', chunkCount: 1, uploadedChunks: [0], status: 'analysed', pages, overrides: {}, analyses: [analyse(pages)], error: null };
};

describe('data quality', () => {
  it('flags unread key facts and ignores optional ones', () => {
    const q = qualityOf(run('pvt-car-satp-tata-aig', 0))!;
    const keys = q.issues.map((i) => i.key);
    expect(keys).toContain('cc');
    expect(keys).not.toContain('gwpSlab');
    expect(q.issues.every((i) => i.kind === 'unread')).toBe(true);
  });

  it('lists weak pages weakest first and flags facts read from a low-confidence page', () => {
    const r = run('pvt-car-comprehensive-reliance', 1, (pages) => pages.map((p) => (p.page === 1 ? { ...p, confidence: 40 } : p)));
    const q = qualityOf(r)!;
    expect(q.weakPages[0]).toEqual({ page: 1, confidence: 40 });
    expect(q.issues.some((i) => i.kind === 'weak-page' && i.page === 1)).toBe(true);
  });

  it('totals the report and puts the worst run first', () => {
    const rep = toQuality([run('pvt-car-comprehensive-reliance', 0), run('pvt-car-satp-tata-aig', 1)]);
    expect(rep.scanned).toBe(2);
    expect(rep.runs[0].fileName).toContain('tata-aig');
    expect(rep.issueCount).toBeGreaterThan(0);
  });

  it('is empty for no runs and skips runs without an analysis', () => {
    expect(toQuality([]).scanned).toBe(0);
    expect(qualityOf({ ...run('pvt-car-satp-go-digit', 0), analyses: [] })).toBeNull();
  });

  it('round-trips the run page link', () => {
    expect(parseRunHash(runPageHash('abc', 4).slice(1))).toEqual({ id: 'abc', page: 4 });
    expect(parseRunHash('abc')).toEqual({ id: 'abc' });
    expect(parseRunHash('abc?page=x')).toEqual({ id: 'abc' });
  });
});
