import { describe, expect, it } from 'vitest';
import { addToSummary, backupFileName, batches, buildBackup, emptySummary, fromBase64, parseBackup, pdfsToRestore, toBase64 } from '../../src/web/backup-data';
import type { RunRecord } from '../../src/server/runs';

describe('backup file', () => {
  it('round-trips through JSON', () => {
    const now = new Date('2026-03-09T08:00:00Z');
    const file = buildBackup([{ id: 'a' } as RunRecord], now);
    expect(file).toMatchObject({ format: 'insurance-rater-backup', version: 1, exportedAt: '2026-03-09T08:00:00.000Z' });
    expect(parseBackup(JSON.stringify(file)).runs).toHaveLength(1);
    expect(backupFileName(now)).toBe('rater-backup-2026-03-09.json');
  });
  it('explains what is wrong with a file that is not a backup', () => {
    expect(() => parseBackup('not json')).toThrow(/not valid JSON/);
    expect(() => parseBackup('{"runs":[]}')).toThrow(/not a backup made by this app/);
    expect(() => parseBackup('[1]')).toThrow(/not a backup made by this app/);
    expect(() => parseBackup('null')).toThrow(/not a backup made by this app/);
    expect(() => parseBackup('{"format":"insurance-rater-backup","version":2,"runs":[]}')).toThrow(/version 2/);
    expect(() => parseBackup('{"format":"insurance-rater-backup","version":1}')).toThrow(/no list of runs/);
  });
  it('splits runs into batches and adds up results', () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batches([], 2)).toEqual([]);
    const s = addToSummary(addToSummary(emptySummary(), { imported: ['a'], existing: [], invalid: [] }), { imported: ['b'], existing: ['c'], invalid: [{ id: 'd', reason: 'x' }] });
    expect(s).toEqual({ imported: 2, pdfs: 0, pdfsFailed: [], existing: 1, invalid: [{ id: 'd', reason: 'x' }] });
  });
  it('round-trips PDF bytes as base64, including large buffers', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 7) % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
  });
  it('keeps the PDF section only when there is one, and rejects a damaged one', () => {
    expect(buildBackup([], new Date(), {})).not.toHaveProperty('pdfs');
    const file = buildBackup([{ id: 'a', sha256: 'h' } as RunRecord, { id: 'b' } as RunRecord], new Date(), { a: 'QQ==' });
    expect(parseBackup(JSON.stringify(file)).pdfs).toEqual({ a: 'QQ==' });
    expect(() => parseBackup('{"format":"insurance-rater-backup","version":1,"runs":[],"pdfs":[1]}')).toThrow(/PDF section/);
    expect(pdfsToRestore(file, ['a', 'b'])).toEqual([{ id: 'a', sha256: 'h', data: 'QQ==' }]);
    expect(pdfsToRestore(file, ['b'])).toEqual([]); // only freshly restored runs get their PDF back
  });
});
