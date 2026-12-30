// Backup file format and its parsing (no React), so it can be unit-tested in Node.
import type { RunRecord } from '../server/runs';

export const BACKUP_FORMAT = 'insurance-rater-backup';
export const IMPORT_BATCH = 10; // the API takes at most 20 runs per request; page text makes them big

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: 1;
  exportedAt: string;
  runs: RunRecord[];
}

/** Every run's record (facts, page text, answers, revisions, notes). The PDF files themselves are not included. */
export const buildBackup = (runs: RunRecord[], now = new Date()): BackupFile => ({ format: BACKUP_FORMAT, version: 1, exportedAt: now.toISOString(), runs });

export const backupFileName = (now = new Date()) => `rater-backup-${now.toISOString().slice(0, 10)}.json`;

/** Reads a backup file's text. Throws an Error with a message fit to show the user. */
export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This is not a backup file: it is not valid JSON.');
  }
  const d = data as Partial<BackupFile> | null;
  if (!d || typeof d !== 'object' || d.format !== BACKUP_FORMAT) throw new Error('This is not a backup made by this app.');
  if (d.version !== 1) throw new Error(`This backup is version ${String(d.version)}, which this app cannot read.`);
  if (!Array.isArray(d.runs)) throw new Error('The backup has no list of runs.');
  return d as BackupFile;
}

export function batches<T>(items: T[], size = IMPORT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface RestoreSummary {
  imported: number;
  existing: number;
  invalid: { id: string; reason: string }[];
}

export const emptySummary = (): RestoreSummary => ({ imported: 0, existing: 0, invalid: [] });

export function addToSummary(s: RestoreSummary, r: { imported: string[]; existing: string[]; invalid: { id: string; reason: string }[] }): RestoreSummary {
  return { imported: s.imported + r.imported.length, existing: s.existing + r.existing.length, invalid: [...s.invalid, ...r.invalid] };
}
