import { useMemo } from 'react';
import { fmtDay, insurerName } from './format';
import { LOW_OCR, runPageHash, toQuality } from './quality-data';
import { useAllRuns } from './use-runs';
import { Icon } from './ui';

/** Across every analysis: pages the OCR was unsure about and key facts the engine could not read, each linking to the PDF page. */
export function Quality() {
  const [load, reload] = useAllRuns();
  const report = useMemo(() => (load.state === 'ready' ? toQuality(load.runs) : null), [load]);

  return (
    <article className="detail quality">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="search" size={20} /></span>
          <div>
            <h1>Data quality</h1>
            <div className="meta">Weak OCR pages and facts that could not be read, across all analyses</div>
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
      {report && report.scanned === 0 && (
        <div className="card empty">
          <strong>No analyses yet</strong>
          <p className="muted">Analyse a policy PDF and any weak OCR or unread facts will be listed here.</p>
          <a className="link" href="#">Go to the start screen</a>
        </div>
      )}
      {report && report.scanned > 0 && (
        <>
          <section className="stat-row" aria-label="Totals">
            <div className="tile">
              <div className="tile-head">Analyses checked</div>
              <div className="stat-big">{report.scanned}</div>
              <div className="tile-applies">{report.ocrPages} pages read by OCR</div>
            </div>
            <div className={`tile${report.lowPages ? ' ambiguous' : ''}`}>
              <div className="tile-head">Low-confidence pages</div>
              <div className="stat-big">{report.lowPages}</div>
              <div className="tile-applies">OCR confidence under {LOW_OCR}%</div>
            </div>
            <div className={`tile${report.issueCount ? ' ambiguous' : ''}`}>
              <div className="tile-head">Facts to check</div>
              <div className="stat-big">{report.issueCount}</div>
              <div className="tile-applies">Unread, or read from a weak page</div>
            </div>
          </section>

          {report.runs.length === 0 && (
            <div className="card empty">
              <strong>Everything was read cleanly</strong>
              <p className="muted">No page has weak OCR and every key fact was found.</p>
            </div>
          )}

          {report.runs.map((q) => (
            <section key={q.id} className="card quality-item" aria-label={q.fileName}>
              <div className="section-head">
                <h3><a href={`#${q.id}`}>{q.fileName}</a></h3>
                <span className="muted">{insurerName(q.insurer)} · {fmtDay(q.createdAt)}{q.avgConfidence != null ? ` · OCR ${Math.round(q.avgConfidence)}% average` : ''}</span>
              </div>
              {q.weakPages.length > 0 && (
                <div>
                  <span className="muted">Weakest pages: </span>
                  <span className="chips inline">
                    {q.weakPages.slice(0, 8).map((w) => (
                      <a key={w.page} className="chip linked" href={runPageHash(q.id, w.page)} title={w.confidence < LOW_OCR ? 'Low confidence' : 'Fair confidence'}>
                        Page {w.page} · {w.confidence}%{w.confidence < LOW_OCR ? ' (low)' : ''}
                      </a>
                    ))}
                  </span>
                </div>
              )}
              {q.issues.length > 0 && (
                <ul className="quality-issues">
                  {q.issues.map((i) => (
                    <li key={i.key}>
                      <Icon name={i.kind === 'unread' ? 'bad' : 'warn'} size={14} />
                      <strong>{i.label}</strong>
                      <span className="muted">{i.detail}</span>
                      {i.page ? <a className="link" href={runPageHash(q.id, i.page)}>Open page {i.page}</a> : <a className="link" href={`#${q.id}`}>Open</a>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
    </article>
  );
}
