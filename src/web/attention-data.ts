// Pure "needs attention" logic (no React): which runs are waiting on the user, and why.
import type { ClarifyingQuestion } from '../core/types';
import type { RunRecord } from '../server/runs';

export type AttentionKind = 'question' | 'unsupported' | 'failed' | 'awaiting_text' | 'uploading';

export interface AttentionItem {
  id: string;
  fileName: string;
  createdAt: string;
  kind: AttentionKind;
  /** One line saying what is wrong. */
  reason: string;
  /** Open clarifying questions; only set for `question`. */
  questions: ClarifyingQuestion[];
}

export const KIND_ORDER: AttentionKind[] = ['question', 'failed', 'awaiting_text', 'uploading', 'unsupported'];
export const KIND_LABEL: Record<AttentionKind, string> = {
  question: 'Waiting for your answer',
  failed: 'Failed',
  awaiting_text: 'Not analysed yet',
  uploading: 'Upload cut short',
  unsupported: 'Not supported',
};

/** Null when the run needs nothing from the user. */
export function attentionOf(run: RunRecord): AttentionItem | null {
  const base = { id: run.id, fileName: run.fileName, createdAt: run.createdAt, questions: [] as ClarifyingQuestion[] };
  if (run.status === 'failed') return { ...base, kind: 'failed', reason: run.error ?? 'The analysis failed.' };
  if (run.status === 'awaiting_text') return { ...base, kind: 'awaiting_text', reason: 'The policy text was read but not analysed yet.' };
  if (run.status === 'uploading') return { ...base, kind: 'uploading', reason: `${run.uploadedChunks.length} of ${run.chunkCount} parts uploaded; choose the file again to finish.` };
  const r = run.analyses.at(-1)?.result;
  if (r?.status === 'ambiguous') return { ...base, kind: 'question', reason: r.summary, questions: r.questions };
  if (r?.status === 'unsupported') return { ...base, kind: 'unsupported', reason: r.summary };
  return null;
}

/** Items to show, grouped by kind in KIND_ORDER, oldest first within a group (the longest-waiting on top). */
export function toAttention(runs: RunRecord[]): AttentionItem[] {
  const items = runs.flatMap((r) => attentionOf(r) ?? []);
  return items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.createdAt.localeCompare(b.createdAt));
}
