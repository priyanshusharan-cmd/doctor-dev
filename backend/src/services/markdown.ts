import { HOMEPAGE, VERSION } from '../version';
import type { AnalysisResult, IssueSeverity } from '../types';

// A compact Markdown report: used by `doctor-dev --markdown` and as the GitHub Actions
// job summary, so it stays short enough to read on a pull request.

const ICON: Record<IssueSeverity, string> = { critical: '🔴', high: '🟠', medium: '🟡', low: '⚪', info: '🔵' };
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/** Render an analysis as a Markdown summary. */
export function toMarkdown(result: AnalysisResult, opts: { maxItems?: number } = {}): string {
  const max = opts.maxItems ?? 10;
  const { healthScore: s, repositoryProfile: repo, configHealth, testGaps, priorityFindings } = result;
  const lines: string[] = [
    `## 🩺 Doctor Dev — ${repo.name}: **${s.grade}** (${s.overall}/100)`,
    '',
    '| Overall | Testing | Configuration | Security | State |',
    '|:-:|:-:|:-:|:-:|:-:|',
    `| **${s.overall}** | ${s.notScored?.includes('testing') ? 'n/a' : s.testing} | ${s.configuration} | ${s.security} | ${s.state.replace(/_/g, ' ')} |`,
    '',
  ];

  const cmp = result.comparison;
  if (cmp) {
    const delta = cmp.scoreAfter - cmp.scoreBefore;
    lines.push(`**Since the last scan:** ${cmp.gradeBefore} ${cmp.scoreBefore} → ${cmp.gradeAfter} ${cmp.scoreAfter} (${delta >= 0 ? '+' : ''}${delta}) · `
      + `${cmp.newFindings.length} new · ${cmp.fixedFindings.length} fixed`, '');
    if (cmp.newFindings.length > 0) {
      lines.push('<details open><summary>New findings</summary>', '');
      for (const f of cmp.newFindings.slice(0, max)) lines.push(`- ${ICON[f.severity]} ${f.title.replace(/`/g, '')}${f.filePath ? ` — \`${f.filePath}\`` : ''}`);
      lines.push('', '</details>', '');
    }
  }

  const ch = result.changes;
  if (ch) {
    lines.push(`### This change (${ch.filesChanged} files since \`${cell(ch.base)}\`)`, '');
    if (ch.untested.length === 0 && ch.findings.length === 0) lines.push('✅ Nothing to fix in the files this change touches.', '');
    if (ch.untested.length > 0) {
      lines.push(`**${ch.untested.length} of ${ch.productionFiles} changed production files have no test evidence**`, '');
      for (const f of ch.untested.slice(0, max)) lines.push(`- \`${f.filePath}\`${f.symbols.length > 0 ? ` — changed ${f.symbols.slice(0, 5).map((n) => `\`${n}\``).join(', ')}` : ''}`);
      lines.push('');
    }
    if (ch.findings.length > 0) {
      lines.push('| | Finding in a changed file | Where |', '|:-:|---|---|');
      for (const f of ch.findings.slice(0, max)) lines.push(`| ${ICON[f.severity]} | ${cell(f.title)} | ${f.filePath ? `\`${cell(f.filePath)}${f.line ? `:${f.line}` : ''}\`` : ''} |`);
      if (ch.findings.length > max) lines.push(`| | …and ${ch.findings.length - max} more | |`);
      lines.push('');
    }
  }

  if (priorityFindings.length > 0) {
    lines.push('### Fix first', '');
    for (const f of priorityFindings.slice(0, 5)) lines.push(`- **${f.level.toUpperCase()}** — ${f.title}. ${f.recommendation}`);
    lines.push('');
  }

  const plan = result.fixPlan;
  if (plan) {
    const reach = plan.stepsToNextGrade ? ` — ${plan.stepsToNextGrade} fix${plan.stepsToNextGrade === 1 ? '' : 'es'} to grade ${plan.steps[plan.stepsToNextGrade - 1].gradeAfter}` : '';
    lines.push(`### Fastest way up${reach}`, '', '| Gain | Fix | Score after |', '|:-:|---|:-:|');
    for (const step of plan.steps) lines.push(`| +${step.gain.toFixed(1)} | ${cell(step.title)} | ${step.gradeAfter} ${step.scoreAfter} |`);
    lines.push('');
  }

  const deductions = s.factors.filter((f) => f.points < 0).slice(0, 6);
  if (deductions.length > 0) {
    lines.push('<details><summary>Why this score</summary>', '');
    for (const f of deductions) lines.push(`- \`${f.points}\` ${f.dimension}: ${f.label.replace(/`/g, '')}`);
    lines.push('', '</details>', '');
  }

  const issues = configHealth.issues.filter((i) => i.severity !== 'info');
  if (issues.length > 0) {
    lines.push(`### Configuration, dependency, and security issues (${issues.length})`, '', '| | Issue | Where |', '|:-:|---|---|');
    for (const i of issues.slice(0, max)) {
      lines.push(`| ${ICON[i.severity]} | ${cell(i.title)} | ${i.filePath ? `\`${cell(i.filePath)}${i.line ? `:${i.line}` : ''}\`` : ''} |`);
    }
    if (issues.length > max) lines.push(`| | …and ${issues.length - max} more | |`);
    lines.push('');
  }

  if (testGaps.length > 0) {
    lines.push(`### Testing gaps (${testGaps.length})`, '', '| | Gap | File |', '|:-:|---|---|');
    for (const g of testGaps.slice(0, max)) lines.push(`| ${ICON[g.severity]} | ${cell(g.title)} | \`${cell(g.filePath)}\` |`);
    if (testGaps.length > max) lines.push(`| | …and ${testGaps.length - max} more | |`);
    lines.push('');
  }

  const hot = (result.hotspots ?? []).slice(0, 5);
  if (hot.length > 0 && result.gitActivity) {
    lines.push(`### Change hotspots (last ${result.gitActivity.commitsAnalyzed} commits)`, '', '| File | Commits | Authors | Tests |', '|---|:-:|:-:|---|');
    for (const h of hot) lines.push(`| \`${cell(h.filePath)}\` | ${h.commits} | ${h.authors} | ${h.coverageStatus.replace(/_/g, ' ').toLowerCase()} |`);
    lines.push('');
  }

  const k = result.knowledge;
  const hidden = (result.coupling ?? []).filter((c) => c.hidden).slice(0, 5);
  if (k || hidden.length > 0) {
    lines.push('### Team & history', '');
    if (k) lines.push(`- **Bus factor:** ${k.busFactor} (${k.authors} authors, ${k.filesAnalyzed} files)${k.soloHotFiles.length ? ` · solo files: ${k.soloHotFiles.slice(0, 3).map((f) => `\`${f.filePath}\``).join(', ')}` : ''}`);
    for (const c of hidden) lines.push(`- **Hidden coupling:** \`${c.a}\` ⇄ \`${c.b}\` changed together in ${c.together} commits, with no import between them`);
    lines.push('');
  }

  lines.push(`<sub>Generated by [Doctor Dev](${HOMEPAGE}) ${VERSION} · static analysis; secret values are never included.</sub>`, '');
  return lines.join('\n');
}
