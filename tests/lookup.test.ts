// The PDF-free lookup must give the same rate as the policy flow when fed that policy's facts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../src/core/agent';
import { getFact } from '../src/core/extract/common';
import { LOOKUP_KEYS, compareInsurers, lookupRate, type LookupForm } from '../src/core/lookup';
import type { PageText } from '../src/core/types';

const SAMPLES: [string, string][] = [
  ['pvt-car-satp-go-digit', 'godigit'],
  ['pvt-car-comprehensive-reliance', 'reliance'],
  ['pvt-car-comprehensive-hdfc-ergo', 'hdfc-ergo'],
  ['pvt-car-satp-tata-aig', 'tata-aig'],
];

describe('lookupRate', () => {
  for (const [name, insurer] of SAMPLES) {
    it(`${insurer}: facts typed in reproduce the policy's rates`, () => {
      const pages: PageText[] = JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8'));
      const ref = analyse(pages);
      const form: LookupForm = { insurer };
      for (const k of LOOKUP_KEYS) {
        const v = getFact(ref.facts, k).value;
        if (v != null) form[k] = String(v);
      }
      const out = lookupRate(form);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      const r = out.analysis.result;
      expect(r.status).toBe(ref.result.status);
      expect(r.od.ratePercent).toBe(ref.result.od.ratePercent);
      expect(r.tp.ratePercent).toBe(ref.result.tp.ratePercent);
      expect(r.od.expectedBrokerage).toBe(ref.result.od.expectedBrokerage);
      expect(r.trace[0].title).toBe('Manual lookup');
    });
  }

  it('asks for what is missing instead of guessing', () => {
    const out = lookupRate({ insurer: 'hdfc-ergo', policyType: 'package', fuel: 'petrol', rtoCode: 'HR26', policyStart: '2026-01-10', ncbPercent: '0', businessType: 'renewal' });
    expect(out.ok && out.analysis.result.status).toBe('ambiguous');
  });

  it('rejects a missing insurer, a bad RTO and a non-numeric cc', () => {
    expect(lookupRate({}).ok).toBe(false);
    expect(lookupRate({ insurer: 'reliance', rtoCode: 'ZZ99' }).ok).toBe(false);
    const bad = lookupRate({ insurer: 'reliance', cc: 'abc' });
    expect(!bad.ok && bad.error).toContain('not a number');
  });

  it('never throws on an empty form for a chosen insurer', () => {
    for (const [, insurer] of SAMPLES) expect(() => lookupRate({ insurer })).not.toThrow();
  });
});

describe('compareInsurers', () => {
  it('rates the risk at all four insurers and never throws on an empty form', () => {
    expect(compareInsurers({}).map((c) => c.insurer).sort()).toEqual(['godigit', 'hdfc-ergo', 'reliance', 'tata-aig']);
  });

  it('puts the highest settled brokerage first and unsettled rows last', () => {
    const form: LookupForm = { policyType: 'satp', businessType: 'renewal', fuel: 'petrol', cc: '1197', rtoCode: 'DL-9', vehicleAgeYears: '3', ncbPercent: '20', policyStart: '2026-03-10', 'premium.netTp': '3416', 'premium.netPremium': '2154' };
    const rows = compareInsurers(form);
    expect(rows[0].insurer).toBe('tata-aig');
    expect(rows[0].brokerage).toBe(818.52);
    const money = rows.map((r) => r.brokerage);
    const settled = money.filter((m) => m != null) as number[];
    expect(money.slice(0, settled.length)).toEqual(settled);
    expect([...settled].sort((a, b) => b - a)).toEqual(settled);
  });
});
