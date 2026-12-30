import { useRef, useState } from 'react';
import { addToSummary, backupFileName, batches, buildBackup, emptySummary, parseBackup, type BackupFile, type RestoreSummary } from './backup-data';
import { api } from './lib';
import { useAllRuns } from './use-runs';
import { Icon } from './ui';

type Restore =
  | { state: 'idle' }
  | { state: 'ready'; name: string; file: BackupFile }
  | { state: 'running'; done: number; total: number }
  | { state: 'done'; summary: RestoreSummary }
  | { state: 'error'; message: string };

/** Download every run as one JSON file, and restore such a file into the store. Existing runs are never overwritten. */
export function Backup({ onRestored }: { onRestored: () => void }) {
  const [load, reload] = useAllRuns();
  const [restore, setRestore] = useState<Restore>({ state: 'idle' });
  const input = useRef<HTMLInputElement>(null);

  const download = () => {
    if (load.state !== 'ready') return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(buildBackup(load.runs))], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: backupFileName() }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      setRestore({ state: 'ready', name: f.name, file: parseBackup(await f.text()) });
    } catch (e) {
      setRestore({ state: 'error', message: (e as Error).message });
    }
  };

  const run = async (file: BackupFile) => {
    let summary = emptySummary();
    const parts = batches(file.runs);
    try {
      for (const [i, part] of parts.entries()) {
        setRestore({ state: 'running', done: i, total: parts.length });
        summary = addToSummary(summary, await api.importRuns(part));
      }
      setRestore({ state: 'done', summary });
    } catch (e) {
      setRestore({ state: 'error', message: `Stopped after ${summary.imported} restored: ${(e as Error).message}. Running the restore again skips what is already there.` });
    }
    onRestored();
    reload();
  };

  const count = load.state === 'ready' ? load.runs.length : 0;
  return (
    <article className="detail backup">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="download" size={20} /></span>
          <div>
            <h1>Backup and restore</h1>
            <div className="meta">Keep a copy of every analysis, or bring one back</div>
          </div>
        </div>
      </header>

      <section className="card">
        <div className="section-head"><h2>Back up</h2></div>
        <p className="muted">One JSON file with every run: page text, facts, answers, revisions, notes and tags. The PDF files are not included, so a restored run has no PDF tab.</p>
        {load.state === 'loading' && <p className="muted" role="status" aria-busy="true">{load.total ? `Reading analyses, ${load.done} of ${load.total}…` : 'Reading analyses…'}</p>}
        {load.state === 'error' && (
          <div className="alert error" role="alert"><Icon name="bad" /><span>Could not read the runs: {load.message}</span><button className="link" onClick={reload}>Try again</button></div>
        )}
        {load.state === 'ready' && load.skipped > 0 && (
          <div className="alert warn" role="status"><Icon name="warn" /><span>{load.skipped} {load.skipped === 1 ? 'run' : 'runs'} could not be read and would be missing from the file.</span><button className="link" onClick={reload}>Reload</button></div>
        )}
        <button onClick={download} disabled={load.state !== 'ready' || count === 0}>
          <Icon name="download" /> {count ? `Download backup (${count} ${count === 1 ? 'run' : 'runs'})` : 'Nothing to back up yet'}
        </button>
      </section>

      <section className="card">
        <div className="section-head"><h2>Restore</h2></div>
        <p className="muted">Choose a backup file made here. Runs that are already saved are skipped, so restoring twice is safe.</p>
        <input ref={input} type="file" accept="application/json,.json" className="visually-hidden" aria-label="Backup file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        <button className="ghost" onClick={() => input.current?.click()} disabled={restore.state === 'running'}><Icon name="upload" /> Choose backup file</button>
        {restore.state === 'ready' && (
          <div className="restore-step" role="status">
            <p><strong>{restore.name}</strong>: {restore.file.runs.length} {restore.file.runs.length === 1 ? 'run' : 'runs'}, saved {new Date(restore.file.exportedAt).toLocaleString('en-IN')}.</p>
            <button onClick={() => void run(restore.file)} disabled={!restore.file.runs.length}>Restore {restore.file.runs.length} {restore.file.runs.length === 1 ? 'run' : 'runs'}</button>
          </div>
        )}
        {restore.state === 'running' && (
          <div role="status" aria-busy="true">
            <p className="muted">Restoring, step {restore.done + 1} of {restore.total}…</p>
            <span className="bar"><span style={{ width: `${Math.round((restore.done / restore.total) * 100)}%` }} /></span>
          </div>
        )}
        {restore.state === 'done' && (
          <div className={`alert ${restore.summary.invalid.length ? 'warn' : 'info'}`} role="status">
            <Icon name={restore.summary.invalid.length ? 'warn' : 'ok'} />
            <span>
              Restored {restore.summary.imported}, skipped {restore.summary.existing} already saved
              {restore.summary.invalid.length > 0 && <>, {restore.summary.invalid.length} could not be read: {restore.summary.invalid.slice(0, 5).map((i) => `${i.id} (${i.reason})`).join('; ')}</>}.
            </span>
            <a className="link" href="#">Open history</a>
          </div>
        )}
        {restore.state === 'error' && <div className="alert error" role="alert"><Icon name="bad" /><span>{restore.message}</span></div>}
      </section>
    </article>
  );
}
