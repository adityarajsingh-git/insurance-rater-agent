import { useMemo, useState } from 'react';
import { fmtDay, fmtRupees, insurerName } from './format';
import { loadTarget, parseTarget, saveTarget, summarise, targetProgress } from './dashboard-data';
import { monthLabel } from './portfolio-data';
import { useAllRuns } from './use-runs';
import { Badge, Icon } from './ui';

/** At-a-glance numbers on the start screen, with a monthly brokerage target kept in this browser. */
export function Dashboard() {
  const [load, reload] = useAllRuns();
  const [target, setTarget] = useState(loadTarget);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [bad, setBad] = useState(false);
  const d = useMemo(() => (load.state === 'ready' ? summarise(load.runs, new Date().toLocaleDateString('en-CA')) : null), [load]);

  if (load.state === 'loading') return <p className="muted" role="status" aria-busy="true">Loading your numbers…</p>;
  if (load.state === 'error') return <div className="alert warn" role="status"><Icon name="warn" /><span>Could not load your numbers: {load.message}</span><button className="link" onClick={() => reload()}>Try again</button></div>;
  if (!d || d.policies === 0) return null;

  const progress = target ? targetProgress(target, d.month.brokerage) : null;
  const save = () => {
    if (!draft.trim()) (setTarget(null), saveTarget(null), setEditing(false), setBad(false));
    else {
      const n = parseTarget(draft);
      if (n == null) return setBad(true);
      setTarget(n);
      saveTarget(n);
      setEditing(false);
      setBad(false);
    }
  };

  return (
    <section className="dash" aria-label="At a glance">
      <div className="section-head"><h2>At a glance</h2><span className="muted">{d.policies} {d.policies === 1 ? 'policy' : 'policies'} analysed</span></div>
      <div className="stat-row">
        <a className="tile dash-tile" href="#/portfolio"><div className="tile-head">Expected brokerage</div><div className="stat-big">{fmtRupees(d.brokerage)}</div><div className="tile-applies">All settled policies · Portfolio</div></a>
        <a className="tile dash-tile" href="#/attention"><div className="tile-head">Need your answer</div><div className="stat-big">{d.needAttention}</div><div className="tile-applies">{d.needAttention ? 'Open Needs attention' : 'Nothing waiting'}</div></a>
        <a className="tile dash-tile" href="#/renewals"><div className="tile-head">Renewals within 30 days</div><div className="stat-big">{d.renewalsDue}</div><div className="tile-applies">{d.renewalsExpired ? `${d.renewalsExpired} already expired` : 'None expired'}</div></a>
      </div>

      <div className="card dash-target">
        <div className="section-head">
          <h3>{monthLabel(d.month.month)} target</h3>
          {!editing && <button className="ghost" onClick={() => (setDraft(target ? String(target) : ''), setBad(false), setEditing(true))}>{target ? 'Change target' : 'Set a target'}</button>}
        </div>
        {editing ? (
          <form onSubmit={(e) => (e.preventDefault(), save())} className="dash-form">
            <label className="field"><span className="muted">Brokerage to earn this month (₹); leave empty to remove</span>
              <input className="text-input" inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} aria-invalid={bad} autoFocus />
            </label>
            <button className="primary" type="submit">Save</button>
            <button type="button" className="ghost" onClick={() => setEditing(false)}>Cancel</button>
            {bad && <span className="dash-bad" role="alert">Enter an amount like 50000.</span>}
          </form>
        ) : progress ? (
          <>
            <p><strong>{fmtRupees(d.month.brokerage)}</strong> of {fmtRupees(target)} · {progress.percent}%{progress.met ? ' · target met' : ` · ${fmtRupees(progress.remaining)} to go`}</p>
            <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, progress.percent)} aria-label="Progress to the monthly target"><span style={{ width: `${Math.min(100, progress.percent)}%` }} /></span>
            <p className="muted">Counts settled brokerage of policies analysed this month ({d.month.policies}).</p>
          </>
        ) : <p className="muted">Set a monthly brokerage target to see how far this month's analyses get you. It is saved in this browser.</p>}
      </div>

      <div className="card">
        <div className="section-head"><h3>Latest analyses</h3><a className="link" href="#/portfolio">All in Portfolio</a></div>
        <ul className="dash-latest">
          {d.latest.map((r) => (
            <li key={r.id}>
              <a href={`#${r.id}`}>{r.fileName}</a>
              <span className="muted">{insurerName(r.insurer)} · {fmtDay(r.createdAt)}</span>
              <Badge value={r.status} />
              <span>{r.brokerage == null ? '—' : fmtRupees(r.brokerage)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
