import { useMemo, useState } from 'react';
import { LOOKUP_KEYS, compareInsurers, lookupRate, type LookupForm } from '../core/lookup';
import type { FactKey, FactOverrides } from '../core/types';
import { FACT_INPUTS, INSURERS, fmtRupees, rateDisplay } from './format';
import { Questions, Trace, Verdict } from './RunDetail';
import { Badge, Icon } from './ui';

const LABELS: Record<(typeof LOOKUP_KEYS)[number], string> = {
  policyType: 'Policy type', businessType: 'Business type', fuel: 'Fuel', cngLpgKit: 'CNG/LPG kit', cc: 'Engine cc',
  rtoCode: 'RTO code (e.g. DL-9)', rtoLocation: 'RTO location / city', vehicleAgeYears: 'Vehicle age (years)', ncbPercent: 'NCB %',
  make: 'Make', model: 'Model', policyStart: 'Policy start', gwpSlab: 'GWP slab (broker)',
  'premium.netOd': 'Net OD premium (₹)', 'premium.netTp': 'Net TP premium (₹)', 'premium.netPremium': 'Net premium (₹)',
};

const ALL = 'all'; // the insurer select's "compare every insurer" choice
const today = () => new Date().toISOString().slice(0, 10);
const initial = (): LookupForm => ({ insurer: '', policyStart: today() });

/** Rate lookup without a policy: type the risk facts, get the same cited verdict the PDF flow gives. */
export function Lookup() {
  const [form, setForm] = useState<LookupForm>(initial);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const all = form.insurer === ALL;
  const outcome = useMemo(() => (form.insurer && !all ? lookupRate(form) : null), [form, all]);
  const rows = useMemo(() => (all ? compareInsurers(form) : []), [form, all]);
  const analysis = outcome?.ok ? outcome.analysis : null;
  const [showTrace, setShowTrace] = useState(false);

  const onAnswer = (o: FactOverrides) =>
    setForm((f) => ({ ...f, ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) }));

  return (
    <article className="detail lookup">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="search" size={20} /></span>
          <div>
            <h1>Rate lookup</h1>
            <div className="meta">Check a grid rate from the risk details, no policy PDF needed</div>
          </div>
        </div>
        <div className="run-actions">
          <button className="ghost" onClick={() => setForm(initial())}>Clear form</button>
        </div>
      </header>

      <form className="card lookup-form" onSubmit={(e) => e.preventDefault()} aria-label="Risk details">
        <label className="field wide">
          <span>Insurer</span>
          <select value={form.insurer ?? ''} onChange={(e) => set('insurer', e.target.value)}>
            <option value="">Choose an insurer…</option>
            <option value={ALL}>Compare all insurers</option>
            {Object.entries(INSURERS).map(([id, m]) => <option key={id} value={id}>{m.name} · {m.gridKind}</option>)}
          </select>
        </label>
        {LOOKUP_KEYS.map((k) => {
          const input = FACT_INPUTS[k as FactKey] ?? { kind: 'text' as const };
          const id = `lk-${k}`;
          return (
            <label className="field" key={k} htmlFor={id}>
              <span>{LABELS[k]}</span>
              {input.kind === 'select' ? (
                <select id={id} value={form[k] ?? ''} onChange={(e) => set(k, e.target.value)}>
                  <option value="">Not sure</option>
                  {input.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <input
                  id={id}
                  className="text-input"
                  type={input.kind === 'date' ? 'date' : 'text'}
                  inputMode={input.kind === 'number' ? 'decimal' : undefined}
                  value={form[k] ?? ''}
                  onChange={(e) => set(k, e.target.value)}
                />
              )}
            </label>
          );
        })}
        <p className="muted wide">Leave a field blank if you don't know it. The agent asks for what it needs rather than guessing.</p>
      </form>

      {!form.insurer && (
        <div className="card empty">
          <strong>Choose an insurer to start</strong>
          <p className="muted">The rate appears here as you fill in the details, with the grid cells it comes from.</p>
        </div>
      )}
      {all && (
        <section className="card" aria-label="Insurer comparison">
          <div className="table-scroll">
            <table className="rev-table compare-insurers">
              <caption className="muted">Same risk at every insurer, most brokerage first</caption>
              <thead><tr><th>Insurer</th><th>Status</th><th>OD rate</th><th>TP rate</th><th>Brokerage</th><th><span className="sr-only">Open</span></th></tr></thead>
              <tbody>
                {rows.map(({ insurer, outcome: o, brokerage }) => {
                  const r = o.ok ? o.analysis.result : null;
                  return (
                    <tr key={insurer}>
                      <th scope="row">{INSURERS[insurer].name}</th>
                      <td>{r ? <Badge value={r.status} /> : <span className="muted">{o.ok ? '' : o.error}</span>}</td>
                      <td>{r ? rateDisplay(r.od) : '—'}</td>
                      <td>{r ? rateDisplay(r.tp) : '—'}</td>
                      <td className="num">{fmtRupees(brokerage)}</td>
                      <td><button className="ghost" onClick={() => set('insurer', insurer)} aria-label={`Open the ${INSURERS[insurer].name} verdict`}>Open</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted">
            {rows.every((r) => r.brokerage == null)
              ? 'No insurer has a settled rupee amount yet. Fill in the risk and the net OD / TP premium; "Open" shows what each insurer still needs.'
              : 'Rupee amounts need the net premium bases; an insurer that still needs a fact is listed after the settled ones.'}
          </p>
        </section>
      )}
      {outcome && !outcome.ok && (
        <div className="alert error" role="alert"><Icon name="bad" /><span>{outcome.error}</span></div>
      )}
      {analysis && (
        <>
          <Verdict result={analysis.result} />
          {analysis.result.questions.length > 0 && (
            <Questions key={analysis.result.questions.map((q) => q.fact).join()} questions={analysis.result.questions} busy={false} onAnswer={onAnswer} />
          )}
          <section className="card tabs-card">
            <button className="link" aria-expanded={showTrace} onClick={() => setShowTrace(!showTrace)}>
              {showTrace ? 'Hide' : 'Show'} decision trace ({analysis.result.trace.length} steps)
            </button>
            {showTrace && <Trace result={analysis.result} />}
          </section>
        </>
      )}
    </article>
  );
}
