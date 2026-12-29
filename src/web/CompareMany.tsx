import { useEffect, useMemo, useState } from 'react';
import type { RunRecord, RunSummary } from '../server/runs';
import { FACT_LABELS, fmtRupees, fmtValue, insurerName } from './format';
import { api } from './lib';
import { compareMany, compareHashFor, matrixToCsv, MAX_MATRIX } from './run-compare';
import { Badge, Icon } from './ui';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; runs: RunRecord[]; missing: string[] };

function download(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Up to six policies as columns: rates and brokerage, then only the facts that are not the same everywhere. */
export function CompareMany({ ids }: { ids: string[] }) {
  const [list, setList] = useState<RunSummary[] | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const key = ids.join(',');

  useEffect(() => {
    api.list().then(setList, () => setList([]));
  }, []);

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    Promise.all(ids.map((id) => api.get(id).catch(() => null))).then((rs) => {
      if (!live) return;
      const runs = rs.flatMap((r) => (r ? [r] : []));
      if (!runs.length) setLoad({ state: 'error', message: 'none of these analyses could be loaded' });
      else setLoad({ state: 'ready', runs, missing: ids.filter((id) => !runs.some((r) => r.id === id)) });
    });
    return () => {
      live = false;
    };
  }, [key, attempt]);

  const m = useMemo(() => (load.state === 'ready' ? compareMany(load.runs) : null), [load]);
  const go = (next: string[]) => (location.hash = compareHashFor(next));
  const addable = (list ?? []).filter((s) => s.resultStatus && !ids.includes(s.id));

  return (
    <article className="detail compare">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="grid" size={20} /></span>
          <div>
            <h1>Compare {ids.length} analyses</h1>
            <div className="meta">Rates and brokerage in columns, with the facts that differ</div>
          </div>
        </div>
        {m && m.columns.length > 0 && (
          <div className="run-actions">
            <button className="ghost" onClick={() => download(matrixToCsv(m), `comparison-${m.columns.length}-policies.csv`)} title="Download this comparison as a CSV file">
              <Icon name="download" /> <span className="hide-sm">Export CSV</span>
            </button>
            <button className="ghost" onClick={() => window.print()} title="Print this comparison">
              <Icon name="print" /> <span className="hide-sm">Print</span>
            </button>
          </div>
        )}
      </header>

      <div className="rev-pickers">
        <label className="select-wrap">
          <span className="visually-hidden">Add an analysis</span>
          <select value="" disabled={ids.length >= MAX_MATRIX || !addable.length} onChange={(e) => e.target.value && go([...ids, e.target.value])}>
            <option value="">{ids.length >= MAX_MATRIX ? `At most ${MAX_MATRIX} at a time` : 'Add an analysis…'}</option>
            {addable.map((s) => <option key={s.id} value={s.id}>{s.fileName}{s.insurer ? ` · ${insurerName(s.insurer)}` : ''}</option>)}
          </select>
        </label>
        <a className="button ghost" href="#/portfolio">Back to Portfolio</a>
      </div>

      {ids.length < 2 && <p className="muted">Pick at least two analyses to compare.</p>}
      {load.state === 'loading' && <p className="muted" role="status">Loading the analyses…</p>}
      {load.state === 'error' && (
        <div className="alert error" role="alert">
          <Icon name="bad" /><span>Could not load them: {load.message}</span>
          <button className="link" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
        </div>
      )}
      {load.state === 'ready' && load.missing.length > 0 && <p className="muted">{load.missing.length} could not be found (deleted?) and are left out.</p>}
      {m && m.skipped.length > 0 && <p className="muted">{m.skipped.join(', ')} has no analysis yet and is left out.</p>}

      {m && m.columns.length > 0 && (
        <>
          <div className="table-scroll">
            <table className="rev-table">
              <caption className="visually-hidden">Comparison of {m.columns.length} policies</caption>
              <thead>
                <tr>
                  <th>Item</th>
                  {m.columns.map((c) => (
                    <th key={c.id}>
                      <a href={`#${encodeURIComponent(c.id)}`}>{c.fileName}</a>
                      {ids.length > 2 && (
                        <button className="icon-button" onClick={() => go(ids.filter((x) => x !== c.id))} aria-label={`Remove ${c.fileName} from the comparison`} title="Remove">×</button>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr><th scope="row">Insurer</th>{m.columns.map((c) => <td key={c.id}>{insurerName(c.insurer) ?? '—'}</td>)}</tr>
                <tr><th scope="row">Status</th>{m.columns.map((c) => <td key={c.id}><Badge value={c.status} /></td>)}</tr>
                <tr><th scope="row">OD rate</th>{m.columns.map((c) => <td key={c.id}>{c.od}</td>)}</tr>
                <tr><th scope="row">TP rate</th>{m.columns.map((c) => <td key={c.id}>{c.tp}</td>)}</tr>
                <tr><th scope="row">Total brokerage</th>{m.columns.map((c) => <td key={c.id}><strong>{fmtRupees(c.brokerage)}</strong></td>)}</tr>
                <tr><th scope="row">Grid cells cited</th>{m.columns.map((c) => <td key={c.id}>{c.cells.cited}</td>)}</tr>
                <tr><th scope="row">Cited by this policy only</th>{m.columns.map((c) => <td key={c.id}>{c.cells.unique}</td>)}</tr>
                {m.facts.map((f) => (
                  <tr key={f.key}><th scope="row">{FACT_LABELS[f.key]}</th>{f.values.map((v, i) => <td key={m.columns[i].id}>{fmtValue(v, f.key)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted">{m.facts.length ? `${m.facts.length} facts differ; ` : 'No facts differ; '}{m.sameFacts} are the same in every column. Brokerage is shown only for resolved policies.</p>
        </>
      )}
    </article>
  );
}
