import { useMemo, useRef, useState } from 'react';
import { fmtRupees, insurerName } from './format';
import { PAYOUT_LABEL, guessColumns, parseCsv, reconTotals, reconToCsv, reconcile, toLines, type PayoutStatus } from './reconcile-data';
import { useAllRuns } from './use-runs';
import { Icon } from './ui';

type Statement = { name: string; rows: string[][] };

function downloadCsv(text: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `payout-reconciliation-${new Date().toLocaleDateString('en-CA')}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const signed = (n: number | null) => (n == null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtRupees(Math.abs(n))}`);

/** Compares an insurer's commission statement (CSV) with the brokerage each analysed policy should have earned. */
export function Reconcile() {
  const [load, reload] = useAllRuns();
  const [statement, setStatement] = useState<Statement | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [cols, setCols] = useState({ reg: -1, amount: -1 });
  const [only, setOnly] = useState<PayoutStatus | 'all'>('all');
  const input = useRef<HTMLInputElement>(null);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setFileError(null);
    try {
      const rows = parseCsv(await f.text());
      if (rows.length < 2) throw new Error('The file needs a header row and at least one line.');
      setStatement({ name: f.name, rows });
      setCols(guessColumns(rows[0]));
      setOnly('all');
    } catch (e) {
      setStatement(null);
      setFileError((e as Error).message);
    }
  };

  const parsed = useMemo(() => (statement && cols.reg >= 0 && cols.amount >= 0 ? toLines(statement.rows, cols.reg, cols.amount) : null), [statement, cols]);
  const rec = useMemo(() => (load.state === 'ready' && parsed ? reconcile(load.runs, parsed.lines) : null), [load, parsed]);
  const totals = useMemo(() => (rec ? reconTotals(rec.rows) : null), [rec]);
  const counts = useMemo(() => {
    const c: Partial<Record<PayoutStatus, number>> = {};
    for (const r of rec?.rows ?? []) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rec]);
  const shown = rec?.rows.filter((r) => only === 'all' || r.status === only) ?? [];
  const header = statement?.rows[0] ?? [];

  return (
    <article className="detail reconcile">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="doc" size={20} /></span>
          <div>
            <h1>Payout reconciliation</h1>
            <div className="meta">Check an insurer's commission statement against the expected brokerage</div>
          </div>
        </div>
        <div className="run-actions">
          <button className="ghost" disabled={!rec} onClick={() => rec && downloadCsv(reconToCsv(rec))} title="Download the comparison as a CSV file">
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
          <button className="link" onClick={() => reload()}>Try again</button>
        </div>
      )}
      {load.state === 'ready' && load.skipped > 0 && (
        <div className="alert warn" role="status">
          <Icon name="warn" />
          <span>{load.skipped} {load.skipped === 1 ? 'analysis' : 'analyses'} could not be loaded and {load.skipped === 1 ? 'is' : 'are'} left out.</span>
          <button className="link" onClick={() => reload()}>Reload</button>
        </div>
      )}

      <section className="card" aria-label="Statement file">
        <div className="section-head"><h2>Commission statement</h2></div>
        <p className="muted">Choose the CSV the insurer sent. Each line needs the vehicle registration number and the amount paid; lines are matched to your analysed policies by registration. The file stays in this browser.</p>
        <input ref={input} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
        <div className="recon-pick">
          <button onClick={() => input.current?.click()}><Icon name="upload" /> {statement ? 'Choose another file' : 'Choose CSV file'}</button>
          {statement && <span className="muted">{statement.name} · {statement.rows.length - 1} lines</span>}
        </div>
        {fileError && <div className="alert error" role="alert"><Icon name="bad" /><span>Could not read that file: {fileError}</span></div>}
        {statement && (
          <div className="lookup-form recon-cols">
            {(['reg', 'amount'] as const).map((k) => (
              <label key={k} className="field">
                <span>{k === 'reg' ? 'Registration column' : 'Amount paid column'}</span>
                <select value={cols[k]} onChange={(e) => setCols({ ...cols, [k]: Number(e.target.value) })}>
                  <option value={-1}>Choose…</option>
                  {header.map((h, i) => <option key={i} value={i}>{h.trim() || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
        )}
        {statement && !parsed && <p className="muted">Choose which columns hold the registration number and the amount paid.</p>}
        {parsed && parsed.skipped > 0 && <div className="alert warn" role="status"><Icon name="warn" /><span>{parsed.skipped} {parsed.skipped === 1 ? 'line has' : 'lines have'} no registration or an unreadable amount and {parsed.skipped === 1 ? 'is' : 'are'} ignored.</span></div>}
      </section>

      {!statement && load.state === 'ready' && (
        <div className="card empty">
          <strong>No statement chosen yet</strong>
          <p className="muted">{load.runs.length ? 'Pick the insurer\'s CSV above to see which policies were paid the right brokerage.' : 'Analyse some policy PDFs first, then compare them with a statement here.'}</p>
        </div>
      )}

      {rec && totals && (
        <>
          <section className="stat-row" aria-label="Totals">
            <div className="tile"><div className="tile-head">Paid</div><div className="stat-big">{fmtRupees(totals.paid)}</div><div className="tile-applies">Expected {fmtRupees(totals.expected)} for the same policies</div></div>
            <div className={`tile${totals.shortfall < 0 ? ' ambiguous' : ''}`}><div className="tile-head">Paid less than expected</div><div className="stat-big">{signed(totals.shortfall)}</div><div className="tile-applies">{counts.short ?? 0} {counts.short === 1 ? 'policy' : 'policies'}</div></div>
            <div className={`tile${totals.missing > 0 ? ' ambiguous' : ''}`}><div className="tile-head">Not in the statement</div><div className="stat-big">{fmtRupees(totals.missing)}</div><div className="tile-applies">{counts.unpaid ?? 0} settled {counts.unpaid === 1 ? 'policy' : 'policies'} with no line</div></div>
            <div className="tile"><div className="tile-head">Paid more than expected</div><div className="stat-big">{signed(totals.excess)}</div><div className="tile-applies">{counts.excess ?? 0} {counts.excess === 1 ? 'policy' : 'policies'}</div></div>
          </section>

          <section className="card" aria-label="Policies">
            <div className="section-head">
              <h2>Policies</h2>
              <label className="recon-filter">
                <span className="muted">Show</span>
                <select value={only} onChange={(e) => setOnly(e.target.value as PayoutStatus | 'all')}>
                  <option value="all">All ({rec.rows.length})</option>
                  {(Object.keys(PAYOUT_LABEL) as PayoutStatus[]).filter((s) => counts[s]).map((s) => <option key={s} value={s}>{PAYOUT_LABEL[s]} ({counts[s]})</option>)}
                </select>
              </label>
            </div>
            {rec.rows.length === 0 ? <p className="muted">None of your analysed policies has a registration number to match on.</p> : shown.length === 0 ? <p className="muted">No policies with this result.</p> : (
              <div className="table-scroll">
                <table className="rev-table">
                  <thead><tr><th>Policy</th><th>Insurer</th><th>Registration</th><th>Expected</th><th>Paid</th><th>Difference</th><th>Result</th></tr></thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.id}>
                        <th scope="row"><a href={`#${r.id}`}>{r.fileName}</a></th>
                        <td>{insurerName(r.insurer)}</td>
                        <td>{r.registration}</td>
                        <td>{r.expected == null ? '—' : fmtRupees(r.expected)}</td>
                        <td>{r.lines ? fmtRupees(r.paid) : '—'}</td>
                        <td>{signed(r.diff)}</td>
                        <td>{PAYOUT_LABEL[r.status]}{r.status === 'unsettled' && <> · <a href="#/attention">answer it</a></>}{r.lines > 1 && <span className="muted"> ({r.lines} lines)</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rec.noRegistration > 0 && <p className="muted">{rec.noRegistration} analysed {rec.noRegistration === 1 ? 'policy has' : 'policies have'} no registration number and cannot be matched.</p>}
          </section>

          {rec.unmatched.length > 0 && (
            <section className="card" aria-label="Unmatched statement lines">
              <div className="section-head"><h2>Statement lines with no policy</h2><span className="muted">{rec.unmatched.length}</span></div>
              <p className="muted">These registrations were paid but none of your analysed policies has them. Analyse the policy PDF to check the rate.</p>
              <div className="table-scroll">
                <table className="rev-table">
                  <thead><tr><th>Line</th><th>Registration</th><th>Paid</th></tr></thead>
                  <tbody>{rec.unmatched.map((l) => <tr key={l.line}><th scope="row">{l.line}</th><td>{l.registration}</td><td>{fmtRupees(l.amount)}</td></tr>)}</tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </article>
  );
}
