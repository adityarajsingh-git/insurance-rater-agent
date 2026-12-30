import { useEffect, useMemo, useState } from 'react';
import type { InsurerId } from '../core/types';
import { INSURERS, fmtDay, fmtRate, fmtRupees, insurerName, policyTypeLabel } from './format';
import { api } from './lib';
import { allTags, byPolicyType, describeFilter, filterRows, statementGroups, mapLimit, toCsv, toRow, totals, type PortfolioFilter, type PortfolioRow } from './portfolio-data';
import { MonthlyTrend } from './MonthlyTrend';
import { compareHashFor, MAX_MATRIX } from './run-compare';
import { Badge, Icon } from './ui';

type Load = { state: 'loading'; done: number; total: number } | { state: 'error'; message: string } | { state: 'ready'; rows: PortfolioRow[]; skipped: number };

function downloadCsv(rows: PortfolioRow[]) {
  const url = URL.createObjectURL(new Blob(['\ufeff', toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `brokerage-portfolio-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Every analysis in one place: brokerage totals per insurer, a filterable per-policy table and a CSV export. */
export function Portfolio() {
  const [load, setLoad] = useState<Load>({ state: 'loading', done: 0, total: 0 });
  const [filter, setFilter] = useState<PortfolioFilter>({ insurer: 'all', status: 'all' });
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<'table' | 'statement'>('table');
  const [picked, setPicked] = useState<string[]>([]); // up to MAX_MATRIX run ids to compare
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX_MATRIX ? [...p, id] : p));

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
      if (live) setLoad({ state: 'ready', rows: runs.flatMap((r) => (r ? [toRow(r)] : [])), skipped });
    })().catch((e: Error) => live && setLoad({ state: 'error', message: e.message }));
    return () => {
      live = false;
    };
  }, [attempt]);

  const rows = load.state === 'ready' ? load.rows : [];
  const shown = useMemo(() => filterRows(rows, filter), [rows, filter]);
  const sum = useMemo(() => totals(shown), [shown]);
  const types = useMemo(() => byPolicyType(shown), [shown]);
  const filtered = !!describeFilter(filter);
  const groups = useMemo(() => statementGroups(shown), [shown]);
  const tags = useMemo(() => allTags(rows), [rows]);
const clear = () => setFilter({ insurer: 'all', status: 'all' });
  const policyTypes = useMemo(() => [...new Set(rows.flatMap((r) => (r.policyType ? [r.policyType] : [])))], [rows]);

  return (
    <article className="detail portfolio">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="grid" size={20} /></span>
          <div>
            <h1>Portfolio</h1>
            <div className="meta">Expected brokerage across every saved analysis</div>
          </div>
        </div>
        <div className="run-actions">
          <button className="ghost" onClick={() => downloadCsv(shown)} disabled={!shown.length} title="Download the rows below as a CSV file">
            <Icon name="download" /> <span className="hide-sm">Export CSV</span>
          </button>
          <button className="ghost" onClick={() => { setView('statement'); setTimeout(() => window.print(), 50); }} disabled={!shown.length} title="Print a brokerage statement grouped by insurer">
            <Icon name="print" /> <span className="hide-sm">Print statement</span>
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
          <span>Could not load the portfolio: {load.message}</span>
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
      {load.state === 'ready' && rows.length === 0 && (
        <div className="card empty">
          <strong>No analyses yet</strong>
          <p className="muted">Upload one or more policy PDFs and their expected brokerage will be totalled here.</p>
          <a className="link" href="#">Go to the start screen</a>
        </div>
      )}

      {load.state === 'ready' && rows.length > 0 && (
        <>
          <section className="stat-row" aria-label="Totals">
            <div className="tile">
              <div className="tile-head">Expected brokerage{filtered ? ' (filtered)' : ''}</div>
              <div className="stat-big">{fmtRupees(sum.brokerage)}</div>
              <div className="tile-applies">From settled rates only</div>
            </div>
            <div className="tile">
              <div className="tile-head">Policies</div>
              <div className="stat-big">{sum.policies}</div>
              <div className="tile-applies">{filtered ? `of ${rows.length} analysed` : 'analysed'}</div>
            </div>
            <div className={`tile${sum.unsettled ? ' ambiguous' : ''}`}>
              <div className="tile-head">Not settled</div>
              <div className="stat-big">{sum.unsettled}</div>
              <div className="tile-applies">Need an answer, unsupported or still running</div>
            </div>
          </section>

          <section className="card">
            <div className="section-head"><h2>By insurer</h2></div>
            {sum.byInsurer.length === 0 ? (
              <p className="muted">Nothing matches the filter.</p>
            ) : (
              <ul className="insurer-bars">
                {sum.byInsurer.map((t) => (
                  <li key={t.insurer ?? 'unknown'}>
                    <span>{insurerName(t.insurer) ?? 'Not identified'}</span>
                    <span className="bar-track" aria-hidden="true">
                      <span style={{ width: `${sum.brokerage ? Math.round((t.brokerage / sum.brokerage) * 100) : 0}%` }} />
                    </span>
                    <span className="muted">{t.policies} {t.policies === 1 ? 'policy' : 'policies'}</span>
                    <strong>{fmtRupees(t.brokerage)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <MonthlyTrend rows={shown} />

          {types.length > 0 && (
            <section className="card">
              <div className="section-head"><h2>By policy type</h2></div>
              <ul className="insurer-bars">
                {types.map((t) => (
                  <li key={t.policyType ?? 'unknown'}>
                    <span>{policyTypeLabel(t.policyType as never, 'long') || 'Not identified'}</span>
                    <span className="bar-track" aria-hidden="true">
                      <span style={{ width: `${sum.brokerage ? Math.round((t.brokerage / sum.brokerage) * 100) : 0}%` }} />
                    </span>
                    <span className="muted">{t.policies} {t.policies === 1 ? 'policy' : 'policies'}{t.effectiveRate != null && ` · ${fmtRate(t.effectiveRate)} of premium`}</span>
                    <strong>{fmtRupees(t.brokerage)}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <div className="facts-bar">
              <label className="select-wrap">
                <span className="visually-hidden">Insurer</span>
                <select value={filter.insurer} onChange={(e) => setFilter({ ...filter, insurer: e.target.value as InsurerId | 'all' })}>
                  <option value="all">All insurers</option>
                  {(Object.keys(INSURERS) as InsurerId[]).map((id) => <option key={id} value={id}>{INSURERS[id].name}</option>)}
                </select>
              </label>
              <label className="select-wrap">
                <span className="visually-hidden">Status</span>
                <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value as PortfolioFilter['status'] })}>
                  <option value="all">All statuses</option>
                  <option value="resolved">Resolved</option>
                  <option value="needs_answer">Needs an answer</option>
                  <option value="other">Unsupported or incomplete</option>
                </select>
              </label>
              <label className="select-wrap">
                <span className="visually-hidden">Policy type</span>
                <select value={filter.policyType ?? 'all'} onChange={(e) => setFilter({ ...filter, policyType: e.target.value })}>
                  <option value="all">All policy types</option>
                  {policyTypes.map((t) => <option key={t} value={t}>{policyTypeLabel(t as never, 'long')}</option>)}
                </select>
              </label>
              {tags.length > 0 && (
                <label className="select-wrap">
                  <span className="visually-hidden">Tag</span>
                  <select value={filter.tag ?? ''} onChange={(e) => setFilter({ ...filter, tag: e.target.value })}>
                    <option value="">All tags</option>
                    {tags.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
              )}
              <label className="date-wrap">
                <span className="muted">From</span>
                <input type="date" value={filter.from ?? ''} max={filter.to || undefined} onChange={(e) => setFilter({ ...filter, from: e.target.value })} />
              </label>
              <label className="date-wrap">
                <span className="muted">To</span>
                <input type="date" value={filter.to ?? ''} min={filter.from || undefined} onChange={(e) => setFilter({ ...filter, to: e.target.value })} />
              </label>
              <a
                className={`button ghost${picked.length >= 2 ? '' : ' disabled'}`}
                href={picked.length >= 2 ? compareHashFor(picked) : undefined}
                aria-disabled={picked.length < 2}
                title={`Tick two to ${MAX_MATRIX} policies in the table to compare them`}
              >
                <Icon name="doc" /> Compare selected{picked.length ? ` (${picked.length}/${MAX_MATRIX})` : ''}
              </a>
              <button className="link" onClick={() => setPicked(shown.slice(0, MAX_MATRIX).map((r) => r.id))} disabled={shown.length < 2} title={`Select the first ${MAX_MATRIX} policies shown`}>Select shown</button>
              {picked.length > 0 && <button className="link" onClick={() => setPicked([])}>Clear selection</button>}
              {filtered && <button className="link" onClick={clear}>Clear filters</button>}
            </div>
            <div className="view-toggle" role="group" aria-label="Table layout">
              <button className={view === 'table' ? 'chip active' : 'chip'} aria-pressed={view === 'table'} onClick={() => setView('table')}>All policies</button>
              <button className={view === 'statement' ? 'chip active' : 'chip'} aria-pressed={view === 'statement'} onClick={() => setView('statement')}>Statement by insurer</button>
            </div>
            {shown.length === 0 ? (
              <p className="muted">No policies match these filters.</p>
            ) : view === 'statement' ? (
              <div className="statement">
                <h2 className="statement-title">Brokerage statement{describeFilter(filter) && ` · ${describeFilter(filter)}`}</h2>
                {groups.map((g) => (
                  <div key={g.insurer ?? 'unknown'} className="statement-group">
                    <h3>{insurerName(g.insurer) ?? 'Not identified'}</h3>
                    <div className="table-scroll">
                      <table className="facts portfolio-table">
                        <thead><tr><th>Policy</th><th>Analysed</th><th className="num">OD</th><th className="num">TP</th><th className="num">Brokerage</th></tr></thead>
                        <tbody>
                          {g.rows.map((r) => (
                            <tr key={r.id}>
                              <th><a href={`#${encodeURIComponent(r.id)}`}>{r.fileName}</a><span className="muted block">{policyTypeLabel(r.policyType as never)}</span></th>
                              <td>{fmtDay(r.createdAt)}</td>
                              <td className="num">{fmtRate(r.odRate)}</td>
                              <td className="num">{fmtRate(r.tpRate)}</td>
                              <td className="num">{r.brokerage == null ? <span className="muted">not settled</span> : fmtRupees(r.brokerage)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot><tr><th colSpan={4}>Subtotal{g.unsettled ? ` (${g.unsettled} not settled)` : ''}</th><td className="num"><strong>{fmtRupees(g.brokerage)}</strong></td></tr></tfoot>
                      </table>
                    </div>
                  </div>
                ))}
                <p className="statement-total"><span>Total expected brokerage</span> <strong>{fmtRupees(sum.brokerage)}</strong></p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="facts portfolio-table">
                  <thead>
                    <tr><th>Policy</th><th>Insurer</th><th>Status</th><th className="num">OD</th><th className="num">TP</th><th className="num">Brokerage</th></tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.id} className={r.needsAnswer ? 'attention' : ''}>
                        <th>
                          <input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.fileName} to compare`} />{' '}
                          <a href={`#${encodeURIComponent(r.id)}`} title={r.fileName}>{r.fileName}</a>
                          <span className="muted block">{[policyTypeLabel(r.policyType as never), fmtDay(r.createdAt)].filter(Boolean).join(' · ')}</span>
                          {r.tags.length > 0 && <span className="h-tags">{r.tags.map((t) => <span key={t} className="tag">{t}</span>)}</span>}
                        </th>
                        <td>{insurerName(r.insurer) ?? '—'}</td>
                        <td><Badge value={r.status} /></td>
                        <td className="num">{fmtRate(r.odRate)}<span className="muted block">{fmtRupees(r.odBrokerage)}</span></td>
                        <td className="num">{fmtRate(r.tpRate)}<span className="muted block">{fmtRupees(r.tpBrokerage)}</span></td>
                        <td className="num"><strong>{fmtRupees(r.brokerage)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </article>
  );
}
