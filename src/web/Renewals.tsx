import { useMemo, useState } from 'react';
import { fmtDay, fmtRupees, insurerName } from './format';
import { forecastCsv, groupByBucket, renewalForecast, toIcs, toRenewals } from './renewals-data';
import { monthLabel } from './portfolio-data';
import { useAllRuns } from './use-runs';
import { Icon } from './ui';

const todayIso = () => new Date().toLocaleDateString('en-CA'); // local calendar day, YYYY-MM-DD

function downloadCsv(text: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `renewal-pipeline-${todayIso()}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadIcs(text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `policy-renewals-${todayIso()}.ics` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const dueText = (d: number) => (d < 0 ? `${-d} ${d === -1 ? 'day' : 'days'} ago` : d === 0 ? 'Today' : `in ${d} ${d === 1 ? 'day' : 'days'}`);

/** Which analysed policies end soon: grouped by how long is left, with an iCalendar export of the reminders. */
export function Renewals() {
  const [load, reload] = useAllRuns();
  const [showRenewed, setShowRenewed] = useState(false);
  const set = useMemo(() => (load.state === 'ready' ? toRenewals(load.runs, todayIso()) : null), [load]);
  const open = useMemo(() => (set ? set.rows.filter((r) => !r.renewedBy) : []), [set]);
  const shown = showRenewed ? (set?.rows ?? []) : open;
  const groups = useMemo(() => groupByBucket(shown), [shown]);
  const upcoming = open.filter((r) => r.daysLeft >= 0);
  const forecast = useMemo(() => renewalForecast(set?.rows ?? []), [set]);
  const next90 = open.filter((r) => r.daysLeft <= 90);
  const next90Money = Math.round(next90.reduce((n, r) => n + (r.brokerage ?? 0), 0) * 100) / 100;

  return (
    <article className="detail renewals">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="doc" size={20} /></span>
          <div>
            <h1>Renewals</h1>
            <div className="meta">Analysed policies by the date they end</div>
          </div>
        </div>
        <div className="run-actions">
          <button
            className="ghost"
            disabled={!upcoming.length}
            onClick={() => downloadIcs(toIcs(upcoming, new Date().toISOString().replace(/[-:]|\.\d+/g, '')))}
            title="Download an all-day reminder for each policy that has not ended yet, with an alert 14 days before"
          >
            <Icon name="download" /> <span className="hide-sm">Add to calendar (.ics)</span>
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
          <span>Could not load the renewals: {load.message}</span>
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
      {set && set.rows.length === 0 && (
        <div className="card empty">
          <strong>No policy end dates to track yet</strong>
          <p className="muted">Analyse a policy PDF and its end date will appear here.</p>
          <a className="link" href="#">Go to the start screen</a>
        </div>
      )}

      {set && set.rows.length > 0 && (
        <>
          <section className="stat-row" aria-label="Totals">
            <div className={`tile${open.some((r) => r.bucket === 'expired') ? ' ambiguous' : ''}`}>
              <div className="tile-head">Expired</div>
              <div className="stat-big">{open.filter((r) => r.bucket === 'expired').length}</div>
              <div className="tile-applies">No later policy seen for the vehicle</div>
            </div>
            <div className="tile">
              <div className="tile-head">Ending within 30 days</div>
              <div className="stat-big">{open.filter((r) => r.bucket === 'd30').length}</div>
              <div className="tile-applies">Start the renewal now</div>
            </div>
            <div className="tile">
              <div className="tile-head">Brokerage up for renewal</div>
              <div className="stat-big">{fmtRupees(next90Money)}</div>
              <div className="tile-applies">Ending or expired, next 90 days{next90.some((r) => r.brokerage == null) ? `; ${next90.filter((r) => r.brokerage == null).length} not settled` : ''}</div>
            </div>
            <div className="tile">
              <div className="tile-head">Tracked</div>
              <div className="stat-big">{set.rows.length}</div>
              <div className="tile-applies">{set.rows.length - open.length} already renewed</div>
            </div>
          </section>

          <section className="card" aria-label="Renewal pipeline">
            <div className="section-head">
              <h2>Renewal pipeline</h2>
              <button className="ghost" disabled={!forecast.length} onClick={() => downloadCsv(forecastCsv(forecast))} title="Download policies and brokerage per month of expiry as a CSV file">
                <Icon name="download" /> <span className="hide-sm">Export CSV</span>
              </button>
            </div>
            <p className="muted">Brokerage these policies earned, by the month they end: roughly what renewing them on the same terms is worth. Renewed policies are left out.</p>
            {forecast.length === 0 ? <p className="muted">Everything is renewed.</p> : (
              <div className="table-scroll">
                <table className="rev-table">
                  <thead><tr><th>Ends in</th><th>Policies</th><th>Settled brokerage</th><th>Not settled</th></tr></thead>
                  <tbody>
                    {forecast.map((m) => (
                      <tr key={m.month}>
                        <th scope="row">{monthLabel(m.month)}</th>
                        <td>{m.policies}</td>
                        <td>{fmtRupees(m.brokerage)}</td>
                        <td>{m.unsettled ? <a href="#/attention">{m.unsettled} need an answer</a> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <label className="check-row">
            <input type="checkbox" checked={showRenewed} onChange={(e) => setShowRenewed(e.target.checked)} /> Show policies already renewed by a later upload
          </label>

          {groups.length === 0 && <div className="card empty"><strong>Everything is renewed</strong></div>}
          {groups.map((g) => (
            <section className="card" key={g.id} aria-label={g.label}>
              <div className="section-head"><h2>{g.label}</h2><span className="muted">{g.rows.length}</span></div>
              <div className="table-scroll">
                <table className="rev-table renewals-table">
                  <thead><tr><th>Policy</th><th>Insurer</th><th>Vehicle</th><th>Ends</th><th>Time left</th></tr></thead>
                  <tbody>
                    {g.rows.map((r) => (
                      <tr key={r.id}>
                        <th scope="row"><a href={`#${r.id}`}>{r.fileName}</a></th>
                        <td>{insurerName(r.insurer) ?? '—'}</td>
                        <td>{[r.vehicle, r.registration].filter(Boolean).join(' · ') || '—'}</td>
                        <td>{fmtDay(r.policyEnd)}</td>
                        <td>{r.renewedBy ? <a href={`#${r.renewedBy}`}>Renewed</a> : dueText(r.daysLeft)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          {set.undated.length > 0 && (
            <section className="card" aria-label="No end date">
              <div className="section-head"><h2>End date not read</h2><span className="muted">{set.undated.length}</span></div>
              <p className="muted">These policies cannot be tracked. Open one and correct the policy end date.</p>
              <ul className="rev-list">
                {set.undated.map((u) => <li key={u.id}><a href={`#${u.id}`}>{u.fileName}</a></li>)}
              </ul>
            </section>
          )}
        </>
      )}
    </article>
  );
}
