// Flattens each insurer's normalised grid JSON into plain tables for the Grid explorer. Pure, so it is unit-tested in Node.
import godigit from '../data/grids/godigit.json';
import hdfc from '../data/grids/hdfc-ergo.json';
import reliance from '../data/grids/reliance.json';
import tata from '../data/grids/tata-aig.json';
import type { InsurerId } from '../core/types';
import type { GridFocus } from './grid-link';

export interface GridTable {
  id: string;
  title: string;
  columns: string[];
  rows: string[][];
}

export interface GridInfo {
  file: string;
  effective: string;
  tables: GridTable[];
  /** Tata AIG rates differ per location column; the explorer shows one location at a time. */
  locations?: string[];
}

const pct = (n: number | null | undefined) => (n == null ? '—' : `${Math.round(n * 100) / 100}%`);
const s = (v: unknown) => (v == null ? '—' : String(v));
const range = (min: number | null, max: number | null) => (max == null ? `${min}+ cc` : `${min}–${max} cc`);
const byNumber = (a: string, b: string) => Number(a) - Number(b);

export const GRID_LOCATIONS_DEFAULT = 'AHMEDABAD';

function godigitInfo(): GridInfo {
  const g = godigit as any;
  return {
    file: g.source.file,
    effective: g.source.effective.label,
    tables: [
      {
        id: 'satp', title: 'Stand-alone TP rates', columns: ['Sheet row', 'Cluster', 'Segment', 'Fuel', 'Engine', 'Age', 'Rate'],
        rows: g.satp.rows.map((r: any) => [s(r.row), r.cluster, r.segment, s(r.fuel), range(r.ccMin, r.ccMax), s(r.age), pct(r.pct)]),
      },
      {
        id: 'notes', title: 'Decline and exclusion notes', columns: ['Cell', 'Note', 'Clusters', 'Effect'],
        rows: g.notes.map((n: any) => [n.cell, n.text, (n.clusters ?? []).join(', '), String(n.effect).replace(/_/g, ' ')]),
      },
    ],
  };
}

function relianceInfo(): GridInfo {
  const r = reliance as any;
  const pcHead = (c: string) => r.pc.text[`${c}2`] ?? c;
  const mainHead = (c: string) => `STP ${r.main.text[`${c}3`] ?? c}`;
  return {
    file: r.source.file,
    effective: r.source.effective.label,
    tables: [
      {
        id: 'pc', title: 'Private car sheet', columns: ['Sheet row', 'Zone', 'Region', ...['C', 'D', 'E', 'F'].map(pcHead)],
        rows: r.pc.rows.map((x: any) => [s(x.row), x.zone, x.label, ...['C', 'D', 'E', 'F'].map((c) => pct(x[c]))]),
      },
      {
        id: 'main', title: 'Main grid, stand-alone TP', columns: ['Sheet row', 'Zone', 'Cluster', 'Region', ...['AR', 'AS', 'AT'].map(mainHead)],
        rows: Object.entries<any>(r.main.rows).sort(([a], [b]) => byNumber(a, b)).map(([row, x]) => [row, x.zone, x.cluster, x.region, ...['AR', 'AS', 'AT'].map((c) => pct(x[c]))]),
      },
      {
        id: 'terms', title: 'Terms noted beside the grid', columns: ['Cell', 'Text'],
        rows: Object.entries<string>(r.pc.text).filter(([c]) => /^H\d+$/.test(c)).sort(([a], [b]) => byNumber(a.slice(1), b.slice(1))).map(([c, t]) => [`PC!${c}`, t]),
      },
    ],
  };
}

function hdfcInfo(): GridInfo {
  const h = hdfc as any;
  return {
    file: h.source.file,
    effective: h.source.effective.text,
    tables: [
      {
        id: 'rates', title: 'Rate card', columns: ['Zone', 'Cover', 'Fuel', 'NCB', 'GWP slab', 'Rate', 'Page'],
        rows: h.rates.map((x: any) => [x.zone, x.category, x.fuel, x.ncb, x.slab, pct(x.percent), s(x.page)]),
      },
      { id: 'zones', title: 'Zone map', columns: ['Region', 'State', 'Place', 'Zone'], rows: h.zoneMap.map((z: any) => [z.region, z.state, z.place, z.zone]) },
      { id: 'notes', title: 'Footnotes', columns: ['Topic', 'Text'], rows: Object.entries<any>(h.footnotes).map(([k, v]) => [k, v.text]) },
    ],
  };
}

function tataInfo(location = GRID_LOCATIONS_DEFAULT): GridInfo {
  const t = tata as any;
  const at = Math.max(0, t.locations.findIndex((l: any) => l.name === location));
  return {
    file: t.source.file,
    effective: t.source.effective.label,
    locations: t.locations.map((l: any) => l.name),
    tables: [
      {
        id: 'rates', title: `Rates for ${t.locations[at].name}`, columns: ['Sheet row', 'Segment', 'Business', 'Fuel', 'Section', 'NCB', 'Add-on', 'Rate'],
        rows: t.rows.map((r: any) => [s(r.row), r.segment, r.businessType, r.fuel, r.section, r.ncb, r.addOn, pct((r.rates[at] ?? 0) * 100)]),
      },
      { id: 'notes', title: 'Grid notes', columns: ['Cell', 'Note'], rows: Object.entries<string>(t.notes).map(([c, n]) => [c, n]) },
    ],
  };
}

export function gridInfo(id: InsurerId, location?: string): GridInfo {
  return { godigit: godigitInfo, reliance: relianceInfo, 'hdfc-ergo': hdfcInfo, 'tata-aig': () => tataInfo(location) }[id]();
}

/** Rows containing every whitespace-separated term, case-insensitively. */
export function filterRows(rows: string[][], query: string): string[][] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return terms.length ? rows.filter((r) => { const hay = r.join(' ').toLowerCase(); return terms.every((t) => hay.includes(t)); }) : rows;
}

const SHEET_TABLES: Record<string, Record<string, string>> = {
  godigit: { '4W SATP': 'satp' },
  reliance: { 'PRIVATE CAR COMP, SAOD & STP': 'pc', "FEB'26 - Grid": 'main' },
  'tata-aig': { Pvtcar: 'rates' },
};

export interface GridHit { tableId: string; rows: number[] }

const cellRows = (cell: string): number[] => {
  const m = /^[A-Z]+(\d+)(?::[A-Z]+(\d+))?$/.exec(cell);
  if (!m) return [];
  const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
  return Array.from({ length: Math.min(b - a + 1, 50) }, (_, i) => a + i);
};

/** Finds the explorer rows a citation points at: note rows by cell, rate rows by sheet row, HDFC rows by table, row label and column. Null when nothing matches. */
export function locate(f: GridFocus): GridHit | null {
  const info = gridInfo(f.insurer);
  const find = (tableId: string, pred: (r: string[]) => boolean): GridHit | null => {
    const t = info.tables.find((x) => x.id === tableId);
    const rows = t ? t.rows.flatMap((r, i) => (pred(r) ? [i] : [])) : [];
    return rows.length ? { tableId, rows } : null;
  };
  if (f.insurer === 'hdfc-ergo') {
    const zone = /^(Zone \d+) rates$/.exec(f.table ?? '');
    if (zone) return find('rates', (r) => r[0] === zone[1] && r[4] === f.row && (!f.column || `${r[1]} / ${r[2]} / ${r[3]}` === f.column));
    if (f.table === 'State to zone mapping') return find('zones', (r) => r[1] === f.row);
    if (f.table === 'Footnotes') return find('notes', (r) => r[0] === f.row);
    return null;
  }
  if (!f.cell) return null;
  const cell = f.cell;
  const sheet = f.sheet ?? '';
  const isCell = ([c]: string[]) => c === cell || c === `${sheet}!${cell}` || (f.insurer === 'reliance' && c === `PC!${cell}`);
  for (const t of info.tables) {
    const hit = t.columns[0] === 'Cell' && find(t.id, isCell);
    if (hit) return hit;
  }
  const tableId = SHEET_TABLES[f.insurer]?.[sheet];
  if (!tableId) return null;
  const rows = cellRows(cell);
  return find(tableId, (r) => rows.includes(Number(r[0])));
}
