import { StrictMode, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { InsurerId } from '../core/types';
import type { RunRecord, RunSummary } from '../server/runs';
import { INSURERS, fmtRate, insurerName, matchesQuery, policyTypeLabel, relTime, stuckRuns } from './format';
import { api, downloadPdf, extractPages, sha256Hex, uploadMissingChunks } from './lib';
import { Progress, type Job } from './Progress';
import { BatchQueue, type QueueItem } from './BatchQueue';
import { Portfolio } from './Portfolio';
import { Renewals } from './Renewals';
import { Attention } from './Attention';
import { Quality } from './Quality';
import { Backup } from './Backup';
import { Reconcile } from './Reconcile';
import { Dashboard } from './Dashboard';
import { parseRunHash } from './quality-data';
// Lazy: it pulls in every insurer grid, which the first screen does not need.
const GridExplorer = lazy(() => import('./GridExplorer').then((m) => ({ default: m.GridExplorer })));
const Placement = lazy(() => import('./Placement').then((m) => ({ default: m.Placement })));
const Lookup = lazy(() => import('./Lookup').then((m) => ({ default: m.Lookup })));
import { RunDetail } from './RunDetail';
import { ShortcutsHelp } from './ShortcutsHelp';
import { Compare } from './Compare';
import { CompareMany } from './CompareMany';
import { COMPARE, compareHash, parseCompare } from './run-compare';
import { actionFor, stepId } from './shortcuts';
import { Icon, toneOf } from './ui';
import './styles.css';

const GRIDS = '/grids'; // `#/grids`, the grid explorer
const LOOKUP = '/lookup'; // `#/lookup`, the PDF-free rate lookup
const RENEWALS = '/renewals'; // `#/renewals`, policies by end date
const PLACEMENT = '/placement'; // `#/placement`, brokerage at the other insurers for each settled policy
const QUALITY = '/quality'; // `#/quality`, weak OCR and unread facts across runs
const BACKUP = '/backup'; // `#/backup`, download every run as one file and restore it
const RECONCILE = '/reconcile'; // `#/reconcile`, a commission statement against expected brokerage
const ATTENTION = '/attention'; // `#/attention`, everything waiting on the user
const PORTFOLIO = '/portfolio'; // `#/portfolio`; run ids are plain base36, so it cannot collide with one
const hashId = () => decodeURIComponent(location.hash.slice(1));
/** Screens, as opposed to run ids; a route may carry a `?query`. */
const isRoute = (id: string) => [PORTFOLIO, RENEWALS, RECONCILE, ATTENTION, QUALITY, BACKUP, PLACEMENT, LOOKUP, GRIDS, COMPARE].includes(id.split('?')[0]);
const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';

function App() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(hashId);
  const [run, setRun] = useState<RunRecord | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [help, setHelp] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const localPdfs = useRef(new Map<string, Blob>()); // files picked in this tab, so viewing them needs no download
  const fileInput = useRef<HTMLInputElement>(null);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const busy = job !== null;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const refreshList = useCallback(() => {
    api.list().then(
      (r) => (setRuns(r), setListError(null)),
      (e: Error) => setListError(e.message),
    );
  }, []);

  useEffect(() => {
    refreshList();
    const onHash = () => (setSelectedId(hashId()), setDrawer(false));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [refreshList]);

  useEffect(() => {
    setRun(null);
    setRunError(null);
    if (!selectedId || isRoute(selectedId)) return;
    api.get(parseRunHash(selectedId).id).then(
      (r) => selectedRef.current === r.id && setRun(r),
      (e: Error) => setRunError(e.message),
    );
  }, [selectedId]);

  const select = (id: string) => {
    location.hash = id;
    setDrawer(false); // picking the run already on screen fires no hashchange
  };

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [drawer]);
  /** Shows a server update if its run is still on screen. */
  const show = (r: RunRecord) => {
    if (selectedRef.current === r.id) setRun(r);
  };

  async function runJob(first: Job, fn: () => Promise<void>) {
    setJobError(null);
    setJob(first);
    try {
      await fn();
    } catch (e) {
      setJobError((e as Error).message);
    } finally {
      setJob(null);
      refreshList();
    }
  }

  async function extractAndAnalyse(r: RunRecord, pdf: Blob): Promise<RunRecord> {
    const base = { runId: r.id, fileName: r.fileName };
    const pages = await extractPages(pdf, (p) =>
      setJob({
        ...base,
        step: 'read',
        label: p.mode === 'ocr' ? `OCR page ${p.page} of ${p.pages}` : `Reading text, page ${p.page} of ${p.pages}`,
        progress: (p.page - 1 + (p.mode === 'ocr' ? (p.ocr ?? 0) : 1)) / p.pages,
      }),
    );
    setJob({ ...base, step: 'analyse', label: 'Matching the policy against the grid…' });
    const done = await api.pages(r.id, pages);
    show(done);
    return done;
  }

  /**
   * Upload, read and analyse one PDF. With `resume` it continues an interrupted run (the file must be byte-identical).
   * `onCreated` fires once the run exists; a batch passes it to track the run, a single upload opens it instead.
   */
  async function pipeline(getFile: () => Promise<File>, fileName: string, resume?: RunRecord, onCreated?: (r: RunRecord) => void): Promise<RunRecord> {
    setJob({ runId: resume?.id, fileName, step: 'upload', label: 'Preparing the file…' });
    const file = await getFile();
    if (!isPdf(file)) throw new Error(`${file.name} is not a PDF. Upload the policy schedule as a PDF.`);
    setJob({ runId: resume?.id, fileName, step: 'upload', label: 'Computing checksum…' });
    const sha = await sha256Hex(await file.arrayBuffer());
    let r = resume;
    if (r) {
      if (sha !== r.sha256) throw new Error(`${file.name} is not the file this run was started with (checksum differs).`);
    } else {
      r = await api.create(file, sha);
      onCreated ? onCreated(r) : select(r.id);
      refreshList();
    }
    localPdfs.current.set(r.id, file);
    const id = r.id;
    if (r.status === 'uploading') {
      r = await uploadMissingChunks(r, file, (done, total) =>
        setJob({ runId: id, fileName, step: 'upload', label: `Uploading chunk ${done} of ${total}`, progress: done / total }),
      );
      show(r);
    }
    return extractAndAnalyse(r, file);
  }

  function processFile(getFile: () => Promise<File>, fileName: string, resume?: RunRecord) {
    void runJob({ runId: resume?.id, fileName, step: 'upload', label: 'Preparing the file…' }, async () => {
      await pipeline(getFile, fileName, resume);
    });
  }

  /** Several PDFs at once: processed one after another (OCR is CPU-bound), each tracked in the queue card. */
  async function processBatch(files: File[]) {
    const patch = (key: number, p: Partial<QueueItem>) => setQueue((q) => q?.map((it) => (it.key === key ? { ...it, ...p } : it)) ?? null);
    setJobError(null);
    setQueue(files.map((f, i) => ({ key: i, fileName: f.name, state: 'waiting' })));
    for (const [i, f] of files.entries()) {
      patch(i, { state: 'working' });
      try {
        const r = await pipeline(async () => f, f.name, undefined, (c) => patch(i, { runId: c.id }));
        patch(i, { state: 'done', result: r.analyses.at(-1)?.result.status ?? null });
      } catch (e) {
        patch(i, { state: 'failed', error: (e as Error).message });
      }
    }
    setJob(null);
    refreshList();
  }

  /** Brings one stuck run to an analysis from what the server already holds (a failed run re-analyses its saved text). */
  async function recoverOne(id: string): Promise<RunRecord> {
    let r = await api.get(id);
    const local = localPdfs.current.get(id);
    if (r.status === 'uploading') {
      if (!local) throw new Error('The upload never finished. Open the run and choose the same file to continue.');
      r = await uploadMissingChunks(r, local, (done, total) =>
        setJob({ runId: id, fileName: r.fileName, step: 'upload', label: `Uploading chunk ${done} of ${total}`, progress: done / total }),
      );
    }
    if (r.status === 'failed' && r.pages.length > 0) {
      setJob({ runId: id, fileName: r.fileName, step: 'analyse', label: 'Re-analysing…' });
      return api.answers(id, {});
    }
    if (r.status === 'analysed') return r;
    const pdf = local ?? (await downloadPdf(r, (d, t) => setJob({ runId: id, fileName: r.fileName, step: 'read', label: `Fetching stored chunk ${d} of ${t}`, progress: d / t })));
    localPdfs.current.set(id, pdf);
    return extractAndAnalyse(r, pdf);
  }

  /** Runs `ids` through recoverOne one after another, reporting each in the queue card. */
  async function recoverRuns(keys: number[], items: QueueItem[]) {
    const patch = (key: number, p: Partial<QueueItem>) => setQueue((q) => q?.map((it) => (it.key === key ? { ...it, ...p } : it)) ?? null);
    for (const key of keys) {
      const it = items.find((i) => i.key === key)!;
      patch(key, { state: 'working', error: undefined });
      try {
        const r = await recoverOne(it.runId!);
        show(r);
        patch(key, { state: 'done', result: r.analyses.at(-1)?.result.status ?? null });
      } catch (e) {
        patch(key, { state: 'failed', error: (e as Error).message });
      }
    }
    setJob(null);
    refreshList();
  }

  /** History banner action: re-run every failed or interrupted run from the stored PDF or text. */
  function resumeAll(stuck: RunSummary[]) {
    if (busyRef.current || !stuck.length) return;
    busyRef.current = true;
    setJobError(null);
    location.hash = ''; // the queue card lives on the start screen
    const items: QueueItem[] = stuck.map((s, i) => ({ key: i, fileName: s.fileName, runId: s.id, state: 'waiting' }));
    setQueue(items);
    void recoverRuns(items.map((i) => i.key), items);
  }

  function retryQueued(key: number) {
    if (busyRef.current || !queue) return;
    busyRef.current = true;
    void recoverRuns([key], queue);
  }

  /** One file opens its run; several go through the batch queue. */
  const uploadFiles = (files: File[]) => {
    if (busyRef.current || !files.length) return;
    if (files.length === 1) return uploadFile(files[0]);
    busyRef.current = true;
    void processBatch(files);
  };

  const uploadFile = (file: File, resume?: RunRecord) => {
    if (busyRef.current) return;
    if (!isPdf(file)) return setJobError(`${file.name} is not a PDF. Upload the policy schedule as a PDF.`);
    processFile(async () => file, file.name, resume);
  };

  const trySample = (name: string) =>
    processFile(
      async () => {
        const res = await fetch(`/${name}`);
        if (!res.ok) throw new Error(`Could not fetch the sample (${res.status}).`);
        return new File([await res.blob()], name, { type: 'application/pdf' });
      },
      name,
    );

  /** Re-runs text extraction for an `awaiting_text` run from the chunks stored on the server. */
  function resumeFromServer(r: RunRecord) {
    void runJob({ runId: r.id, fileName: r.fileName, step: 'read', label: 'Fetching the stored PDF…' }, async () => {
      const pdf =
        localPdfs.current.get(r.id) ??
        (await downloadPdf(r, (d, t) =>
          setJob({ runId: r.id, fileName: r.fileName, step: 'read', label: `Fetching stored chunk ${d} of ${t}`, progress: d / t }),
        ));
      localPdfs.current.set(r.id, pdf);
      await extractAndAnalyse(r, pdf);
    });
  }

  function answer(r: RunRecord, overrides: Parameters<typeof api.answers>[1]) {
    void runJob({ runId: r.id, fileName: r.fileName, step: 'analyse', label: 'Re-analysing with your answers…' }, async () => {
      show(await api.answers(r.id, overrides));
    });
  }

  /** Deletes a run (record and stored PDF chunks) after a confirmation, then returns to the start screen. */
  async function removeRun(r: Pick<RunRecord, 'id' | 'fileName'>) {
    if (!confirm(`Delete "${r.fileName}"?\n\nThe analysis, every revision and the stored PDF are removed for everyone. This cannot be undone.`)) return;
    setJobError(null);
    try {
      await api.remove(r.id);
      localPdfs.current.delete(r.id);
      if (selectedRef.current === r.id) location.hash = '';
      refreshList();
    } catch (e) {
      setJobError(`Could not delete: ${(e as Error).message}`);
    }
  }

  async function getPdf(r: RunRecord) {
    const cached = localPdfs.current.get(r.id);
    if (cached) return cached;
    const pdf = await downloadPdf(r);
    localPdfs.current.set(r.id, pdf);
    return pdf;
  }

  // Drop a PDF anywhere on the page. The depth counter ignores dragenter/leave from child elements.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      uploadFiles([...(e.dataTransfer?.files ?? [])]);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragover', over);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragover', over);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  });

  // Keyboard shortcuts. The ref keeps the listener registered once while it reads the latest list, selection and busy state.
  const keys = useRef({ ids: [] as string[], selectedId, busy, choose: () => {} });
  const afterG = useRef(0);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const act = actionFor({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, target: e.target as HTMLElement | null }, Date.now() - afterG.current < 1200);
      afterG.current = act === 'g' ? Date.now() : 0;
      if (!act || act === 'g') return;
      e.preventDefault();
      const k = keys.current;
      if (act === 'help') setHelp(true);
      else if (act === 'new') !k.busy && k.choose();
      else if (act === 'search') (setDrawer(true), setTimeout(() => searchInput.current?.focus()));
      else if (act === 'next' || act === 'prev') { const id = stepId(k.ids, k.selectedId, act === 'next' ? 1 : -1); if (id && id !== k.selectedId) location.hash = id; }
      else location.hash = { home: '', portfolio: PORTFOLIO, renewals: RENEWALS, attention: ATTENTION, quality: QUALITY, placement: PLACEMENT, lookup: LOOKUP, grids: GRIDS, compare: compareHash('', ''), backup: BACKUP, reconcile: RECONCILE }[act];
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const chooseFile = () => fileInput.current?.click();
  // Uploads cut short need the original file, so only failed and awaiting-text runs can be resumed in bulk.
  const stuck = stuckRuns(runs);
  const queueActive = queue?.some((i) => i.state === 'waiting' || i.state === 'working') ?? false;
  const visible = runs?.filter((s) => matchesQuery(s, query)) ?? null;
  keys.current = { ids: visible?.map((r) => r.id) ?? [], selectedId, busy, choose: chooseFile };
  const jobElsewhere = job && job.runId && job.runId !== parseRunHash(selectedId).id ? job : null;

  return (
    <div className={`app${drawer ? ' drawer-open' : ''}`}>
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          uploadFiles(files);
        }}
      />
      <header className="topbar">
        <button className="icon-button drawer-toggle" onClick={() => setDrawer(!drawer)} aria-label="Show history" aria-expanded={drawer}>
          <Icon name="history" size={18} />
        </button>
        <a className="brand" href="#" aria-label="Insurance Rater Agent, home">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="spark" size={16} />
          </span>
          <span className="brand-text">
            <strong>Insurance Rater Agent</strong>
            <span>Broker commission from a motor policy, with the grid cells to prove it</span>
          </span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === PORTFOLIO ? ' active' : ''}`} href={`#${PORTFOLIO}`} aria-current={selectedId === PORTFOLIO ? 'page' : undefined}>
          <Icon name="grid" size={16} /> <span className="hide-sm">Portfolio</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === RENEWALS ? ' active' : ''}`} href={`#${RENEWALS}`} aria-current={selectedId === RENEWALS ? 'page' : undefined}>
          <Icon name="doc" size={16} /> <span className="hide-sm">Renewals</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === ATTENTION ? ' active' : ''}`} href={`#${ATTENTION}`} aria-current={selectedId === ATTENTION ? 'page' : undefined}>
          <Icon name="warn" size={16} /> <span className="hide-sm">Needs attention</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === QUALITY ? ' active' : ''}`} href={`#${QUALITY}`} aria-current={selectedId === QUALITY ? 'page' : undefined}>
          <Icon name="search" size={16} /> <span className="hide-sm">Data quality</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === RECONCILE ? ' active' : ''}`} href={`#${RECONCILE}`} aria-current={selectedId === RECONCILE ? 'page' : undefined}>
          <Icon name="doc" size={16} /> <span className="hide-sm">Payouts</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === BACKUP ? ' active' : ''}`} href={`#${BACKUP}`} aria-current={selectedId === BACKUP ? 'page' : undefined}>
          <Icon name="download" size={16} /> <span className="hide-sm">Backup</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === PLACEMENT ? ' active' : ''}`} href={`#${PLACEMENT}`} aria-current={selectedId === PLACEMENT ? 'page' : undefined}>
          <Icon name="grid" size={16} /> <span className="hide-sm">Placement</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === LOOKUP ? ' active' : ''}`} href={`#${LOOKUP}`} aria-current={selectedId === LOOKUP ? 'page' : undefined}>
          <Icon name="search" size={16} /> <span className="hide-sm">Rate lookup</span>
        </a>
        <a className={`button ghost portfolio-link${selectedId === GRIDS ? ' active' : ''}`} href={`#${GRIDS}`} aria-current={selectedId === GRIDS ? 'page' : undefined}>
          <Icon name="file" size={16} /> <span className="hide-sm">Grids</span>
        </a>
        <a className={`button ghost portfolio-link${parseCompare(selectedId) ? ' active' : ''}`} href={compareHash('', '')} aria-current={parseCompare(selectedId) ? 'page' : undefined}>
          <Icon name="doc" size={16} /> <span className="hide-sm">Compare</span>
        </a>
        <button className="icon-button" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">
          <Icon name="question" size={18} />
        </button>
        <button className="primary" onClick={chooseFile} disabled={busy}>
          <Icon name="plus" size={16} /> <span className="hide-sm">New analysis</span>
        </button>
      </header>

      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />

      <aside className="sidebar" aria-label="Analysis history">
        <div className="sidebar-head">
          <h2>History</h2>
          <span className="count">{runs?.length ?? ''}</span>
          <button className="icon-button drawer-close" onClick={() => setDrawer(false)} aria-label="Close history">
            <Icon name="close" size={16} />
          </button>
        </div>
        <label className="search">
          <Icon name="search" size={15} />
          <input ref={searchInput} type="search" placeholder="Search file, insurer, status, tag" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search history" />
        </label>
        {jobElsewhere && (
          <button className="job-pill" onClick={() => select(jobElsewhere.runId!)}>
            <span className="spinner" aria-hidden="true" />
            <span>
              <strong>{jobElsewhere.fileName}</strong>
              <span>{jobElsewhere.label}</span>
            </span>
          </button>
        )}
        {stuck.length > 0 && !busy && !queueActive && (
          <div className="alert warn small stuck">
            <Icon name="warn" />
            <span>{stuck.length} {stuck.length === 1 ? 'analysis is' : 'analyses are'} failed or unfinished.</span>
            <button onClick={() => resumeAll(stuck)}>Resume all</button>
          </div>
        )}
        {listError && <div className="alert error small">Could not load history: {listError}</div>}
        {runs === null && !listError && <HistorySkeleton />}
        {runs?.length === 0 && <p className="sidebar-empty">No analyses yet. Your uploads will appear here.</p>}
        {visible && runs?.length !== 0 && visible.length === 0 && <p className="sidebar-empty">Nothing matches “{query}”.</p>}
        <ul className="history">
          {visible?.map((s) => {
            const state = s.resultStatus ?? s.status;
            return (
              <li key={s.id}>
                <button className={s.id === parseRunHash(selectedId).id ? 'active' : ''} aria-current={s.id === parseRunHash(selectedId).id ? 'true' : undefined} onClick={() => select(s.id)}>
                  <span className={`dot ${toneOf(state)}`} title={state.replace(/_/g, ' ')} />
                  <span className="h-body">
                    <span className="h-file" title={s.fileName}>{s.fileName}</span>
                    <span className="h-meta">
                      {[insurerName(s.insurer), policyTypeLabel(s.policyType)].filter(Boolean).join(' · ') || state.replace(/_/g, ' ')}
                      {' · '}
                      {relTime(s.createdAt)}
                    </span>
                    {(s.tags?.length ?? 0) > 0 && <span className="h-tags">{s.tags?.map((t) => <span key={t} className="tag">{t}</span>)}</span>}
                  </span>
                  {(s.odRate != null || s.tpRate != null) && (
                    <span className="h-rates">
                      {s.odRate != null && <span>OD {fmtRate(s.odRate)}</span>}
                      {s.tpRate != null && <span>TP {fmtRate(s.tpRate)}</span>}
                    </span>
                  )}
                </button>
                <button
                  className="row-delete"
                  onClick={() => void removeRun(s)}
                  disabled={job?.runId === s.id}
                  aria-label={`Delete ${s.fileName}`}
                  title={job?.runId === s.id ? 'Wait for the current step to finish' : 'Delete this analysis'}
                >
                  <Icon name="trash" size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <div className="scrim" onClick={() => setDrawer(false)} aria-hidden="true" />

      <main className="main">
        {jobError && (
          <div className="alert error" role="alert">
            <Icon name="bad" />
            <span>{jobError}</span>
            <button className="link" onClick={() => setJobError(null)}>Dismiss</button>
          </div>
        )}
        {!selectedId && queue && <BatchQueue items={queue} job={job} onOpen={select} onDismiss={() => setQueue(null)} onRetry={retryQueued} />}
        {!selectedId && (
          job && !job.runId && !queue ? <Progress job={job} /> : <Home busy={busy} onChoose={chooseFile} onSample={trySample} />
        )}
        {runError && (
          <div className="alert error" role="alert">
            <Icon name="bad" />
            <span>Could not load this analysis: {runError}</span>
            <a className="link" href="#">Back to start</a>
          </div>
        )}
        {selectedId === PORTFOLIO && <Portfolio />}
        {selectedId === RENEWALS && <Renewals />}
        {selectedId === ATTENTION && <Attention />}
        {selectedId === QUALITY && <Quality />}
        {selectedId === RECONCILE && <Reconcile />}
        {selectedId === BACKUP && <Backup onRestored={refreshList} />}
        {selectedId === PLACEMENT && <Suspense fallback={<p className="muted" role="status">Loading the grids…</p>}><Placement /></Suspense>}
        {parseCompare(selectedId) && (parseCompare(selectedId)!.ids ? <CompareMany ids={parseCompare(selectedId)!.ids!} /> : <Compare a={parseCompare(selectedId)!.a} b={parseCompare(selectedId)!.b} />)}
        {selectedId === LOOKUP && <Suspense fallback={<p className="muted" role="status">Loading the grids…</p>}><Lookup /></Suspense>}
        {selectedId.split('?')[0] === GRIDS && <Suspense fallback={<p className="muted" role="status">Loading the grids…</p>}><GridExplorer /></Suspense>}
        {selectedId && !isRoute(selectedId) && !run && !runError && <DetailSkeleton />}
        {run && (
          <RunDetail
            key={run.id}
            run={run}
            initialPage={parseRunHash(selectedId).page}
            job={job?.runId === run.id ? job : null}
            busy={busy}
            onResumeUpload={(f) => uploadFile(f, run)}
            onResumeExtract={() => resumeFromServer(run)}
            onAnswer={(o) => answer(run, o)}
            getPdf={() => getPdf(run)}
            onDelete={() => void removeRun(run)}
            onSaveNotes={async (note, tags) => {
              show(await api.notes(run.id, note, tags));
              refreshList();
            }}
          />
        )}
      </main>

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div>
            <Icon name="upload" size={36} />
            <strong>Drop the policy PDFs to analyse them</strong>
            <span>Text is read in your browser; scanned pages are OCR'd</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Home({ busy, onChoose, onSample }: { busy: boolean; onChoose: () => void; onSample: (name: string) => void }) {
  return (
    <div className="home">
      <section className="hero">
        <h1>What will this policy earn the broker?</h1>
        <p>
          Upload a motor policy PDF. The agent reads it, finds the insurer's commission grid and returns the OD and TP rates, the
          expected brokerage in rupees and every grid cell behind them. When the policy doesn't say enough, it asks you instead
          of guessing.
        </p>
        <button className="dropcard" onClick={onChoose} disabled={busy}>
          <span className="drop-icon"><Icon name="upload" size={26} /></span>
          <strong>Drop policy PDFs here, or click to choose</strong>
          <span className="muted">One or several PDFs, up to 25 MB each · text-layer and scanned policies both work</span>
        </button>
      </section>

      <Dashboard />

      <section className="how">
        {[
          ['doc', 'Reads the policy', 'Insurer, policy type, vehicle, RTO, NCB and premiums, each with the page and line it came from.'],
          ['grid', 'Applies the right grid', "Each insurer's own workbook or rate card, including its footnotes, exclusions and declines."],
          ['question', 'Explains or asks', 'A cited decision trace when the rate is clear, a targeted question when it is not.'],
        ].map(([icon, title, text]) => (
          <div key={title} className="how-item">
            <span className="how-icon"><Icon name={icon} size={18} /></span>
            <div>
              <strong>{title}</strong>
              <p className="muted">{text}</p>
            </div>
          </div>
        ))}
      </section>

      <section>
        <div className="section-head">
          <h2>Supported insurers</h2>
          <span className="muted">Try one of the sample policies to see the full flow</span>
        </div>
        <div className="insurers">
          {(Object.keys(INSURERS) as InsurerId[]).map((id) => {
            const m = INSURERS[id];
            return (
              <div key={id} className="insurer-card">
                <div className="insurer-top">
                  <span className="avatar" aria-hidden="true">{m.name.slice(0, 2).toUpperCase()}</span>
                  <div>
                    <strong>{m.name}</strong>
                    <span className="muted">{m.gridKind}</span>
                  </div>
                </div>
                <dl className="insurer-meta">
                  <div><dt>Grid</dt><dd title={m.grid}>{m.grid}</dd></div>
                  <div><dt>Sample</dt><dd>{m.sampleLabel}</dd></div>
                </dl>
                <button onClick={() => onSample(m.sample)} disabled={busy} aria-label={`Try the ${m.name} sample policy`}>
                  <Icon name="spark" size={14} /> Try sample
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function HistorySkeleton() {
  return (
    <ul className="history" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <li key={i} className="skeleton-row"><span /><span /></li>
      ))}
    </ul>
  );
}

function DetailSkeleton() {
  return (
    <div className="detail" aria-busy="true" aria-label="Loading analysis">
      <div className="skeleton-block" style={{ height: 56 }} />
      <div className="skeleton-block" style={{ height: 220 }} />
      <div className="skeleton-block" style={{ height: 120 }} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
