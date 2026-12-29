import { useEffect, useMemo, useState } from 'react';
import type { RunRecord, RunSummary } from '../server/runs';
import { FACT_LABELS, fmtRate, fmtRupees, fmtValue, insurerName, rateDisplay } from './format';
import { api } from './lib';
import { compareHash, compareRuns, compareToCsv } from './run-compare';
import { Badge, Citations, Icon } from './ui';

function download(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Load = { state: 'idle' } | { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; a: RunRecord; b: RunRecord };

/** Two different analyses side by side: what differs in the facts, the rates, and which grid cells each verdict cites. */
export function Compare({ a, b }: { a: string; b: string }) {
  const [list, setList] = useState<RunSummary[] | null>(null);
  const [load, setLoad] = useState<Load>({ state: 'idle' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api.list().then(setList, () => setList([]));
  }, []);

  useEffect(() => {
    if (!a || !b || a === b) return setLoad({ state: 'idle' });
    let live = true;
    setLoad({ state: 'loading' });
    Promise.all([api.get(a), api.get(b)]).then(
      ([ra, rb]) => live && setLoad({ state: 'ready', a: ra, b: rb }),
      (e: Error) => live && setLoad({ state: 'error', message: e.message }),
    );
    return () => {
      live = false;
    };
  }, [a, b, attempt]);

  const cmp = useMemo(() => (load.state === 'ready' ? compareRuns(load.a, load.b) : null), [load]);
  const go = (na: string, nb: string) => (location.hash = compareHash(na, nb));
  const options = (list ?? []).filter((s) => s.resultStatus);
  const picker = (label: string, value: string, set: (v: string) => void) => (
    <label className="select-wrap">
      <span className="visually-hidden">{label}</span>
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{label}…</option>
        {options.map((s) => (
          <option key={s.id} value={s.id}>{s.fileName}{s.insurer ? ` · ${insurerName(s.insurer)}` : ''}</option>
        ))}
      </select>
    </label>
  );
  const ra = load.state === 'ready' ? load.a : null;
  const rb = load.state === 'ready' ? load.b : null;

  return (
    <article className="detail compare">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="grid" size={20} /></span>
          <div>
            <h1>Compare analyses</h1>
            <div className="meta">Two different policies side by side: facts, rates and cited grid cells</div>
          </div>
        </div>
        {cmp && ra && rb && (
          <div className="run-actions">
            <button className="ghost" onClick={() => download(compareToCsv(ra, rb, cmp), `comparison-${ra.id}-${rb.id}.csv`)} title="Download this comparison as a CSV file">
              <Icon name="download" /> <span className="hide-sm">Export CSV</span>
            </button>
            <button className="ghost" onClick={() => window.print()} title="Print this comparison">
              <Icon name="print" /> <span className="hide-sm">Print</span>
            </button>
          </div>
        )}
      </header>

      <div className="rev-pickers">
        {picker('First analysis', a, (v) => go(v, b))}
        <button className="icon-button" onClick={() => go(b, a)} disabled={!a && !b} aria-label="Swap the two analyses" title="Swap">
          <Icon name="chevron" />
        </button>
        {picker('Second analysis', b, (v) => go(a, v))}
      </div>

      {list && !options.length && <p className="muted">No analysed policies yet. Upload one, then come back to compare.</p>}
      {load.state === 'idle' && (list?.length ?? 1) > 0 && (
        <p className="muted">{a && a === b ? 'Pick two different analyses to compare.' : 'Pick two analyses to see what differs between them.'}</p>
      )}
      {load.state === 'loading' && <p className="muted" role="status">Loading both analyses…</p>}
      {load.state === 'error' && (
        <div className="alert error" role="alert">
          <Icon name="bad" /><span>Could not load them: {load.message}</span>
          <button className="link" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
        </div>
      )}
      {ra && rb && !cmp && <p className="muted">{[ra, rb].filter((r) => !r.analyses.length).map((r) => r.fileName).join(' and ')} has no analysis yet, so there is nothing to compare.</p>}

      {ra && rb && cmp && (
        <>
          {!cmp.sameInsurer && <p className="muted">These two policies are with different insurers, so they are rated against different grids and share no cited cells.</p>}
          <table className="rev-table">
            <caption className="visually-hidden">Differences between {ra.fileName} and {rb.fileName}</caption>
            <thead><tr><th>Item</th><th><a href={`#${ra.id}`}>{ra.fileName}</a></th><th><a href={`#${rb.id}`}>{rb.fileName}</a></th></tr></thead>
            <tbody>
              <tr><th scope="row">Status</th><td><Badge value={cmp.statusA} /></td><td><Badge value={cmp.statusB} /></td></tr>
              {(['od', 'tp'] as const).map((p) => (
                <tr key={p}>
                  <th scope="row">{p.toUpperCase()} rate</th>
                  <td>{rateDisplay(ra.analyses.at(-1)!.result[p])}</td>
                  <td>{rateDisplay(rb.analyses.at(-1)!.result[p])}</td>
                </tr>
              ))}
              {cmp.rates.map((r) => (
                <tr key={`b${r.part}`}>
                  <th scope="row">{r.part.toUpperCase()} brokerage</th>
                  <td>{fmtRupees(r.before.expectedBrokerage)} <span className="muted">on {fmtRupees(r.before.premiumBase)} at {fmtRate(r.before.ratePercent)}</span></td>
                  <td>{fmtRupees(r.after.expectedBrokerage)} <span className="muted">on {fmtRupees(r.after.premiumBase)} at {fmtRate(r.after.ratePercent)}</span></td>
                </tr>
              ))}
              <tr><th scope="row">Total brokerage</th><td>{fmtRupees(cmp.brokerageA)}</td><td>{fmtRupees(cmp.brokerageB)}</td></tr>
              {cmp.facts.map((f) => (
                <tr key={f.key}><th scope="row">{FACT_LABELS[f.key]}</th><td>{fmtValue(f.before, f.key)}</td><td>{fmtValue(f.after, f.key)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="muted">{cmp.facts.length ? `${cmp.facts.length} facts differ; ` : 'No facts differ; '}{cmp.sameFacts} are the same.</p>

          <h3 className="rev-compare-title">Cited grid cells</h3>
          {cmp.cells.map((c) => (
            <div key={c.part} className="rev-trace">
              <strong>{c.part.toUpperCase()}</strong>
              {!c.shared.length && !c.onlyA.length && !c.onlyB.length ? <p className="muted">Neither verdict cites a cell.</p> : (
                <ul>
                  {c.shared.length > 0 && <li><span className="rev-tag good">both</span> <Citations items={c.shared} /></li>}
                  {c.onlyA.length > 0 && <li><span className="rev-tag bad">only {ra.fileName}</span> <Citations items={c.onlyA} /></li>}
                  {c.onlyB.length > 0 && <li><span className="rev-tag bad">only {rb.fileName}</span> <Citations items={c.onlyB} /></li>}
                </ul>
              )}
            </div>
          ))}
        </>
      )}
    </article>
  );
}
