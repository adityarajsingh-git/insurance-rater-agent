import { createHash, randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import { handleApi } from '../../src/server/api';
import { CHUNK_SIZE, type RunRecord } from '../../src/server/runs';
import { MemoryRunStore } from '../../src/server/store';
import { fakeAnalysis } from './fakes';

vi.mock('../../src/core/agent', () => ({ ENGINE_VERSION: 'test', analyse: vi.fn() }));
const mockAnalyse = vi.mocked(analyse);

let store: MemoryRunStore;
beforeEach(() => {
  store = new MemoryRunStore();
  mockAnalyse.mockReset();
});

async function call(method: string, path: string, body?: unknown) {
  const init: RequestInit = { method };
  if (body instanceof Uint8Array) init.body = body as BodyInit;
  else if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
  const res = await handleApi(new Request(`http://localhost${path}`, init), { store, analyse });
  const isJson = res.headers.get('content-type')?.includes('json');
  return { status: res.status, body: isJson ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
}

const PDF = randomBytes(2 * CHUNK_SIZE + 1234); // three chunks, the last one short
const SHA = createHash('sha256').update(PDF).digest('hex');
const chunk = (i: number) => new Uint8Array(PDF.subarray(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
const PAGES: PageText[] = [
  { page: 1, text: 'Policy schedule HR-26', source: 'text-layer' },
  // enhancedText is the contrast-enhanced OCR pass; it must survive the API round trip.
  { page: 2, text: 'scanned', source: 'ocr', confidence: 88, enhancedText: 'scanned UP78FZ1372' },
];

async function createRun(): Promise<RunRecord> {
  const res = await call('POST', '/api/runs', { fileName: 'policy.pdf', fileSize: PDF.length, sha256: SHA, chunkCount: 3 });
  expect(res.status).toBe(201);
  return res.body as RunRecord;
}
async function uploadAll(id: string) {
  for (const i of [2, 0, 1]) expect((await call('PUT', `/api/runs/${id}/pdf/${i}`, chunk(i))).status).toBe(200);
}

describe('API happy path', () => {
  it('health', async () => {
    expect(await call('GET', '/api/health')).toEqual({ status: 200, body: { ok: true } });
  });

  it('create -> out-of-order chunks -> identical bytes -> pages -> answers', async () => {
    const run = await createRun();
    expect(run).toMatchObject({ status: 'uploading', chunkCount: 3, uploadedChunks: [], analyses: [] });

    const after2 = await call('PUT', `/api/runs/${run.id}/pdf/2`, chunk(2));
    expect(after2.body).toMatchObject({ uploadedChunks: [2], status: 'uploading' });
    await call('PUT', `/api/runs/${run.id}/pdf/0`, chunk(0));
    // Re-sending a chunk while uploading is idempotent.
    await call('PUT', `/api/runs/${run.id}/pdf/0`, chunk(0));
    const done = await call('PUT', `/api/runs/${run.id}/pdf/1`, chunk(1));
    expect(done.body).toMatchObject({ uploadedChunks: [0, 1, 2], status: 'awaiting_text' });

    const parts = await Promise.all([0, 1, 2].map((i) => call('GET', `/api/runs/${run.id}/pdf/${i}`)));
    const rebuilt = Buffer.concat(parts.map((p) => p.body as Uint8Array));
    expect(rebuilt.equals(PDF)).toBe(true);
    expect(createHash('sha256').update(rebuilt).digest('hex')).toBe(SHA);

    mockAnalyse.mockReturnValueOnce(fakeAnalysis(null));
    const analysed = await call('POST', `/api/runs/${run.id}/pages`, { pages: PAGES });
    expect(analysed.status).toBe(200);
    expect(analysed.body).toMatchObject({ status: 'analysed', pages: PAGES, error: null });
    expect((analysed.body as RunRecord).analyses).toHaveLength(1);
    expect(mockAnalyse).toHaveBeenLastCalledWith(PAGES, {});

    mockAnalyse.mockReturnValueOnce(fakeAnalysis(17.5, 2.5));
    const answered = await call('POST', `/api/runs/${run.id}/answers`, { overrides: { cc: 1197, fuel: 'petrol' } });
    expect(answered.status).toBe(200);
    expect(mockAnalyse).toHaveBeenLastCalledWith(PAGES, { cc: 1197, fuel: 'petrol' });
    mockAnalyse.mockReturnValueOnce(fakeAnalysis(17.5, 2.5));
    const again = await call('POST', `/api/runs/${run.id}/answers`, { overrides: { fuel: 'diesel' } });
    expect((again.body as RunRecord).overrides).toEqual({ cc: 1197, fuel: 'diesel' });
    expect((again.body as RunRecord).analyses.map((a) => a.result.od.ratePercent)).toEqual([null, 17.5, 17.5]);

    const full = await call('GET', `/api/runs/${run.id}`);
    expect((full.body as RunRecord).analyses).toHaveLength(3);
  });

  it('lists summaries newest first', async () => {
    const a = await createRun();
    await new Promise((r) => setTimeout(r, 5));
    const b = await createRun();
    await uploadAll(b.id);
    mockAnalyse.mockReturnValueOnce(fakeAnalysis(17.5, 2.5));
    await call('POST', `/api/runs/${b.id}/pages`, { pages: PAGES });
    const list = await call('GET', '/api/runs');
    expect(list.body).toMatchObject([
      { id: b.id, status: 'analysed', insurer: 'godigit', resultStatus: 'resolved', odRate: 17.5, tpRate: 2.5 },
      { id: a.id, status: 'uploading', odRate: null },
    ]);
  });

  it('keeps an engine error in the record as failed, and a retry recovers', async () => {
    const run = await createRun();
    await uploadAll(run.id);
    mockAnalyse.mockImplementationOnce(() => {
      throw new Error('grid not found');
    });
    const failed = await call('POST', `/api/runs/${run.id}/pages`, { pages: PAGES });
    expect(failed.status).toBe(200);
    expect(failed.body).toMatchObject({ status: 'failed', error: 'grid not found', analyses: [] });
    mockAnalyse.mockReturnValueOnce(fakeAnalysis(10));
    const retried = await call('POST', `/api/runs/${run.id}/answers`, { overrides: {} });
    expect(retried.body).toMatchObject({ status: 'analysed', error: null });
  });
});

describe('API delete', () => {
  it('removes the run and its PDF chunks, then 404s', async () => {
    const run = await createRun();
    await uploadAll(run.id);
    const other = await createRun();
    const res = await call('DELETE', `/api/runs/${run.id}`);
    expect(res).toEqual({ status: 200, body: { deleted: run.id } });
    expect((await call('GET', `/api/runs/${run.id}`)).status).toBe(404);
    expect((await call('GET', `/api/runs/${run.id}/pdf/0`)).status).toBe(404);
    expect(((await call('GET', '/api/runs')).body as RunRecord[]).map((r) => r.id)).toEqual([other.id]);
    expect((await call('DELETE', `/api/runs/${run.id}`)).status).toBe(404);
  });
});

describe('API validation', () => {
  const create = (over: Record<string, unknown>) =>
    call('POST', '/api/runs', { fileName: 'policy.pdf', fileSize: PDF.length, sha256: SHA, chunkCount: 3, ...over });

  it.each([
    ['non-PDF name', { fileName: 'policy.docx' }, 400],
    ['path in name', { fileName: '../x.pdf' }, 400],
    ['zero size', { fileSize: 0 }, 400],
    ['oversize', { fileSize: 25 * 1024 * 1024 + 1, chunkCount: 11 }, 413],
    ['inconsistent chunkCount', { chunkCount: 2 }, 400],
    ['bad sha256', { sha256: 'xyz' }, 400],
  ])('rejects %s', async (_, over, status) => {
    const res = await create(over);
    expect(res.status).toBe(status);
    expect(res.body).toHaveProperty('error');
  });

  it('rejects malformed JSON and non-object bodies', async () => {
    expect((await call('POST', '/api/runs', '{nope')).status).toBe(400);
    expect((await call('POST', '/api/runs', '[1]')).status).toBe(400);
  });

  it('rejects bad and unknown run ids', async () => {
    expect((await call('GET', '/api/runs/BAD!id')).status).toBe(400);
    expect((await call('GET', '/api/runs/%E0%A4%A')).status).toBe(400);
    expect((await call('GET', '/api/runs/0000000000000')).status).toBe(404);
  });

  it('rejects wrong chunk index, wrong chunk size, and uploads after completion', async () => {
    const run = await createRun();
    expect((await call('PUT', `/api/runs/${run.id}/pdf/3`, chunk(0))).status).toBe(400);
    expect((await call('PUT', `/api/runs/${run.id}/pdf/-1`, chunk(0))).status).toBe(400);
    expect((await call('PUT', `/api/runs/${run.id}/pdf/abc`, chunk(0))).status).toBe(400);
    expect((await call('PUT', `/api/runs/${run.id}/pdf/2`, chunk(0))).status).toBe(400); // last chunk is short
    expect((await call('PUT', `/api/runs/${run.id}/pdf/0`, new Uint8Array(CHUNK_SIZE + 1))).status).toBe(400);
    expect((await call('GET', `/api/runs/${run.id}/pdf/0`)).status).toBe(404); // not uploaded yet
    await uploadAll(run.id);
    expect((await call('PUT', `/api/runs/${run.id}/pdf/0`, chunk(0))).status).toBe(409);
  });

  it('rejects page text before the upload completes, and malformed pages', async () => {
    const run = await createRun();
    expect((await call('POST', `/api/runs/${run.id}/pages`, { pages: PAGES })).status).toBe(409);
    await uploadAll(run.id);
    for (const pages of [[], 'x', [{ page: 0, text: '', source: 'ocr' }], [{ page: 1, text: 1, source: 'ocr' }], [{ page: 1, text: '', source: 'scan' }], [{ page: 1, text: '', source: 'ocr', enhancedText: 7 }], [PAGES[0], PAGES[0]]])
      expect((await call('POST', `/api/runs/${run.id}/pages`, { pages })).status).toBe(400);
    expect(mockAnalyse).not.toHaveBeenCalled();
  });

  it('rejects answers with unknown facts or bad values, and answers before any page text', async () => {
    const run = await createRun();
    expect((await call('POST', `/api/runs/${run.id}/answers`, { overrides: { cc: 1197 } })).status).toBe(409);
    expect((await call('POST', `/api/runs/${run.id}/answers`, { overrides: { colour: 'red' } })).status).toBe(400);
    expect((await call('POST', `/api/runs/${run.id}/answers`, { overrides: { cc: { a: 1 } } })).status).toBe(400);
    expect((await call('POST', `/api/runs/${run.id}/answers`, { overrides: 'x' })).status).toBe(400);
  });

  it('returns 404 for unknown routes and 405 for wrong methods', async () => {
    expect((await call('GET', '/api/nope')).status).toBe(404);
    expect((await call('GET', '/elsewhere')).status).toBe(404);
    expect((await call('DELETE', '/api/runs')).status).toBe(405);
    const run = await createRun();
    expect((await call('GET', `/api/runs/${run.id}/pages`)).status).toBe(405);
  });
});

describe('run notes', () => {
  it('saves a note and normalised tags, and exposes them in the list summary', async () => {
    const run = await createRun();
    const res = await call('PUT', `/api/runs/${run.id}/notes`, { note: '  call back Monday ', tags: [' Fleet ', 'fleet', 'Renewal  call', ''] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ note: 'call back Monday', tags: ['fleet', 'renewal call'] });
    const list = await call('GET', '/api/runs');
    expect(list.body[0]).toMatchObject({ note: 'call back Monday', tags: ['fleet', 'renewal call'] });
  });
  it('rejects bad input and wrong methods', async () => {
    const run = await createRun();
    const put = (b: unknown) => call('PUT', `/api/runs/${run.id}/notes`, b);
    expect((await put({ note: 5, tags: [] })).status).toBe(400);
    expect((await put({ note: 'x'.repeat(2001), tags: [] })).status).toBe(400);
    expect((await put({ note: '', tags: [1] })).status).toBe(400);
    expect((await put({ note: '', tags: ['x'.repeat(31)] })).status).toBe(400);
    expect((await put({ note: '', tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).status).toBe(400);
    expect((await call('POST', `/api/runs/${run.id}/notes`, {})).status).toBe(405);
  });
  it('clears a note by saving empty values', async () => {
    const run = await createRun();
    await call('PUT', `/api/runs/${run.id}/notes`, { note: 'a', tags: ['b'] });
    const res = await call('PUT', `/api/runs/${run.id}/notes`, { note: '', tags: [] });
    expect(res.body).toMatchObject({ note: '', tags: [] });
  });
});

describe('backup import', () => {
  const backupRun = (over: Record<string, unknown> = {}) => ({
    id: '0ltest00112345678', createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-01T10:05:00.000Z', fileName: 'policy.pdf', fileSize: 1000,
    sha256: SHA, chunkCount: 1, uploadedChunks: [0], status: 'analysed', pages: PAGES, overrides: { fuel: 'petrol' }, analyses: [fakeAnalysis(17.5)],
    error: null, note: ' kept ', tags: ['Renewal', 'renewal'], ...over,
  });

  it('restores a run with its facts, answers and notes, without claiming stored chunks', async () => {
    const res = await call('POST', '/api/runs/import', { runs: [backupRun()] });
    expect(res).toEqual({ status: 200, body: { imported: ['0ltest00112345678'], existing: [], invalid: [] } });
    const back = (await call('GET', '/api/runs/0ltest00112345678')).body as RunRecord;
    expect(back).toMatchObject({ status: 'analysed', uploadedChunks: [], overrides: { fuel: 'petrol' }, note: 'kept', tags: ['renewal'] });
    expect(back.pages).toEqual(PAGES);
    const list = (await call('GET', '/api/runs')).body as { id: string; odRate: number }[];
    expect(list).toMatchObject([{ id: '0ltest00112345678', odRate: 17.5 }]);
  });

  it('never overwrites an existing run, so restoring twice is safe', async () => {
    await call('POST', '/api/runs/import', { runs: [backupRun()] });
    const again = await call('POST', '/api/runs/import', { runs: [backupRun({ note: 'changed' })] });
    expect(again.body).toEqual({ imported: [], existing: ['0ltest00112345678'], invalid: [] });
    expect(((await call('GET', '/api/runs/0ltest00112345678')).body as RunRecord).note).toBe('kept');
  });

  it('reports bad runs one by one and still restores the good ones', async () => {
    const res = await call('POST', '/api/runs/import', {
      runs: [backupRun({ id: 'BAD/ID' }), backupRun({ id: '0ltest00287654321', analyses: [{}] }), backupRun({ id: '0ltest00399999999', fileName: '../x.pdf' }), backupRun({ id: '0ltest00455555555' })],
    });
    const body = res.body as { imported: string[]; invalid: { id: string }[] };
    expect(body.imported).toEqual(['0ltest00455555555']);
    expect(body.invalid.map((i) => i.id)).toEqual(['BAD/ID', '0ltest00287654321', '0ltest00399999999']);
  });

  it('re-attaches a PDF to a restored run without changing its status, and never overwrites a stored chunk', async () => {
    await call('POST', '/api/runs/import', { runs: [backupRun({ fileSize: 1000 })] });
    const put = (q: string) => handleApi(new Request(`http://x/api/runs/0ltest00112345678/pdf/0${q}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(1000) }), { store, analyse });
    expect((await put('')).status).toBe(409); // the normal upload path stays closed for a finished run
    const ok = await put('?restore=1');
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ status: 'analysed', uploadedChunks: [0] });
    expect((await put('?restore=1')).status).toBe(409);
  });

  it('rejects an empty, oversized or malformed request', async () => {
    expect((await call('POST', '/api/runs/import', { runs: [] })).status).toBe(400);
    expect((await call('POST', '/api/runs/import', { runs: Array.from({ length: 21 }, () => backupRun()) })).status).toBe(400);
    expect((await call('POST', '/api/runs/import', { nope: 1 })).status).toBe(400);
    expect((await call('GET', '/api/runs/import')).status).toBe(405);
  });
});
