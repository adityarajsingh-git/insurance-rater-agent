import { describe, expect, it } from 'vitest';
import type { InsurerId } from '../../src/core/types';
import { filterRows, gridInfo } from '../../src/web/grid-rows';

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
