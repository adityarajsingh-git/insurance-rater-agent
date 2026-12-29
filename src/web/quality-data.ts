// Pure data-quality logic (no React): where the OCR was weak and which facts the engine could not read.
import type { InsurerId, PageText } from '../core/types';
import type { RunRecord } from '../server/runs';
import { FACT_LABELS, factRowsOf } from './format';

/** Same threshold the engine uses for its "low OCR confidence" warning. */
export const LOW_OCR = 60;
/** Pages above LOW_OCR but below this are listed as "fair" so a slipping scan is noticed early. */
export const FAIR_OCR = 80;

/** Facts the rate depends on; others (GWP slab, add-on covers, OD premium on stand-alone TP) are often legitimately absent. */
const KEY_FACTS = new Set([
  'policyType', 'make', 'model', 'fuel', 'cc', 'manufactureYear', 'registrationDate', 'registrationNumber', 'rtoCode', 'state',
  'ncbPercent', 'policyStart', 'policyEnd', 'premium.netPremium',
]);

export interface WeakPage { page: number; confidence: number }
export interface FactIssue {
  key: string;
  label: string;
  /** `unread`: missing or ambiguous. `weak-page`: read, but from a page OCR was unsure about. */
  kind: 'unread' | 'weak-page';
  /** Page to open in the PDF: the evidence page, when there is one. */
  page?: number;
  detail: string;
}
export interface QualityRun {
  id: string;
  fileName: string;
  createdAt: string;
  insurer: InsurerId | null;
  ocrPages: number;
  avgConfidence: number | null;
  weakPages: WeakPage[];
  issues: FactIssue[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const confOf = (p: PageText) => p.confidence ?? 100;

export function qualityOf(run: RunRecord): QualityRun | null {
  const analysis = run.analyses.at(-1);
  if (!analysis) return null;
  const ocr = run.pages.filter((p) => p.source === 'ocr');
  const weakPages = ocr.filter((p) => confOf(p) < FAIR_OCR).map((p) => ({ page: p.page, confidence: Math.round(confOf(p)) })).sort((a, b) => a.confidence - b.confidence);
  const low = new Set(ocr.filter((p) => confOf(p) < LOW_OCR).map((p) => p.page));
  const issues: FactIssue[] = [];
  for (const [key, fact] of factRowsOf(analysis.facts)) {
    const label = FACT_LABELS[key];
    if ((fact.status === 'missing' || fact.status === 'ambiguous') && KEY_FACTS.has(key)) {
      issues.push({ key, label, kind: 'unread', page: fact.evidence.find((e) => e.page)?.page, detail: fact.status === 'ambiguous' ? 'Ambiguous: several readings' : 'Not found in the document' });
    } else if (fact.status === 'found' || fact.status === 'derived') {
      const ev = fact.evidence.find((e) => e.page && low.has(e.page));
      if (ev) issues.push({ key, label, kind: 'weak-page', page: ev.page, detail: `Read from page ${ev.page}, where OCR confidence is low` });
    }
  }
  return {
    id: run.id, fileName: run.fileName, createdAt: run.createdAt, insurer: analysis.facts.insurer.value,
    ocrPages: ocr.length, avgConfidence: mean(ocr.map(confOf)), weakPages, issues,
  };
}

export interface QualityReport {
  runs: QualityRun[]; // only those with something to look at, worst first
  scanned: number;
  ocrPages: number;
  lowPages: number;
  issueCount: number;
}

/** Worst first: runs with an unread fact, then by number of issues and the weakest page. */
export function toQuality(records: RunRecord[]): QualityReport {
  const all = records.flatMap((r) => qualityOf(r) ?? []);
  const flagged = all.filter((q) => q.issues.length || q.weakPages.length);
  const rank = (q: QualityRun) => q.issues.filter((i) => i.kind === 'unread').length * 100 + q.issues.length * 10 + (q.weakPages.length ? 100 - q.weakPages[0].confidence : 0) / 10;
  flagged.sort((a, b) => rank(b) - rank(a) || a.createdAt.localeCompare(b.createdAt));
  return {
    runs: flagged,
    scanned: all.length,
    ocrPages: all.reduce((n, q) => n + q.ocrPages, 0),
    lowPages: all.reduce((n, q) => n + q.weakPages.filter((w) => w.confidence < LOW_OCR).length, 0),
    issueCount: all.reduce((n, q) => n + q.issues.length, 0),
  };
}

/** `#<id>?page=3`: the run id and, when present, the PDF page to open. */
export function parseRunHash(hash: string): { id: string; page?: number } {
  const [id, query = ''] = hash.split('?');
  const n = Number(new URLSearchParams(query).get('page'));
  return Number.isInteger(n) && n > 0 ? { id, page: n } : { id };
}
export const runPageHash = (id: string, page: number) => `#${id}?page=${page}`;
