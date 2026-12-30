import { useMemo } from 'react';
import { fmtRupees, insurerName } from './format';
import { monthLabel, monthlyTrend, trendToCsv, type PortfolioRow } from './portfolio-data';
import { Icon } from './ui';

function download(csv: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
  Object.assign(document.createElement('a'), { href: url, download: `brokerage-by-month-${new Date().toISOString().slice(0, 10)}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Expected brokerage per analysed-on month as stacked bars split by insurer, with the same numbers in a table and a CSV export. */
export function MonthlyTrend({ rows }: { rows: PortfolioRow[] }) {
  const trend = useMemo(() => monthlyTrend(rows), [rows]);
  const max = Math.max(...trend.map((t) => t.brokerage), 0);
  const insurers = [...new Set(trend.flatMap((t) => t.byInsurer.map((i) => i.insurer)))];
  const cls = (i: string | null) => `seg seg-${i ?? 'unknown'}`;
  return (
    <section className="card">
      <div className="section-head">
        <h2>By month</h2>
        <button className="ghost" onClick={() => download(trendToCsv(trend))} disabled={!trend.length} title="Download month, insurer and brokerage as a CSV file">
          <Icon name="download" /> <span className="hide-sm">Export CSV</span>
        </button>
      </div>
      {trend.length === 0 ? (
        <p className="muted">Nothing matches the filter.</p>
      ) : (
        <>
          <p className="muted trend-note">Months are the day each policy was analysed. Only settled rates add to a bar.</p>
          <ul className="legend" aria-label="Insurers">
            {insurers.map((i) => <li key={i ?? 'unknown'}><span className={cls(i)} aria-hidden="true" /> {insurerName(i) ?? 'Not identified'}</li>)}
          </ul>
          <ul className="trend" aria-label="Expected brokerage by month">
            {trend.map((t) => (
              <li key={t.month}>
                <span>{monthLabel(t.month)}</span>
                <span className="trend-track" aria-hidden="true">
                  <span className="trend-stack" style={{ width: `${max ? Math.max((t.brokerage / max) * 100, t.brokerage ? 2 : 0) : 0}%` }}>
                    {t.byInsurer.filter((i) => i.brokerage > 0).map((i) => <span key={i.insurer ?? 'unknown'} className={cls(i.insurer)} style={{ flexGrow: i.brokerage }} title={`${insurerName(i.insurer) ?? 'Not identified'}: ${fmtRupees(i.brokerage)}`} />)}
                  </span>
                </span>
                <span className="muted">{t.policies} {t.policies === 1 ? 'policy' : 'policies'}</span>
                <strong>{fmtRupees(t.brokerage)}</strong>
              </li>
            ))}
          </ul>
          <details className="trend-detail">
            <summary>Show the numbers per insurer</summary>
            <div className="table-scroll">
              <table className="facts portfolio-table">
                <thead><tr><th>Month</th><th>Insurer</th><th className="num">Brokerage</th></tr></thead>
                <tbody>
                  {trend.flatMap((t) => t.byInsurer.map((i) => (
                    <tr key={`${t.month}-${i.insurer}`}><th>{monthLabel(t.month)}</th><td>{insurerName(i.insurer) ?? 'Not identified'}</td><td className="num">{fmtRupees(i.brokerage)}</td></tr>
                  )))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
