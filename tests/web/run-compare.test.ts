import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { compareHash, compareRuns, parseCompare } from '../../src/web/run-compare';

const load = (f: string): PageText[] => JSON.parse(readFileSync(`tests/fixtures/ocr/${f}.json`, 'utf8'));
const run = (id: string, a?: ReturnType<typeof analyse>) => ({ id, fileName: `${id}.pdf`, analyses: a ? [a] : [] }) as unknown as RunRecord;
const hdfc = analyse(load('pvt-car-comprehensive-hdfc-ergo'), { gwpSlab: '>10-50k' });

describe('compareRuns', () => {
  it('finds nothing different between a run and itself, and every cited cell shared', () => {
    const c = compareRuns(run('a', hdfc), run('b', hdfc))!;
    expect(c.facts).toEqual([]);
    expect(c.rates).toEqual([]);
    expect(c.cells.every((p) => !p.onlyA.length && !p.onlyB.length)).toBe(true);
    expect(c.cells.some((p) => p.shared.length)).toBe(true);
  });
  it('reports differing facts and cells for a different answer', () => {
    const other = analyse(load('pvt-car-comprehensive-hdfc-ergo'), { gwpSlab: '>50k-1L' });
    const c = compareRuns(run('a', hdfc), run('b', other))!;
    expect(c.facts.map((f) => f.key)).toContain('gwpSlab');
    expect(c.sameFacts).toBeGreaterThan(5);
    expect(c.cells.some((p) => p.onlyA.length || p.onlyB.length)).toBe(true);
  });
  it('is null when a run has no analysis yet', () => {
    expect(compareRuns(run('a', hdfc), run('b'))).toBeNull();
  });
});

describe('compare hash', () => {
  it('round-trips and ignores other routes', () => {
    expect(parseCompare(compareHash('x1', 'y2').slice(1))).toEqual({ a: 'x1', b: 'y2' });
    expect(parseCompare('/compare')).toEqual({ a: '', b: '' });
    expect(parseCompare('/grids?i=godigit')).toBeNull();
    expect(parseCompare('')).toBeNull();
  });
});

describe('compareToCsv', () => {
  it('lists the items and cited cells, quoting file names', async () => {
    const { compareToCsv } = await import('../../src/web/run-compare');
    const other = analyse(load('pvt-car-comprehensive-hdfc-ergo'), { gwpSlab: '>50k-1L' });
    const a = run('=a', hdfc);
    const b = run('b', other);
    const csv = compareToCsv(a, b, compareRuns(a, b)!);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe("Item,'=a.pdf,b.pdf");
    expect(lines.some((l) => l.startsWith('GWP slab'))).toBe(true);
    expect(lines.some((l) => l.endsWith(',both'))).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});

describe('compareMany', () => {
  const reliance = analyse(load('pvt-car-comprehensive-reliance'));
  const other = analyse(load('pvt-car-comprehensive-hdfc-ergo'), { gwpSlab: '>50k-1L' });

  it('builds one column per analysed run and keeps only facts that differ', async () => {
    const { compareMany } = await import('../../src/web/run-compare');
    const m = compareMany([run('a', hdfc), run('b', other), run('c', reliance), run('d')]);
    expect(m.columns.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(m.skipped).toEqual(['d.pdf']);
    expect(m.facts.every((f) => f.values.length === 3)).toBe(true);
    expect(m.facts.map((f) => f.key)).toContain('gwpSlab');
    expect(m.sameFacts).toBeGreaterThanOrEqual(0);
  });
  it('counts cited cells and those only one column cites', async () => {
    const { compareMany } = await import('../../src/web/run-compare');
    const same = compareMany([run('a', hdfc), run('b', hdfc)]);
    expect(same.columns[0].cells.cited).toBeGreaterThan(0);
    expect(same.columns.map((c) => c.cells.unique)).toEqual([0, 0]);
    const diff = compareMany([run('a', hdfc), run('b', other), run('c', reliance)]);
    expect(diff.columns[2].cells.unique).toBe(diff.columns[2].cells.cited);
  });
  it('shows no brokerage for an unresolved policy and exports a CSV with one column each', async () => {
    const { compareMany, matrixToCsv } = await import('../../src/web/run-compare');
    const m = compareMany([run('a', hdfc), run('b', reliance), run('c', other)]);
    expect(m.columns[1].brokerage).not.toBeNull();
    const lines = matrixToCsv(m).trim().split('\r\n');
    expect(lines[0]).toBe('Item,a.pdf,b.pdf,c.pdf');
    expect(lines.find((l) => l.startsWith('Total brokerage'))!.split(',')).toHaveLength(4);
  });
  it('round-trips an ids hash, dedupes and caps at six; a pair keeps the a/b form', async () => {
    const { compareHashFor, parseCompare } = await import('../../src/web/run-compare');
    expect(parseCompare(compareHashFor(['x', 'y', 'z']).slice(1))?.ids).toEqual(['x', 'y', 'z']);
    expect(parseCompare('/compare?ids=a,a,b,,c,d,e,f,g,h')?.ids).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(compareHashFor(['x', 'y'])).toBe('#/compare?a=x&b=y');
  });
});
