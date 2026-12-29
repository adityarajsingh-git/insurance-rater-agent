import { useEffect, useMemo, useRef, useState } from 'react';
import type { InsurerId } from '../core/types';
import { INSURERS } from './format';
import { focusFromHash, type GridFocus } from './grid-link';
import { GRID_LOCATIONS_DEFAULT, filterRows, gridInfo, locate } from './grid-rows';
import { Icon } from './ui';

const PAGE = 200;

/** Browse each insurer's normalised grid, table by table, with search. The rows are what the resolvers read. */
export function GridExplorer() {
  const [insurer, setInsurer] = useState<InsurerId>('godigit');
  const [tableId, setTableId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState(GRID_LOCATIONS_DEFAULT);
  const [limit, setLimit] = useState(PAGE);

  const [focus, setFocus] = useState<GridFocus | null>(() => focusFromHash(window.location.hash));
  const hit = useMemo(() => (focus ? locate(focus) : null), [focus]);
  const hitRows = useMemo(() => new Set(hit?.rows), [hit]);
  const firstHit = useRef<HTMLTableRowElement>(null);

  // `#/grids?i=…` comes from a cited cell: jump to its table, show it, and keep the rest of the table one click away.
  useEffect(() => {
    const onHash = () => setFocus(focusFromHash(window.location.hash));
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (!focus) return;
    setInsurer(focus.insurer);
    setTableId(hit?.tableId ?? null);
    setQuery('');
    setLimit(Math.max(PAGE, (hit ? hit.rows[hit.rows.length - 1] : 0) + 1));
  }, [focus, hit]);
  useEffect(() => { firstHit.current?.scrollIntoView({ block: 'center' }); }, [focus, hit, tableId, query]);

  const info = useMemo(() => gridInfo(insurer, location), [insurer, location]);
  const table = info.tables.find((t) => t.id === tableId) ?? info.tables[0];
  const rows = useMemo(() => filterRows(table.rows, query), [table, query]);
  const reset = () => setLimit(PAGE);

  return (
    <article className="detail grids">
      <header className="run-head">
        <div className="run-title">
          <span className="file-icon" aria-hidden="true"><Icon name="grid" size={20} /></span>
          <div>
            <h1>Grid explorer</h1>
            <div className="meta">The rate cells each insurer's grid gives, as the agent reads them</div>
          </div>
        </div>
      </header>

      {focus && (
        <div className={`alert ${hit ? 'info' : 'warn'} grid-focus`} role="status">
          <Icon name={hit ? 'search' : 'warn'} />
          <span>
            {hit
              ? `Showing the ${hit.rows.length === 1 ? 'row' : `${hit.rows.length} rows`} a verdict cited, highlighted below.`
              : 'That cited cell is not a row in this table view, so the insurer\'s grid is shown unfiltered.'}
          </span>
          <button className="link" onClick={() => { window.location.hash = '/grids'; }}>Clear</button>
        </div>
      )}

      <section className="card grid-controls">
        <label className="field">
          <span>Insurer</span>
          <select value={insurer} onChange={(e) => { setInsurer(e.target.value as InsurerId); setTableId(null); setQuery(''); reset(); }}>
            {Object.entries(INSURERS).map(([id, m]) => <option key={id} value={id}>{m.name} · {m.gridKind}</option>)}
          </select>
        </label>
        {info.locations && (
          <label className="field">
            <span>Location column</span>
            <select value={location} onChange={(e) => setLocation(e.target.value)}>
              {info.locations.map((l) => <option key={l}>{l}</option>)}
            </select>
          </label>
        )}
        <p className="muted grid-source">
          <span className="mono">{info.file.split('/').pop()}</span> · in force: {info.effective}
        </p>
      </section>

      <section className="card tabs-card">
        <div className="tabs" role="tablist">
          {info.tables.map((t) => (
            <button key={t.id} role="tab" aria-selected={t === table} className={t === table ? 'active' : ''} onClick={() => { setTableId(t.id); setQuery(''); reset(); }}>
              {t.id === 'rates' && info.locations ? 'Rates' : t.title} <span className="count">{t.rows.length}</span>
            </button>
          ))}
        </div>
        <div className="grid-body" role="tabpanel">
          <div className="grid-search">
            <label className="search">
              <Icon name="search" size={16} />
              <input type="search" value={query} placeholder={`Search ${table.rows.length} rows, e.g. petrol 1000`} onChange={(e) => { setQuery(e.target.value); reset(); }} aria-label="Search the grid" />
            </label>
            <span className="muted" role="status">{rows.length === table.rows.length ? `${rows.length} rows` : `${rows.length} of ${table.rows.length} rows`}</span>
          </div>
          {rows.length === 0 ? (
            <p className="muted grid-empty">No row matches "{query}". Try fewer words.</p>
          ) : (
            <div className="grid-scroll" tabIndex={0} aria-label={table.title}>
              <table className="grid-table">
                <caption className="visually-hidden">{table.title}</caption>
                <thead><tr>{table.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
                <tbody>
                  {rows.slice(0, limit).map((r, i) => {
                    const cited = !!hit && insurer === focus?.insurer && table.id === hit.tableId && !query && hitRows.has(i);
                    return (
                      <tr key={i} className={cited ? 'cited' : undefined} ref={cited && i === hit!.rows[0] ? firstHit : undefined} aria-label={cited ? 'Cited by the verdict' : undefined}>
                        {r.map((c, j) => <td key={j}>{c}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > limit && (
            <button className="ghost grid-more" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more of {rows.length - limit} remaining</button>
          )}
        </div>
      </section>
    </article>
  );
}
