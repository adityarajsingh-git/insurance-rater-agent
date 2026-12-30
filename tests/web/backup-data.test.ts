import { describe, expect, it } from 'vitest';
import { addToSummary, backupFileName, batches, buildBackup, emptySummary, parseBackup } from '../../src/web/backup-data';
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
    expect(s).toEqual({ imported: 2, existing: 1, invalid: [{ id: 'd', reason: 'x' }] });
  });
});
