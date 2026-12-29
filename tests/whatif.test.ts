import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../src/core/agent';
import { whatIf } from '../src/core/whatif';
import type { PageText } from '../src/core/types';

const base = (name: string) => analyse(JSON.parse(readFileSync(`tests/fixtures/ocr/${name}.json`, 'utf8')) as PageText[]);

describe('whatIf', () => {
  it('with no changes reproduces the saved verdict and labels the trace', () => {
    const ref = base('pvt-car-comprehensive-reliance');
    const out = whatIf(ref, {});
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.analysis.result.od.ratePercent).toBe(ref.result.od.ratePercent);
    expect(out.analysis.result.trace[0].title).toBe('What-if preview');
  });
  it('resolves the HDFC ERGO slab question as a preview and leaves the base untouched', () => {
    const ref = base('pvt-car-comprehensive-hdfc-ergo');
    expect(ref.result.status).toBe('ambiguous');
    const before = JSON.stringify(ref);
    const out = whatIf(ref, { gwpSlab: '>10-50k' });
    expect(out.ok && out.analysis.result.od.ratePercent).toBe(17.5);
    expect(JSON.stringify(ref)).toBe(before);
  });
  it('rejects a bad RTO code or number instead of dropping it', () => {
    const ref = base('pvt-car-satp-tata-aig');
    expect(whatIf(ref, { rtoCode: 'nope' }).ok).toBe(false);
    expect(whatIf(ref, { cc: 'abc' }).ok).toBe(false);
  });
});
