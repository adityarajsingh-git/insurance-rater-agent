import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { guessColumns, parseAmount, parseCsv, reconToCsv, reconTotals, reconcile, toLines } from '../../src/web/reconcile-data';

const NAMES = ['pvt-car-satp-go-digit', 'pvt-car-comprehensive-reliance', 'pvt-car-comprehensive-hdfc-ergo'];
const run = (name: string, i: number, reg: string | null): RunRecord => {
  const pages: PageText[] = JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8'));
  const a = analyse(pages);
  a.facts.registrationNumber = reg ? { value: reg, status: 'found', evidence: [] } : { value: null, status: 'missing', evidence: [] };
  return { id: `id${i}`, createdAt: '2026-03-01T10:00:00Z', updatedAt: '', fileName: `${name}.pdf`, fileSize: 1, sha256: '', chunkCount: 1, uploadedChunks: [0], status: 'analysed', pages: [], overrides: {}, analyses: [a], error: null };
};
const runs = [run(NAMES[0], 0, 'HR26AB1234'), run(NAMES[1], 1, 'DL 3C 9999'), run(NAMES[2], 2, null)];

describe('statement parsing', () => {
  it('reads quoted cells, semicolons and a BOM', () => {
    expect(parseCsv('\uFEFFReg;Amt\r\n"HR 26, X";"1,007.72"\r\n\r\nB;2\r\n')).toEqual([['Reg', 'Amt'], ['HR 26, X', '1,007.72'], ['B', '2']]);
    expect(parseCsv('a,b\n"say ""hi""",2')[1]).toEqual(['say "hi"', '2']);
  });
  it('reads rupee amounts and rejects text', () => {
    expect(parseAmount('₹1,007.72')).toBe(1007.72);
    expect(parseAmount('(250.00)')).toBe(-250);
    expect(parseAmount('n/a')).toBeNull();
    expect(parseAmount('')).toBeNull();
  });
  it('guesses the columns and counts unreadable lines', () => {
    const rows = parseCsv('Sr,Vehicle Reg No,Net Commission\n1,HR26AB1234,1007.72\n2,,5\n3,X,abc');
    expect(guessColumns(rows[0])).toEqual({ reg: 1, amount: 2 });
    const { lines, skipped } = toLines(rows, 1, 2);
    expect(lines).toEqual([{ line: 2, registration: 'HR26AB1234', amount: 1007.72 }]);
    expect(skipped).toBe(2);
  });
});

describe('reconcile', () => {
  const expected = (i: number) => reconcile(runs, [{ line: 2, registration: runs[i].analyses[0].facts.registrationNumber.value ?? '', amount: 0 }]).rows.find((r) => r.id === `id${i}`)!.expected;
  it('classifies match, short, excess, unpaid and unmatched lines', () => {
    const e0 = expected(0)!;
    expect(e0).toBeGreaterThan(0);
    const rec = reconcile(runs, [
      { line: 2, registration: 'hr-26 ab 1234', amount: e0 - 0.4 }, // within the rupee tolerance
      { line: 3, registration: 'MH01ZZ0001', amount: 50 },
    ]);
    expect(rec.rows.find((r) => r.id === 'id0')!.status).toBe('match');
    expect(rec.rows.find((r) => r.id === 'id1')!.status).toBe('unpaid');
    expect(rec.unmatched.map((l) => l.line)).toEqual([3]);
    expect(rec.noRegistration).toBe(1);
    expect(rec.rows.find((r) => r.id === 'id2')).toBeUndefined();

    const short = reconcile(runs, [{ line: 2, registration: 'HR26AB1234', amount: e0 - 100 }]).rows.find((r) => r.id === 'id0')!;
    expect(short).toMatchObject({ id: 'id0', status: 'short', diff: -100 });
    expect(reconcile(runs, [{ line: 2, registration: 'HR26AB1234', amount: e0 + 100 }]).rows.find((r) => r.id === 'id0')!.status).toBe('excess');
  });
  it('sums several lines for one registration and totals the gaps', () => {
    const e0 = expected(0)!;
    const rec = reconcile(runs, [{ line: 2, registration: 'HR26AB1234', amount: e0 - 50 }, { line: 3, registration: 'HR26AB1234', amount: 10 }]);
    const row = rec.rows.find((r) => r.id === 'id0')!;
    expect(row).toMatchObject({ lines: 2, status: 'short', diff: -40 });
    const t = reconTotals(rec.rows);
    expect(t.shortfall).toBe(-40);
    expect(t.missing).toBe(expected(1));
  });
  it('flags a paid policy whose rate is not settled, and keeps the CSV formula-safe', () => {
    const open = structuredClone(runs);
    open[0].analyses[0].result.status = 'ambiguous';
    const rec = reconcile(open, [{ line: 2, registration: 'HR26AB1234', amount: 10 }, { line: 3, registration: '=cmd', amount: 1 }]);
    expect(rec.rows.find((r) => r.id === 'id0')).toMatchObject({ status: 'unsettled', diff: null });
    expect(reconToCsv(rec)).toContain("'=cmd");
  });
});
