// Placement check: re-rate a saved policy's facts at the other insurers' grids, to see where the same risk would pay more brokerage.
// Indicative only: the premium bases are the ones printed on this policy, and another insurer would quote its own premium.
import { applyOverrides } from './extract/common';
import { moduleFor } from './insurers';
import type { AnalysisResult, FactKey, InsurerId, ResultStatus } from './types';

export const ALL_INSURERS: InsurerId[] = ['godigit', 'reliance', 'hdfc-ergo', 'tata-aig'];

export interface Alternative {
  insurer: InsurerId;
  status: ResultStatus | 'error';
  odRate: number | null;
  tpRate: number | null;
  /** Settled expected brokerage in rupees; null while ambiguous, unsupported or without a premium base. */
  brokerage: number | null;
  /** What is missing when the rate is not settled (the questions' fact keys, as labels are a web concern). */
  asks: FactKey[];
  /** True when the rate was computed with premiums the user typed from this insurer's quote, not the policy's own. */
  quoted: boolean;
}

/** Premiums typed from an insurer's quote, in rupees (text as typed; blanks are ignored). */
export interface QuoteInput {
  netOd?: string;
  netTp?: string;
  netPremium?: string;
}
export const QUOTE_FIELDS: (keyof QuoteInput)[] = ['netOd', 'netTp', 'netPremium'];

const settledTotal = (a: AnalysisResult['result']): number | null => {
  const parts = [a.od, a.tp].filter((c) => c.applicability === 'applicable' && c.expectedBrokerage != null);
  return a.status === 'resolved' && parts.length ? Math.round(parts.reduce((n, c) => n + (c.expectedBrokerage ?? 0), 0) * 100) / 100 : null;
};

/** The saved facts rated at every insurer except the policy's own, best brokerage first, then unsettled ones in a fixed order. */
export function alternativesFor(base: AnalysisResult, quotes: Partial<Record<InsurerId, QuoteInput>> = {}): Alternative[] {
  const own = base.facts.insurer.value;
  return ALL_INSURERS.filter((id) => id !== own)
    .map((insurer, i): Alternative & { i: number } => {
      try {
        const q = quotes[insurer] ?? {};
        const typed = QUOTE_FIELDS.filter((k) => q[k]?.trim());
        const facts = applyOverrides(base.facts, { insurer, ...Object.fromEntries(typed.map((k) => [`premium.${k}`, q[k]!])) });
        const r = moduleFor(insurer)!.resolve(facts);
        return { i, insurer, status: r.status, odRate: r.od.ratePercent, tpRate: r.tp.ratePercent, brokerage: settledTotal(r), asks: r.questions.map((x) => x.fact), quoted: typed.length > 0 };
      } catch {
        return { i, insurer, status: 'error', odRate: null, tpRate: null, brokerage: null, asks: [], quoted: false };
      }
    })
    .sort((a, b) => (b.brokerage ?? -1) - (a.brokerage ?? -1) || a.i - b.i)
    .map(({ i: _i, ...rest }) => rest);
}
