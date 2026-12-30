// Backup file format and its parsing (no React), so it can be unit-tested in Node.
import type { RunRecord } from '../server/runs';

export const BACKUP_FORMAT = 'insurance-rater-backup';
export const IMPORT_BATCH = 10; // the API takes at most 20 runs per request; page text makes them big

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: 1;
  exportedAt: string;
  runs: RunRecord[];
  /** Optional PDF bytes per run id, base64. Present only when the backup was made with "Include PDF files". */
  pdfs?: Record<string, string>;
}

// ponytail: base64 inside the one JSON file doubles memory (about 1.4x the PDF size); split into a zip or per-run files if backups pass a few hundred MB.
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const bin = atob(text);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Runs of a backup whose PDF is in the file and whose id was just restored (so the store lacks its chunks). */
export const pdfsToRestore = (file: BackupFile, restored: string[]): { id: string; sha256: string; data: string }[] =>
  file.runs.flatMap((r) => (restored.includes(r.id) && file.pdfs?.[r.id] ? [{ id: r.id, sha256: r.sha256, data: file.pdfs[r.id] }] : []));

/** Every run's record (facts, page text, answers, revisions, notes). The PDF files themselves are not included. */
export const buildBackup = (runs: RunRecord[], now = new Date(), pdfs?: Record<string, string>): BackupFile => ({
  format: BACKUP_FORMAT, version: 1, exportedAt: now.toISOString(), runs, ...(pdfs && Object.keys(pdfs).length ? { pdfs } : {}),
});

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
  if (d.pdfs !== undefined && (!d.pdfs || typeof d.pdfs !== 'object' || Array.isArray(d.pdfs))) throw new Error('The backup\'s PDF section is damaged.');
  return d as BackupFile;
}

export function batches<T>(items: T[], size = IMPORT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface RestoreSummary {
  imported: number;
  pdfs: number; // PDFs re-attached
  pdfsFailed: { id: string; reason: string }[];
  existing: number;
  invalid: { id: string; reason: string }[];
}

export const emptySummary = (): RestoreSummary => ({ imported: 0, pdfs: 0, pdfsFailed: [], existing: 0, invalid: [] });

export function addToSummary(s: RestoreSummary, r: { imported: string[]; existing: string[]; invalid: { id: string; reason: string }[] }): RestoreSummary {
  return { ...s, imported: s.imported + r.imported.length, existing: s.existing + r.existing.length, invalid: [...s.invalid, ...r.invalid] };
}
