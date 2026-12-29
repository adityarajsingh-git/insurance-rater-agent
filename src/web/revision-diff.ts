// Pure diff between two analysis revisions of one run: what changed in the facts, the rates and the trace.
import type { AnalysisResult, Fact, FactKey, FactStatus, RateComponent } from '../core/types';
import { factRowsOf, totalBrokerage } from './format';

export interface FactChange {
  key: FactKey;
  before: unknown;
  after: unknown;
  beforeStatus: FactStatus;
  afterStatus: FactStatus;
}

export interface RateChange {
  part: 'od' | 'tp';
  before: Pick<RateComponent, 'applicability' | 'ratePercent' | 'premiumBase' | 'expectedBrokerage'>;
  after: Pick<RateComponent, 'applicability' | 'ratePercent' | 'premiumBase' | 'expectedBrokerage'>;
}

export interface RevisionDiff {
  facts: FactChange[];
  rates: RateChange[];
  statusBefore: string;
  statusAfter: string;
  brokerageBefore: number | null;
  brokerageAfter: number | null;
  traceAdded: string[]; // titles of trace steps only the later revision has
  traceRemoved: string[];
  changed: boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const pick = (c: RateComponent) => ({ applicability: c.applicability, ratePercent: c.ratePercent, premiumBase: c.premiumBase, expectedBrokerage: c.expectedBrokerage });
const stepKey = (s: { title: string; detail: string; outcome?: string }) => `${s.title}\u0000${s.detail}\u0000${s.outcome ?? 'ok'}`;

export function diffAnalyses(a: AnalysisResult, b: AnalysisResult): RevisionDiff {
  const before = new Map<FactKey, Fact<unknown>>(factRowsOf(a.facts));
  const facts: FactChange[] = [];
  for (const [key, f] of factRowsOf(b.facts)) {
    const o = before.get(key);
    if (!o || (same(o.value, f.value) && o.status === f.status)) continue;
    facts.push({ key, before: o.value, after: f.value, beforeStatus: o.status, afterStatus: f.status });
  }
  const rates: RateChange[] = [];
  for (const part of ['od', 'tp'] as const) {
    const x = pick(a.result[part]);
    const y = pick(b.result[part]);
    if (!same(x, y)) rates.push({ part, before: x, after: y });
  }
  const oldKeys = new Set(a.result.trace.map(stepKey));
  const newKeys = new Set(b.result.trace.map(stepKey));
  const traceAdded = b.result.trace.filter((s) => !oldKeys.has(stepKey(s))).map((s) => s.title);
  const traceRemoved = a.result.trace.filter((s) => !newKeys.has(stepKey(s))).map((s) => s.title);
  const diff: RevisionDiff = {
    facts, rates, traceAdded, traceRemoved,
    statusBefore: a.result.status, statusAfter: b.result.status,
    brokerageBefore: totalBrokerage(a.result), brokerageAfter: totalBrokerage(b.result),
    changed: false,
  };
  diff.changed = !!(facts.length || rates.length || traceAdded.length || traceRemoved.length || diff.statusBefore !== diff.statusAfter);
  return diff;
}

/** Facts a user answer set or corrected (status `user`), i.e. what caused a revision. */
export const answersBehind = (d: RevisionDiff) => d.facts.filter((f) => f.afterStatus === 'user');
