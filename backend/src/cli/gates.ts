import type { AnalysisResult, IssueSeverity } from '../types';
import type { FailLevel } from './args';

const RANK: Record<IssueSeverity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

export interface GateResult {
  passed: boolean;
  /** One line per failed gate */
  failures: string[];
  /** One line per gate that ran and passed */
  passes: string[];
}

/** Evaluate --fail-under and --fail-on against a finished analysis. */
export function evaluateGates(result: AnalysisResult, gates: { failUnder?: number; failOn?: FailLevel; newOnly?: boolean }): GateResult {
  const failures: string[] = [];
  const passes: string[] = [];
  if (gates.failUnder !== undefined) {
    const score = result.healthScore.overall;
    (score < gates.failUnder ? failures : passes).push(`Score ${score} ${score < gates.failUnder ? 'is below' : 'meets'} --fail-under ${gates.failUnder}`);
  }
  if (gates.failOn !== undefined) {
    const min = RANK[gates.failOn];
    // New since the baseline and located in changed files: both filters apply when both were asked for
    const fresh = gates.newOnly && result.comparison ? result.comparison.newFindings : undefined;
    const inChanges = result.changes && new Set(result.changes.findings.map((f) => f.key));
    const scoped = fresh ? fresh.filter((f) => !inChanges || inChanges.has(f.key)) : result.changes?.findings;
    const scope = fresh ? ' new' : result.changes ? ` in changed files` : '';
    const hits = scoped
      ? scoped.filter((f) => RANK[f.severity] >= min)
      : [
          ...result.configHealth.issues.filter((i) => RANK[i.severity] >= min),
          ...result.testGaps.filter((g) => RANK[g.severity] >= min),
        ];
    const what = scope === ' new' ? 'new finding(s)' : `finding(s)${scope}`;
    if (hits.length > 0) failures.push(`${hits.length} ${what} at or above --fail-on ${gates.failOn}`);
    else passes.push(`No ${what.replace('(s)', 's')} at or above --fail-on ${gates.failOn}`);
  }
  return { passed: failures.length === 0, failures, passes };
}
