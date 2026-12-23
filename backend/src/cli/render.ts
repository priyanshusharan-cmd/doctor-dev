import { VERSION } from '../version';
import type { AnalysisResult, IssueSeverity } from '../types';
import type { GateResult } from './gates';

// Terminal report in the spirit of `flutter doctor`: the verdict first, then what to fix.

export interface Style {
  bold(s: string): string;
  dim(s: string): string;
  red(s: string): string;
  yellow(s: string): string;
  green(s: string): string;
  cyan(s: string): string;
  magenta(s: string): string;
}

export function createStyle(color: boolean): Style {
  const wrap = (open: number, close: number) => (s: string): string => (color ? `\x1b[${open}m${s}\x1b[${close}m` : s);
  return {
    bold: wrap(1, 22), dim: wrap(2, 22), red: wrap(31, 39), yellow: wrap(33, 39),
    green: wrap(32, 39), cyan: wrap(36, 39), magenta: wrap(35, 39),
  };
}

function scoreColor(st: Style, n: number): (s: string) => string {
  return n >= 80 ? st.green : n >= 60 ? st.yellow : st.red;
}

function bar(st: Style, n: number, width = 24): string {
  const filled = Math.round((n / 100) * width);
  return scoreColor(st, n)('█'.repeat(filled)) + st.dim('░'.repeat(width - filled));
}

function sev(st: Style, s: IssueSeverity): string {
  const label = s.toUpperCase().padEnd(8);
  return s === 'critical' || s === 'high' ? st.red(label) : s === 'medium' ? st.yellow(label) : st.dim(label);
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Render a finished analysis for a terminal. */
export function renderPretty(result: AnalysisResult, st: Style, opts: { maxItems: number; gates?: GateResult; elapsedMs?: number }): string {
  const { healthScore: s, repositoryProfile: repo } = result;
  const out: string[] = [];
  const push = (line = ''): void => { out.push(line); };
  const grade = scoreColor(st, s.overall)(st.bold(`${s.grade} · ${s.overall}/100`));

  push();
  push(`${st.bold('🩺 Doctor Dev')} ${st.dim(VERSION)}  ${st.bold(repo.name)}${repo.framework ? st.dim(` · ${repo.framework}`) : ''}${st.dim(` · ${repo.language} · ${repo.packageManager}`)}`);
  push();
  push(`  Health  ${grade}  ${st.dim(s.state.replace(/_/g, ' '))}`);
  push(s.notScored?.includes('testing') ? st.dim(`  ${'·'.repeat(24)}  Testing        n/a`) : `  ${bar(st, s.testing)}  Testing        ${String(s.testing).padStart(3)}`);
  push(`  ${bar(st, s.configuration)}  Configuration  ${String(s.configuration).padStart(3)}`);
  push(`  ${bar(st, s.security)}  Security       ${String(s.security).padStart(3)}`);

  const cmp = result.comparison;
  if (cmp) {
    const delta = cmp.scoreAfter - cmp.scoreBefore;
    const d = delta > 0 ? st.green(`+${delta}`) : delta < 0 ? st.red(String(delta)) : st.dim('±0');
    push(`  Since baseline  ${cmp.gradeBefore} ${cmp.scoreBefore} → ${cmp.gradeAfter} ${cmp.scoreAfter} (${d})  `
      + `${cmp.newFindings.length > 0 ? st.red(`${cmp.newFindings.length} new`) : st.green('0 new')} · ${st.green(`${cmp.fixedFindings.length} fixed`)}`);
  }

  const e = result.testEvidence;
  if (e && e.productionFiles > 0) {
    push(st.dim(`  ${e.directlyTested + e.indirectlyTested + e.partiallyTested}/${e.productionFiles} production files have test evidence`
      + (e.routes > 0 ? ` · ${e.routes - e.untestedRoutes}/${e.routes} API routes called by tests` : '')));
  }

  const ch = result.changes;
  if (ch) {
    push();
    push(st.bold(`  Changes since ${ch.base}`) + st.dim(` (${ch.filesChanged} file(s), ${ch.productionFiles} of them production code)`));
    if (ch.untested.length === 0 && ch.findings.length === 0) push(`  ${st.green('✓')} Nothing to fix in the files you changed`);
    for (const f of ch.untested.slice(0, opts.maxItems)) push(`  ${st.red('no tests')}  ${f.filePath}${f.symbols.length > 0 ? st.dim(`  changed: ${clip(f.symbols.join(', '), 70)}`) : ''}`);
    for (const f of ch.findings.slice(0, opts.maxItems)) push(`  ${sev(st, f.severity)} ${clip(f.title.replace(/`/g, ''), 80)}${f.filePath ? st.dim(`  ${f.filePath}${f.line ? `:${f.line}` : ''}`) : ''}`);
    if (ch.findings.length > opts.maxItems) push(st.dim(`  … ${ch.findings.length - opts.maxItems} more`));
  }

  if (result.priorityFindings.length > 0) {
    push();
    push(st.bold('  Fix first'));
    for (const f of result.priorityFindings.slice(0, 5)) push(`  ${sev(st, f.level)} ${f.title}`);
  }

  const plan = result.fixPlan;
  if (plan) {
    push();
    push(st.bold('  Fastest way up') + st.dim(plan.stepsToNextGrade ? ` (${plan.stepsToNextGrade} fix${plan.stepsToNextGrade === 1 ? '' : 'es'} to grade ${plan.steps[plan.stepsToNextGrade - 1].gradeAfter})` : ''));
    for (const step of plan.steps.slice(0, 5)) push(`  ${st.green(`+${step.gain.toFixed(1)}`.padStart(5))}  ${clip(step.title.replace(/`/g, ''), 84)} ${st.dim(`→ ${step.gradeAfter} ${step.scoreAfter}`)}`);
  }

  const issues = result.configHealth.issues.filter((i) => i.severity !== 'info');
  if (issues.length > 0) {
    push();
    push(st.bold(`  Configuration, dependencies & security (${issues.length})`));
    for (const i of issues.slice(0, opts.maxItems)) {
      push(`  ${sev(st, i.severity)} ${clip(i.title.replace(/`/g, ''), 80)}${i.filePath ? st.dim(`  ${i.filePath}${i.line ? `:${i.line}` : ''}`) : ''}`);
    }
    if (issues.length > opts.maxItems) push(st.dim(`  … ${issues.length - opts.maxItems} more (use --max-items or --markdown)`));
  }

  if (result.testGaps.length > 0) {
    push();
    push(st.bold(`  Testing gaps (${result.testGaps.length})`));
    for (const g of result.testGaps.slice(0, opts.maxItems)) push(`  ${sev(st, g.severity)} ${clip(g.title, 80)}${st.dim(`  ${g.filePath}`)}`);
    if (result.testGaps.length > opts.maxItems) push(st.dim(`  … ${result.testGaps.length - opts.maxItems} more`));
  }

  const hot = (result.hotspots ?? []).slice(0, Math.min(5, opts.maxItems));
  if (hot.length > 0 && result.gitActivity) {
    push();
    push(st.bold(`  Change hotspots`) + st.dim(` (last ${result.gitActivity.commitsAnalyzed} commits)`));
    for (const h of hot) {
      const untested = h.coverageStatus === 'NOT_TESTED' || h.coverageStatus === 'NOT_ENOUGH_EVIDENCE';
      push(`  ${String(h.commits).padStart(4)} commits  ${untested ? st.red('no tests ') : st.green('tested   ')} ${h.filePath}`);
    }
  }

  const k = result.knowledge;
  const hidden = (result.coupling ?? []).filter((c) => c.hidden).slice(0, 3);
  if (k || hidden.length > 0) {
    push();
    push(st.bold('  Team & history'));
    if (k) push(`  Bus factor ${k.busFactor <= 1 ? st.red(String(k.busFactor)) : st.green(String(k.busFactor))}${st.dim(` · ${k.authors} author(s) · ${k.soloHotFiles.length} busy file(s) only one person has touched`)}`);
    for (const c of hidden) push(`  ${st.yellow('coupled')}  ${c.a} ⇄ ${c.b} ${st.dim(`(${c.together} commits together, no import)`)}`);
  }

  const v = result.vulnerabilityReport;
  if (v?.checked) {
    push();
    push(`${st.bold('  Known vulnerabilities')} ${st.dim(`(osv.dev, ${v.packagesScanned} locked packages)`)}  `
      + (v.vulnerable.length === 0 ? st.green('none found') : st.red(`${v.vulnerable.length} vulnerable package(s)`)));
  }

  if (cmp && cmp.newFindings.length > 0) {
    push();
    push(st.bold(`  New since baseline (${cmp.newFindings.length})`));
    for (const f of cmp.newFindings.slice(0, opts.maxItems)) push(`  ${sev(st, f.severity)} ${clip(f.title.replace(/`/g, ''), 80)}`);
  }

  for (const w of result.warnings ?? []) push(st.yellow(`  ⚠ ${w}`));

  push();
  if (opts.gates) {
    for (const p of opts.gates.passes) push(`  ${st.green('✓')} ${p}`);
    for (const f of opts.gates.failures) push(`  ${st.red('✗')} ${f}`);
  }
  if (opts.elapsedMs !== undefined) push(st.dim(`  Scanned ${repo.totalFiles} files in ${(opts.elapsedMs / 1000).toFixed(1)}s`));
  push();
  return out.join('\n');
}
