import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import type { RunRecord } from '../../src/server/runs';
import { attentionOf, toAttention } from '../../src/web/attention-data';

const run = (name: string, i: number, over: Partial<RunRecord> = {}): RunRecord => {
  const pages: PageText[] = JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8'));
  return { id: `id${i}`, createdAt: `2026-03-0${i + 1}T10:00:00Z`, updatedAt: '', fileName: `${name}.pdf`, fileSize: 1, sha256: '', chunkCount: 3, uploadedChunks: [0], status: 'analysed', pages, overrides: {}, analyses: [analyse(pages)], error: null, ...over };
};

describe('needs attention', () => {
  const hdfc = run('pvt-car-comprehensive-hdfc-ergo', 0);
  const digit = run('pvt-car-satp-go-digit', 1);

  it('ignores settled runs and keeps ambiguous ones with their questions', () => {
    expect(attentionOf(digit)).toBeNull();
    const a = attentionOf(hdfc)!;
    expect(a.kind).toBe('question');
    expect(a.questions.length).toBeGreaterThan(0);
  });

  it('maps run states to kinds and explains them', () => {
    expect(attentionOf(run('pvt-car-satp-go-digit', 2, { status: 'failed', error: 'OCR crashed', analyses: [] }))).toMatchObject({ kind: 'failed', reason: 'OCR crashed' });
    expect(attentionOf(run('pvt-car-satp-go-digit', 2, { status: 'awaiting_text', analyses: [] }))!.kind).toBe('awaiting_text');
    expect(attentionOf(run('pvt-car-satp-go-digit', 2, { status: 'uploading', analyses: [] }))!.reason).toContain('1 of 3');
  });

  it('orders by kind, then oldest first, and drops a run once it is settled', () => {
    const failed = run('pvt-car-satp-go-digit', 3, { status: 'failed', error: null, analyses: [] });
    const hdfc2 = run('pvt-car-comprehensive-hdfc-ergo', 4);
    expect(toAttention([failed, hdfc2, digit, hdfc]).map((i) => i.id)).toEqual(['id0', 'id4', 'id3']);
    expect(toAttention([digit])).toEqual([]);
  });
});
