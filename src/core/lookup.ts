// PDF-free rate lookup: the same insurer resolvers the policy flow uses, fed from typed-in facts instead of
// extracted ones. Used by the Rate lookup screen to answer "what would this risk pay?" without a policy.
import { applyOverrides, emptyFacts } from './extract/common';
import { stateFromCode, normaliseRtoCode } from './geo';
import { moduleFor } from './insurers';
import type { AnalysisResult, FactKey, FactOverrides, InsurerId } from './types';
import { ENGINE_VERSION } from './agent';

/** Fields of the lookup form, in display order. Every value is a string as typed; blanks are skipped. */
export const LOOKUP_KEYS = [
  'policyType', 'businessType', 'fuel', 'cngLpgKit', 'cc', 'rtoCode', 'rtoLocation', 'vehicleAgeYears', 'ncbPercent',
  'make', 'model', 'policyStart', 'gwpSlab', 'premium.netOd', 'premium.netTp', 'premium.netPremium',
] as const satisfies readonly FactKey[];

const NUMERIC = new Set<string>(['cc', 'vehicleAgeYears', 'ncbPercent', 'premium.netOd', 'premium.netTp', 'premium.netPremium']);

/** Typed-in values by fact key. Keys beyond LOOKUP_KEYS are accepted too: they carry answers to the agent's questions. */
export type LookupForm = Partial<Record<string, string>>;

export type LookupOutcome = { ok: true; analysis: AnalysisResult } | { ok: false; error: string };

export function lookupRate(form: LookupForm): LookupOutcome {
  const mod = form.insurer ? moduleFor(form.insurer as InsurerId) : undefined;
  if (!mod) return { ok: false, error: 'Choose an insurer first.' };

  const overrides: FactOverrides = { insurer: mod.id };
  for (const [k, raw] of Object.entries(form)) {
    const key = k as FactKey;
    const v = raw?.trim();
    if (!v || key === ('insurer' as FactKey)) continue;
    // The engine skips numbers it cannot parse; say so instead of silently dropping an input.
    if (NUMERIC.has(key) && !Number.isFinite(Number(v.replace(/,/g, '')))) return { ok: false, error: `"${v}" is not a number (${key}).` };
    if (key === 'rtoCode') {
      const code = normaliseRtoCode(v);
      if (!code) return { ok: false, error: `"${v}" is not an RTO code. Use the registration prefix, for example DL-9 or HR-26.` };
      overrides.rtoCode = code;
      const state = stateFromCode(code.split('-')[0]);
      if (state) overrides.state = state;
    } else {
      overrides[key] = v;
    }
  }
  const facts = applyOverrides(emptyFacts(), overrides);
  try {
    const result = mod.resolve(facts);
    result.trace.unshift({
      title: 'Manual lookup',
      detail: 'No policy was read. The rate was looked up from the facts typed into the lookup form; leave a field blank and the agent asks for it.',
      outcome: 'ok',
    });
    return { ok: true, analysis: { engineVersion: ENGINE_VERSION, analysedAt: new Date().toISOString(), facts, result } };
  } catch (err) {
    return { ok: false, error: `The grid lookup failed: ${String(err)}` };
  }
}
