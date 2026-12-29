import { useMemo, useState } from 'react';
import { FACT_LABELS, fmtDay, fmtRate, fmtRupees, insurerName } from './format';
import { placementCsv, toPlacement } from './placement-data';
import { useAllRuns } from './use-runs';
import { Badge, Icon } from './ui';

function download(text: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `placement-check-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** For each settled policy: what the other three insurers' grids would pay for the same risk, so a renewal can be placed where it earns most. */
export function Placement() {
  const [load, reload] = useAllRuns();
  const [onlyBetter, setOnlyBetter] = useState(false);
  const report = useMemo(() => (load.state === 'ready' ? toPlacement(load.runs) : null), [load]);
  const rows = report ? (onlyBetter ? report.rows.filter((r) => r.better) : report.rows) : [];

  return (
    <article className="detail placement">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="grid" size={20} /></span>
          <div>
            <h1>Placement check</h1>
            <div className="meta">Where the same risk would pay more brokerage</div>
          </div>
        </div>
        <div className="run-actions">
          <button className="ghost" disabled={!rows.length} onClick={() => download(placementCsv(rows, (id) => insurerName(id) ?? id))}>
            <Icon name="download" /> <span className="hide-sm">Export CSV</span>
          </button>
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
          <button className="link" onClick={reload}>Try again</button>
        </div>
      )}
      {load.state === 'ready' && load.skipped > 0 && (
        <div className="alert warn" role="status">
          <Icon name="warn" />
          <span>{load.skipped} {load.skipped === 1 ? 'analysis' : 'analyses'} could not be loaded and {load.skipped === 1 ? 'is' : 'are'} left out.</span>
          <button className="link" onClick={reload}>Reload</button>
        </div>
      )}
      {report && report.rows.length === 0 && (
        <div className="card empty">
          <strong>No settled policies to check</strong>
          <p className="muted">{load.state === 'ready' && load.runs.length ? 'Answer the open questions on your analyses so their brokerage is settled, then come back.' : 'Analyse a policy PDF to compare its brokerage across insurers.'}</p>
          <a className="link" href="#/attention">Needs attention</a>
        </div>
      )}

      {report && report.rows.length > 0 && (
        <>
          <section className="stat-row" aria-label="Totals">
            <div className="tile">
              <div className="tile-head">Policies checked</div>
              <div className="stat-big">{report.rows.length}</div>
              <div className="tile-applies">{report.skipped ? `${report.skipped} not settled, left out` : 'All settled analyses'}</div>
            </div>
            <div className={`tile${report.better ? ' ambiguous' : ''}`}>
              <div className="tile-head">With a better option</div>
              <div className="stat-big">{report.better}</div>
              <div className="tile-applies">Another insurer's grid pays more</div>
            </div>
            <div className="tile">
              <div className="tile-head">Possible extra brokerage</div>
              <div className="stat-big">{fmtRupees(report.uplift)}</div>
              <div className="tile-applies">On {fmtRupees(report.current)} today</div>
            </div>
          </section>
          <p className="muted">Indicative only: each insurer is rated with the premiums printed on this policy, and would quote its own premium.</p>

          <label className="check-row">
            <input type="checkbox" checked={onlyBetter} onChange={(e) => setOnlyBetter(e.target.checked)} /> Only policies with a better option
          </label>

          {rows.length === 0 && <div className="card empty"><strong>Every policy is already with the best-paying insurer</strong></div>}
          {rows.map((r) => (
            <section className="card placement-item" key={r.id} aria-label={r.fileName}>
              <div className="section-head">
                <h3><a href={`#${r.id}`}>{r.fileName}</a></h3>
                <span className="muted">{fmtDay(r.createdAt)}</span>
              </div>
              <p>
                With {insurerName(r.insurer)}: <strong>{fmtRupees(r.current)}</strong>
                {r.better ? <> · <strong>{insurerName(r.better.insurer)}</strong> would pay <strong>{fmtRupees(r.better.brokerage)}</strong> (<span className="gain">+{fmtRupees(r.uplift)}</span>)</> : <> · no other insurer pays more</>}
              </p>
              <details>
                <summary>Compare all insurers</summary>
                <div className="table-scroll">
                  <table className="rev-table">
                    <thead><tr><th>Insurer</th><th>Result</th><th>OD</th><th>TP</th><th>Brokerage</th></tr></thead>
                    <tbody>
                      <tr><th scope="row">{insurerName(r.insurer)} (this policy)</th><td><Badge value="resolved" /></td><td colSpan={2}>As analysed</td><td>{fmtRupees(r.current)}</td></tr>
                      {r.alternatives.map((a) => (
                        <tr key={a.insurer}>
                          <th scope="row">{insurerName(a.insurer)}</th>
                          <td><Badge value={a.status === 'error' ? 'failed' : a.status} /></td>
                          <td>{fmtRate(a.odRate)}</td>
                          <td>{fmtRate(a.tpRate)}</td>
                          <td>{a.brokerage != null ? fmtRupees(a.brokerage) : a.asks.length ? `Needs ${a.asks.map((k) => FACT_LABELS[k]).join(', ')}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </section>
          ))}
        </>
      )}
    </article>
  );
}
