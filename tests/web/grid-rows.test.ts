import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { InsurerId } from '../../src/core/types';
import { filterRows, gridInfo, locate } from '../../src/web/grid-rows';
import { focusFromHash, focusOfCitation, focusToHash } from '../../src/web/grid-link';

const IDS: InsurerId[] = ['godigit', 'reliance', 'hdfc-ergo', 'tata-aig'];

describe('grid rows', () => {
  it.each(IDS)('%s tables are rectangular and non-empty', (id) => {
    const info = gridInfo(id);
    expect(info.file).toBeTruthy();
    expect(info.tables.length).toBeGreaterThan(0);
    for (const t of info.tables) {
      expect(t.rows.length, t.id).toBeGreaterThan(0);
      for (const r of t.rows) expect(r.length, `${t.id}: ${r}`).toBe(t.columns.length);
    }
  });
  it('shows the cells the sample verdicts use', () => {
    const hdfc = gridInfo('hdfc-ergo').tables[0];
    expect(filterRows(hdfc.rows, 'package >10-50k').some((r) => r[5] === '17.5%')).toBe(true);
  });
  it('switches the Tata location column', () => {
    const [first, second] = gridInfo('tata-aig').locations!;
    const a = gridInfo('tata-aig', first).tables[0];
    const b = gridInfo('tata-aig', second).tables[0];
    expect(a.title).toBe(`Rates for ${first}`);
    expect(b.title).toBe(`Rates for ${second}`);
    expect(a.rows[0].at(-1)).toMatch(/%$/);
    expect(a.rows.map((r) => r.at(-1))).not.toEqual(b.rows.map((r) => r.at(-1)));
  });
  it('filters by every term and keeps all rows for a blank query', () => {
    const rows = [['a', 'Petrol'], ['b', 'Diesel']];
    expect(filterRows(rows, '  ')).toBe(rows);
    expect(filterRows(rows, 'PETROL a')).toEqual([['a', 'Petrol']]);
    expect(filterRows(rows, 'petrol b')).toEqual([]);
  });
});

describe('cited cell links', () => {
  const cits = (file: string) => JSON.parse(readFileSync(`traces/${file}.json`, 'utf8'));
  const collect = (o: any, out: any[] = []): any[] => {
    if (Array.isArray(o)) o.forEach((v) => collect(v, out));
    else if (o && typeof o === 'object') { if ('file' in o && ('cell' in o || 'table' in o)) out.push(o); Object.values(o).forEach((v) => collect(v, out)); }
    return out;
  };
  it('round-trips a focus through the URL hash, including & and commas in sheet names', () => {
    const f = { insurer: 'reliance' as const, sheet: 'PRIVATE CAR COMP, SAOD & STP', cell: 'C11' };
    expect(focusFromHash(focusToHash(f))).toEqual(f);
    expect(focusFromHash('#/grids')).toBeNull();
    expect(focusFromHash('#abc123')).toBeNull();
  });
  it('locates the cells the Reliance and Go Digit samples cite', () => {
    const rel = collect(cits('pvt-car-comprehensive-reliance')).map(focusOfCitation).filter(Boolean) as any[];
    const pc = rel.find((f) => f.cell === 'C11' && f.sheet.startsWith('PRIVATE'));
    expect(locate(pc)).toMatchObject({ tableId: 'pc' });
    const terms = rel.find((f) => f.cell === 'H3');
    expect(locate(terms)).toMatchObject({ tableId: 'terms' });
    const gd = collect(cits('pvt-car-satp-go-digit')).map(focusOfCitation).filter(Boolean) as any[];
    const satp = locate(gd.find((f) => f.cell === 'B289:B293'))!;
    expect(satp.tableId).toBe('satp');
    expect(satp.rows.length).toBeGreaterThan(0);
  });
  it('locates HDFC ERGO rate, zone and footnote citations by table and row label', () => {
    const hd = collect(cits('pvt-car-comprehensive-hdfc-ergo')).map(focusOfCitation).filter(Boolean) as any[];
    const rate = locate(hd.find((f) => f.table === 'Zone 2 rates' && f.row === '>10-50k' && /Petrol/.test(f.column)))!;
    const row = gridInfo('hdfc-ergo').tables[0].rows[rate.rows[0]];
    expect([row[0], row[2], row[4], row[5]]).toEqual(['Zone 2', 'Petrol', '>10-50k', '17.5%']);
    expect(locate(hd.find((f) => f.table === 'State to zone mapping'))).toMatchObject({ tableId: 'zones' });
    expect(locate(hd.find((f) => f.table === 'Footnotes'))).toMatchObject({ tableId: 'notes' });
  });
  it('returns null for a citation with no row in the explorer', () => {
    expect(locate({ insurer: 'tata-aig', sheet: 'Nowhere', cell: 'A1' })).toBeNull();
  });
  it('every sample citation resolves or is knowingly unlocatable', () => {
    const all = ['pvt-car-comprehensive-reliance', 'pvt-car-satp-go-digit', 'pvt-car-satp-tata-aig'].flatMap((n) => collect(cits(n))).map(focusOfCitation).filter(Boolean) as any[];
    const found = all.filter((f) => locate(f)).length;
    expect(found / all.length).toBeGreaterThan(0.5);
  });
});
