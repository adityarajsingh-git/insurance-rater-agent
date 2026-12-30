import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { parseTarget, summarise, targetProgress } from '../../src/web/dashboard-data';

const NAMES = ['pvt-car-satp-go-digit', 'pvt-car-comprehensive-reliance', 'pvt-car-comprehensive-hdfc-ergo', 'pvt-car-satp-tata-aig'];
const run = (name: string, i: number, createdAt: string): RunRecord => {
  const pages: PageText[] = JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8'));
  return { id: `id${i}`, createdAt, updatedAt: '', fileName: `${name}.pdf`, fileSize: 1, sha256: '', chunkCount: 1, uploadedChunks: [0], status: 'analysed', pages: [], overrides: {}, analyses: [analyse(pages)], error: null };
};
const runs = [run(NAMES[0], 0, '2026-11-02T10:00:00Z'), run(NAMES[1], 1, '2026-12-05T10:00:00Z'), run(NAMES[2], 2, '2026-12-20T10:00:00Z'), run(NAMES[3], 3, '2026-12-28T10:00:00Z')];

describe('dashboard summary', () => {
  it('splits this month from the total and lists the newest runs first', () => {
    const d = summarise(runs, '2026-12-30');
    expect(d.policies).toBe(4);
    expect(d.month.month).toBe('2026-12');
    expect(d.month.policies).toBe(3);
    expect(d.month.brokerage).toBeLessThanOrEqual(d.brokerage);
    expect(d.brokerage).toBeGreaterThan(d.month.brokerage); // the November policy is settled and outside this month
    expect(d.latest.map((r) => r.id)).toEqual(['id3', 'id2', 'id1', 'id0']);
    expect(d.needAttention).toBe(1); // the HDFC sample asks a question
  });
  it('is empty for no runs and does not count a month with no analyses', () => {
    const d = summarise([], '2026-12-30');
    expect(d).toMatchObject({ policies: 0, brokerage: 0, needAttention: 0, month: { policies: 0, brokerage: 0 }, latest: [] });
  });
});

describe('monthly target', () => {
  it('parses typed amounts and rejects nonsense', () => {
    expect(parseTarget('₹50,000')).toBe(50000);
    expect(parseTarget(' 1200.50 ')).toBe(1200.5);
    for (const bad of ['', '0', '-5', 'abc', '1e5', '12.345']) expect(parseTarget(bad)).toBeNull();
  });
  it('reports progress, what is left and when it is met', () => {
    expect(targetProgress(1000, 250)).toEqual({ percent: 25, remaining: 750, met: false });
    expect(targetProgress(1000, 1000)).toEqual({ percent: 100, remaining: 0, met: true });
    expect(targetProgress(1000, 1500)).toMatchObject({ percent: 150, remaining: 0, met: true });
  });
});
