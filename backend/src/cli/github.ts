import { findingKey } from '../services/compare';
import type { AnalysisResult, IssueSeverity } from '../types';

// GitHub Actions workflow commands: findings appear as annotations on the files in the
// pull request, without needing code scanning to be enabled.
// https://docs.github.com/actions/reference/workflow-commands-for-github-actions

/** GitHub shows at most 10 annotations of each level per step. */
const MAX_PER_LEVEL = 10;

const escapeData = (s: string): string => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s: string): string => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

function level(severity: IssueSeverity): 'error' | 'warning' | 'notice' {
  return severity === 'critical' || severity === 'high' ? 'error' : severity === 'medium' ? 'warning' : 'notice';
}

/** Workflow-command lines for the most severe findings. */
export function annotations(result: AnalysisResult): string[] {
  // A pull request is annotated only where it changed something
  const reviewed = result.changes && new Set(result.changes.findings.map((f) => f.key));
  const items = [
    ...result.configHealth.issues.filter((i) => i.severity !== 'info' && (!reviewed || reviewed.has(findingKey('issue', i.category, i.title, i.filePath)))).map((i) => ({
      severity: i.severity, title: i.title.replace(/`/g, ''), message: `${i.description.replace(/`/g, '')} Fix: ${i.recommendedFix.replace(/`/g, '')}`, file: i.filePath, line: i.line,
    })),
    ...result.testGaps.filter((g) => !reviewed || reviewed.has(findingKey('gap', g.category, g.title, g.filePath))).map((g) => ({ severity: g.severity as IssueSeverity, title: g.title, message: g.reason, file: g.filePath, line: g.lineStart })),
  ];
  const counts: Record<string, number> = {};
  const lines: string[] = [];
  for (const item of items) {
    const lvl = level(item.severity);
    if (lvl === 'notice') continue;
    counts[lvl] = (counts[lvl] ?? 0) + 1;
    if (counts[lvl] > MAX_PER_LEVEL) continue;
    const props = [
      item.file ? `file=${escapeProperty(item.file)}` : '',
      item.file && item.line ? `line=${item.line}` : '',
      `title=${escapeProperty(`Doctor Dev: ${item.title}`)}`,
    ].filter(Boolean).join(',');
    lines.push(`::${lvl} ${props}::${escapeData(item.message)}`);
  }
  return lines;
}
