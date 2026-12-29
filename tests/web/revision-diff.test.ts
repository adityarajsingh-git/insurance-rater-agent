import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyse } from '../../src/core/agent';
import type { PageText } from '../../src/core/types';
import { answersBehind, diffAnalyses } from '../../src/web/revision-diff';

const pages: PageText[] = JSON.parse(readFileSync('tests/fixtures/ocr/pvt-car-comprehensive-hdfc-ergo.json', 'utf8'));
const first = analyse(pages);
const second = analyse(pages, { gwpSlab: '>10-50k' });

describe('diffAnalyses', () => {
  it('shows the GWP answer as the cause and the rate it settled', () => {
    const d = diffAnalyses(first, second);
    expect(d.changed).toBe(true);
    expect(d.statusBefore).toBe('ambiguous');
    expect(d.statusAfter).toBe('resolved');
    expect(answersBehind(d).map((f) => f.key)).toContain('gwpSlab');
    expect(d.rates.map((r) => r.part)).toContain('od');
    expect(d.brokerageBefore).toBeNull();
    expect(d.brokerageAfter).not.toBeNull();
  });
  it('reports no change for identical analyses', () => {
    const d = diffAnalyses(first, analyse(pages));
    expect(d).toMatchObject({ changed: false, facts: [], rates: [], traceAdded: [], traceRemoved: [] });
  });
});
