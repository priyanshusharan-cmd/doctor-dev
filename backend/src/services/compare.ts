import type { AnalysisResult, FindingRef, IssueSeverity, ScanComparison } from '../types';

// Compare two scans of the same repository, like SonarQube's "new code" view: a team can
// gate on findings a change introduced instead of every finding the codebase already had.

type Scan = Pick<AnalysisResult, 'healthScore' | 'configHealth' | 'testGaps' | 'scannedAt'>;

/** A key that survives re-scans: counts in titles ("3 workflow(s)…") change without the finding changing. */
export function findingKey(kind: FindingRef['kind'], category: string, title: string, filePath?: string): string {
  return [kind, category, title.replace(/`/g, '').replace(/\d+/g, '#').toLowerCase(), filePath ?? ''].join('|');
}

/** Every finding of a scan as a comparable reference. Info-level notes are left out. */
export function findingRefs(scan: Pick<AnalysisResult, 'configHealth' | 'testGaps'>): FindingRef[] {
  return [
    ...scan.configHealth.issues.filter((i) => i.severity !== 'info').map((i): FindingRef => ({
      key: findingKey('issue', i.category, i.title, i.filePath), kind: 'issue', title: i.title, severity: i.severity, filePath: i.filePath, line: i.line,
    })),
    ...scan.testGaps.map((g): FindingRef => ({
      key: findingKey('gap', g.category, g.title, g.filePath), kind: 'gap', title: g.title, severity: g.severity as IssueSeverity, filePath: g.filePath, line: g.lineStart,
    })),
  ];
}

/** What a later scan added, fixed, and kept relative to an earlier one. */
export function compareScans(before: Scan, after: Scan): ScanComparison {
  const old = new Map(findingRefs(before).map((f) => [f.key, f]));
  const now = new Map(findingRefs(after).map((f) => [f.key, f]));
  return {
    previousScannedAt: before.scannedAt,
    scoreBefore: before.healthScore.overall,
    gradeBefore: before.healthScore.grade,
    scoreAfter: after.healthScore.overall,
    gradeAfter: after.healthScore.grade,
    newFindings: [...now.values()].filter((f) => !old.has(f.key)),
    fixedFindings: [...old.values()].filter((f) => !now.has(f.key)),
    unchanged: [...now.keys()].filter((k) => old.has(k)).length,
  };
}
