import { useMemo, useState } from 'react';
import type { AnalysisResult } from '../core/types';
import { FACT_LABELS, fmtDate, fmtRate, fmtRupees, fmtValue, rateDisplay, totalBrokerage } from './format';
import { answersBehind, diffAnalyses, type RateChange } from './revision-diff';
import { Badge, Icon } from './ui';

const rateText = (r: RateChange['before']) =>
  r.applicability === 'applicable' ? `${fmtRate(r.ratePercent)} → ${fmtRupees(r.expectedBrokerage)}` : r.applicability.replace(/_/g, ' ');

/** Revisions tab: how the verdict moved with each answer, and a side-by-side diff of any two revisions. */
export function Revisions({ analyses, current, onOpen }: { analyses: AnalysisResult[]; current: number; onOpen: (rev: number) => void }) {
  const last = analyses.length - 1;
  const [a, setA] = useState(Math.max(0, last - 1));
  const [b, setB] = useState(last);
  const diff = useMemo(() => diffAnalyses(analyses[a], analyses[b]), [analyses, a, b]);
  const opts = analyses.map((x, i) => (
    <option key={i} value={i}>Revision {i + 1} · {fmtDate(x.analysedAt)}</option>
  ));

  return (
    <div className="revisions" role="tabpanel">
      <ol className="rev-list">
        {analyses.map((x, i) => {
          const d = i > 0 ? diffAnalyses(analyses[i - 1], x) : null;
          const answers = d ? answersBehind(d) : [];
          const total = totalBrokerage(x.result);
          return (
            <li key={i} className={i === current ? 'rev current' : 'rev'}>
              <div className="rev-head">
                <strong>Revision {i + 1}{i === last ? ' (latest)' : ''}</strong>
                <Badge value={x.result.status} />
                <span className="muted">{fmtDate(x.analysedAt)}</span>
                {i === current ? <span className="muted">· on screen</span> : <button className="link" onClick={() => onOpen(i)}>Open</button>}
              </div>
              <p>
                OD {rateDisplay(x.result.od)} · TP {rateDisplay(x.result.tp)}
                {total != null && <> · expected brokerage <strong>{fmtRupees(total)}</strong></>}
              </p>
              {d && (
                <p className="muted">
                  {answers.length
                    ? <>After you set {answers.map((f) => `${FACT_LABELS[f.key]} to ${fmtValue(f.after, f.key)}`).join(', ')}. </>
                    : d.changed ? 'Re-analysed. ' : 'Re-analysed with no change. '}
                  {d.rates.length > 0 && <>The rate changed.</>}
                  {d.changed && !d.rates.length && 'The rate did not change.'}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <h3 className="rev-compare-title">Compare two revisions</h3>
      <div className="rev-pickers">
        <label className="select-wrap"><span className="visually-hidden">From revision</span><select value={a} onChange={(e) => setA(Number(e.target.value))}>{opts}</select></label>
        <Icon name="chevron" />
        <label className="select-wrap"><span className="visually-hidden">To revision</span><select value={b} onChange={(e) => setB(Number(e.target.value))}>{opts}</select></label>
      </div>
      {a === b ? (
        <p className="muted">Pick two different revisions to see what changed.</p>
      ) : !diff.changed ? (
        <p className="muted">Revision {a + 1} and revision {b + 1} give identical facts, rates and trace.</p>
      ) : (
        <>
          <table className="rev-table">
            <caption className="visually-hidden">Differences between revision {a + 1} and revision {b + 1}</caption>
            <thead><tr><th>Item</th><th>Revision {a + 1}</th><th>Revision {b + 1}</th></tr></thead>
            <tbody>
              {diff.statusBefore !== diff.statusAfter && (
                <tr><th scope="row">Status</th><td><Badge value={diff.statusBefore} /></td><td><Badge value={diff.statusAfter} /></td></tr>
              )}
              {diff.rates.map((r) => (
                <tr key={r.part}><th scope="row">{r.part.toUpperCase()} rate and brokerage</th><td>{rateText(r.before)}</td><td>{rateText(r.after)}</td></tr>
              ))}
              {diff.brokerageBefore !== diff.brokerageAfter && (
                <tr><th scope="row">Total brokerage</th><td>{fmtRupees(diff.brokerageBefore)}</td><td>{fmtRupees(diff.brokerageAfter)}</td></tr>
              )}
              {diff.facts.map((f) => (
                <tr key={f.key}>
                  <th scope="row">{FACT_LABELS[f.key]}</th>
                  <td>{fmtValue(f.before, f.key)} <span className="muted">({f.beforeStatus})</span></td>
                  <td>{fmtValue(f.after, f.key)} <span className="muted">({f.afterStatus})</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          {(diff.traceAdded.length > 0 || diff.traceRemoved.length > 0) && (
            <div className="rev-trace">
              <strong>Trace steps</strong>
              <ul>
                {diff.traceRemoved.map((t) => <li key={`r${t}`}><span className="rev-tag bad">only in {a + 1}</span> {t}</li>)}
                {diff.traceAdded.map((t) => <li key={`a${t}`}><span className="rev-tag good">only in {b + 1}</span> {t}</li>)}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
