// What-if: re-resolve a saved analysis with a few facts changed, without saving anything. Same resolvers as the policy flow.
import { applyOverrides } from './extract/common';
import { normaliseRtoCode, stateFromCode } from './geo';
import { moduleFor } from './insurers';
import type { AnalysisResult, FactKey, FactOverrides } from './types';

export type WhatIfOutcome = { ok: true; analysis: AnalysisResult; overrides: FactOverrides } | { ok: false; error: string };

/** Facts a user can vary in a what-if. They are the ones that move a grid rate. */
export const WHATIF_KEYS = ['policyType', 'businessType', 'fuel', 'cngLpgKit', 'cc', 'vehicleAgeYears', 'ncbPercent', 'rtoCode', 'gwpSlab'] as const satisfies readonly FactKey[];

export function whatIf(base: AnalysisResult, changes: Partial<Record<FactKey, string>>): WhatIfOutcome {
  const id = base.facts.insurer.value;
  const mod = id ? moduleFor(id) : undefined;
  if (!mod) return { ok: false, error: 'The insurer is not known for this policy, so there is no grid to preview against.' };
  const overrides: FactOverrides = {};
  for (const [k, raw] of Object.entries(changes)) {
    const v = raw?.trim();
    if (!v) continue;
    if (k === 'rtoCode') {
      const code = normaliseRtoCode(v);
      if (!code) return { ok: false, error: `"${v}" is not an RTO code. Use the registration prefix, for example DL-9 or HR-26.` };
      overrides.rtoCode = code;
      const state = stateFromCode(code.split('-')[0]);
      if (state) overrides.state = state;
    } else if (['cc', 'vehicleAgeYears', 'ncbPercent'].includes(k) && !Number.isFinite(Number(v.replace(/,/g, '')))) {
      return { ok: false, error: `"${v}" is not a number (${k}).` };
    } else overrides[k as FactKey] = v;
  }
  const facts = applyOverrides(base.facts, overrides);
  try {
    const result = mod.resolve(facts);
    result.trace.unshift({ title: 'What-if preview', detail: 'This rate was computed from the saved facts with the changes you typed. Nothing was saved.', outcome: 'ok' });
    return { ok: true, overrides, analysis: { engineVersion: base.engineVersion, analysedAt: new Date().toISOString(), facts, result } };
  } catch (err) {
    return { ok: false, error: `The grid lookup failed: ${String(err)}` };
  }
}
