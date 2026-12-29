import { useEffect, useMemo, useState } from 'react';
import type { FactOverrides } from '../core/types';
import type { RunRecord } from '../server/runs';
import { KIND_LABEL, KIND_ORDER, toAttention } from './attention-data';
import { fmtDay } from './format';
import { api } from './lib';
import { mapLimit } from './portfolio-data';
import { Questions } from './RunDetail';
import { Icon } from './ui';

type Load = { state: 'loading'; done: number; total: number } | { state: 'error'; message: string } | { state: 'ready'; runs: RunRecord[]; skipped: number };

/** One list of every analysis that is waiting on the user, with the open question answerable in place. */
export function Attention() {
  const [load, setLoad] = useState<Load>({ state: 'loading', done: 0, total: 0 });
  const [attempt, setAttempt] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading', done: 0, total: 0 });
    (async () => {
      const list = await api.list();
      let done = 0;
      let skipped = 0;
      const runs = await mapLimit(list, 6, async (s) => {
        const r = await api.get(s.id).catch(() => null);
        if (!r) skipped++;
        if (live) setLoad({ state: 'loading', done: ++done, total: list.length });
        return r;
      });
      if (live) setLoad({ state: 'ready', runs: runs.flatMap((r) => (r ? [r] : [])), skipped });
    })().catch((e: Error) => live && setLoad({ state: 'error', message: e.message }));
    return () => {
      live = false;
    };
  }, [attempt]);

  const items = useMemo(() => (load.state === 'ready' ? toAttention(load.runs) : []), [load]);

  async function answer(id: string, overrides: FactOverrides) {
    if (load.state !== 'ready') return;
    setBusyId(id);
    setRowError(null);
    try {
      const updated = await api.answers(id, overrides);
      // Swap in the new revision; a settled run drops out of the list by itself.
      setLoad((cur) => (cur.state === 'ready' ? { ...cur, runs: cur.runs.map((r) => (r.id === id ? updated : r)) } : cur));
    } catch (e) {
      setRowError({ id, message: (e as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <article className="detail attention">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="warn" size={20} /></span>
          <div>
            <h1>Needs attention</h1>
            <div className="meta">Policies waiting for an answer, failed or not supported</div>
          </div>
        </div>
      </header>

      {load.state === 'loading' && (
        <div className="card" aria-busy="true" role="status">
          <p className="muted">{load.total ? `Loading analyses, ${load.done} of ${load.total}…` : 'Loading analyses…'}</p>
          <span className="bar"><span style={{ width: `${load.total ? Math.round((load.done / load.total) * 100) : 0}%` }} /></span>
        </div>
      )}
      {load.state === 'error' && (
        <div className="alert error" role="alert">
          <Icon name="bad" />
          <span>Could not load the analyses: {load.message}</span>
          <button className="link" onClick={() => setAttempt(attempt + 1)}>Try again</button>
        </div>
      )}
      {load.state === 'ready' && load.skipped > 0 && (
        <div className="alert warn" role="status">
          <Icon name="warn" />
          <span>{load.skipped} {load.skipped === 1 ? 'analysis' : 'analyses'} could not be loaded and {load.skipped === 1 ? 'is' : 'are'} left out.</span>
          <button className="link" onClick={() => setAttempt(attempt + 1)}>Reload</button>
        </div>
      )}
      {load.state === 'ready' && items.length === 0 && (
        <div className="card empty">
          <strong>Nothing needs your attention</strong>
          <p className="muted">{load.runs.length ? 'Every analysis has a settled rate.' : 'Analyse a policy PDF and anything unresolved will show up here.'}</p>
          <a className="link" href="#">Go to the start screen</a>
        </div>
      )}

      {KIND_ORDER.map((kind) => {
        const group = items.filter((i) => i.kind === kind);
        if (!group.length) return null;
        return (
          <section key={kind} aria-label={KIND_LABEL[kind]} className="attention-group">
            <div className="section-head"><h2>{KIND_LABEL[kind]}</h2><span className="muted">{group.length}</span></div>
            {group.map((i) => (
              <div className="card attention-item" key={i.id}>
                <div className="section-head">
                  <h3><a href={`#${i.id}`}>{i.fileName}</a></h3>
                  <span className="muted">{fmtDay(i.createdAt)}</span>
                </div>
                <p className="muted">{i.reason}</p>
                {i.kind === 'question' && <Questions questions={i.questions} busy={busyId === i.id} onAnswer={(o) => answer(i.id, o)} />}
                {rowError?.id === i.id && (
                  <div className="alert error" role="alert"><Icon name="bad" /><span>Could not save the answer: {rowError.message}</span></div>
                )}
                {i.kind === 'failed' && <a className="link" href={`#${i.id}`}>Open to retry</a>}
              </div>
            ))}
          </section>
        );
      })}
    </article>
  );
}
