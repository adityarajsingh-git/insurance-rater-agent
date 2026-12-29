import { useMemo, useState } from 'react';
import type { AnalysisResult, FactKey } from '../core/types';
import { WHATIF_KEYS, whatIf } from '../core/whatif';
import { getFact } from '../core/extract/common';
import { FACT_INPUTS, FACT_LABELS, fmtRupees, fmtValue, rateDisplay, toInputValue } from './format';
import { diffAnalyses } from './revision-diff';
import { Badge, Icon } from './ui';

type Props = { analysis: AnalysisResult; canSave: boolean; onSave: (o: Partial<Record<FactKey, string>>) => void };

/** What-if tab: change a few facts, see the rate they would give next to the saved one. Nothing is stored until "Save as answer". */
export default function WhatIf({ analysis, canSave, onSave }: Props) {
  const current = (k: FactKey) => toInputValue(getFact(analysis.facts, k).value, FACT_INPUTS[k]!);
  const [form, setForm] = useState<Partial<Record<FactKey, string>>>({});
  const changes = useMemo(() => Object.fromEntries(Object.entries(form).filter(([k, v]) => (v ?? '').trim() !== current(k as FactKey))) as Partial<Record<FactKey, string>>, [form, analysis]);
  const dirty = Object.keys(changes).length > 0;
  const out = useMemo(() => (dirty ? whatIf(analysis, changes) : null), [dirty, changes, analysis]);
  const diff = useMemo(() => (out?.ok ? diffAnalyses(analysis, out.analysis) : null), [out, analysis]);

  return (
    <div className="whatif" role="tabpanel">
      <p className="muted">Try a different fuel, engine size, NCB, RTO or slab and preview the rate. The saved analysis is not changed.</p>
      <form className="lookup-form whatif-form" onSubmit={(e) => e.preventDefault()} aria-label="What-if changes">
        {WHATIF_KEYS.map((k) => {
          const input = FACT_INPUTS[k]!;
          const id = `wi-${k}`;
          const value = form[k] ?? current(k);
          const set = (v: string) => setForm((f) => ({ ...f, [k]: v }));
          return (
            <label className={`field${k in changes ? ' changed' : ''}`} key={k} htmlFor={id}>
              <span>{FACT_LABELS[k]}</span>
              {input.kind === 'select' ? (
                <select id={id} value={value} onChange={(e) => set(e.target.value)}>
                  <option value="">Not set</option>
                  {input.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <input id={id} className="text-input" inputMode={input.kind === 'number' ? 'decimal' : undefined} value={value} onChange={(e) => set(e.target.value)} />
              )}
            </label>
          );
        })}
      </form>

      {!dirty && <p className="empty-note">Change a value above to see what it would do to the rate.</p>}
      {out && !out.ok && <div className="alert error" role="alert"><Icon name="bad" /><span>{out.error}</span></div>}
      {out?.ok && diff && (
        <div role="status">
          <table className="rev-table">
            <caption className="visually-hidden">Saved result compared with the what-if preview</caption>
            <thead><tr><th>Item</th><th>Saved</th><th>What if</th></tr></thead>
            <tbody>
              <tr><th scope="row">Status</th><td><Badge value={diff.statusBefore} /></td><td><Badge value={diff.statusAfter} /></td></tr>
              <tr><th scope="row">OD rate</th><td>{rateDisplay(analysis.result.od)}</td><td>{rateDisplay(out.analysis.result.od)}</td></tr>
              <tr><th scope="row">TP rate</th><td>{rateDisplay(analysis.result.tp)}</td><td>{rateDisplay(out.analysis.result.tp)}</td></tr>
              <tr><th scope="row">Total brokerage</th><td>{fmtRupees(diff.brokerageBefore)}</td><td><strong>{fmtRupees(diff.brokerageAfter)}</strong></td></tr>
              {Object.keys(changes).map((k) => (
                <tr key={k}><th scope="row">{FACT_LABELS[k as FactKey]}</th><td>{fmtValue(current(k as FactKey) || null, k)}</td><td>{fmtValue(changes[k as FactKey], k)}</td></tr>
              ))}
            </tbody>
          </table>
          {out.analysis.result.questions.length > 0 && <p className="muted">The preview still needs: {out.analysis.result.questions.map((q) => q.question).join(' ')}</p>}
          <div className="whatif-actions">
            {canSave && <button className="primary" onClick={() => (onSave(changes), setForm({}))}>Save as answer</button>}
            <button className="ghost" onClick={() => setForm({})}>Reset</button>
          </div>
        </div>
      )}
    </div>
  );
}
