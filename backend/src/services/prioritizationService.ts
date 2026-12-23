import { randomUUID } from 'node:crypto';
import { SECURITY_CATEGORIES, TESTING_CATEGORIES } from '../types';
import type {
  ChangeCoupling,
  ChangeHotspot,
  KnowledgeRisk,
  CodeSymbol,
  ConfigIssue,
  FindingLevel,
  HealthScore,
  HealthState,
  IssueSeverity,
  PriorityFinding,
  RouteInfo,
  ScoreDimension,
  ScoreFactor,
  SymbolImportance,
  TestEvidenceSummary,
  TestGap,
  TestMapping,
  TestProfile,
} from '../types';
import { IMPORTANCE_WEIGHT, isAuthRoute, maxImportance } from '../analyzers/importance';

// ─── Priority Findings ────────────────────────────────────────────────────────

/** Title prefix TestPilot uses for untested API route gaps. */
export const ROUTE_GAP_PREFIX = 'API route not tested: ';

/** The most severe issue's own fix, so the advice names something to do. */
function startWith(issues: ConfigIssue[]): string {
  const rank: Record<IssueSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
  const [first] = [...issues].sort((a, b) => rank[a.severity] - rank[b.severity] || b.confidence - a.confidence);
  return `${issues.length > 1 ? 'Start here: ' : ''}${first.recommendedFix}`;
}

/** "1 file", "3 files". */
const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** The first test to write for the most important gap. */
function firstTest(gaps: TestGap[]): string {
  const [gap] = gaps;
  return `Start with ${gap.filePath}${gap.lineStart ? `:${gap.lineStart}` : ''}: "${gap.recommendedTests[0]}".`;
}

/**
 * Combine test gaps and config issues into a prioritized finding list.
 * Findings represent the most impactful problems the developer should fix first.
 */
export function buildPriorityFindings(
  testGaps: TestGap[],
  configIssues: ConfigIssue[],
  riskyHotspots: ChangeHotspot[] = [],
  history: { knowledge?: KnowledgeRisk; coupling?: ChangeCoupling[] } = {},
): PriorityFinding[] {
  const findings: PriorityFinding[] = [];

  // ── Tests that are committed but do not run ──────────────────────────────
  const focused = configIssues.filter((i) => i.category === 'tests' && i.severity === 'high');
  if (focused.length > 0) {
    findings.push({
      id: randomUUID(),
      level: 'critical',
      title: `${count(focused.length, 'file')} ${focused.length === 1 ? 'commits' : 'commit'} a focused \`.only\` test`,
      description: `${focused.slice(0, 2).map((i) => i.filePath).join(', ')} focus on single tests, so the rest of the suite is skipped while CI still reports green.`,
      category: 'testing',
      recommendation: 'Remove `.only` and enable forbidOnly / allowOnly: false so CI rejects it next time.',
      estimatedImpact: 'Every skipped test is a regression check that silently stopped running.',
      sourceGapIds: [],
      sourceIssueIds: focused.map((i) => i.id),
    });
  }

  // ── Knowledge concentrated in one person ──────────────────────────────────
  const k = history.knowledge;
  if (k && k.busFactor <= 1 && k.authors >= 3 && k.soloHotFiles.length >= 2) {
    findings.push({
      id: randomUUID(),
      level: 'medium',
      title: `Bus factor of ${k.busFactor}: one person holds most of the code's history`,
      description: `${k.authors} people have committed, but one author is the main author of over half of ${k.filesAnalyzed} files. ${count(k.soloHotFiles.length, 'frequently changed file')}, such as ${k.soloHotFiles[0].filePath}, have never been touched by anyone else.`,
      category: 'reliability',
      recommendation: 'Pair on or review changes to the solo files, and write down how they work before that person is unavailable.',
      estimatedImpact: 'If that person leaves or is away, changes to this code slow down and mistakes go unnoticed in review.',
      sourceGapIds: [],
      sourceIssueIds: [],
    });
  }

  // ── Files that must change together but do not import each other ─────────
  const hidden = (history.coupling ?? []).filter((c) => c.hidden);
  if (hidden.length > 0) {
    const c = hidden[0];
    findings.push({
      id: randomUUID(),
      level: 'low',
      title: `${count(hidden.length, 'hidden change coupling')} between files`,
      description: `${c.a} and ${c.b} changed together in ${c.together} commits (${Math.round(c.degree * 100)}% of the time), yet neither imports the other — a dependency no reader of the code can see.`,
      category: 'reliability',
      recommendation: 'Make the dependency explicit (a shared module, type, or contract test), or merge the logic that keeps changing together.',
      estimatedImpact: 'Someone who changes one file without the other ships a bug the type checker cannot catch.',
      sourceGapIds: [],
      sourceIssueIds: [],
    });
  }

  // ── Frequently changed code without tests (release risk) ──────────────────
  if (riskyHotspots.length > 0) {
    const files = new Set(riskyHotspots.map((h) => h.filePath));
    const top = riskyHotspots[0];
    findings.push({
      id: randomUUID(),
      level: riskyHotspots.some((h) => h.importance === 'critical' || h.importance === 'high') ? 'high' : 'medium',
      title: `${count(riskyHotspots.length, 'frequently changed file')} ${riskyHotspots.length === 1 ? 'has' : 'have'} no test evidence`,
      description: `${riskyHotspots.slice(0, 3).map((h) => `${h.filePath} (${h.commits} commits)`).join(', ')} change often, yet no test loads them. Most regressions land in code like this.`,
      category: 'reliability',
      recommendation: `Start with ${top.filePath}: cover its main behaviour before the next change to it.`,
      estimatedImpact: 'Every change to these files ships without an automated check, so a regression reaches users first.',
      sourceGapIds: testGaps.filter((g) => files.has(g.filePath)).map((g) => g.id),
      sourceIssueIds: [],
    });
  }

  // ── Dependency problems that break installs or production ────────────────
  const brokenDeps = configIssues.filter((i) => i.category === 'dependencies' && (i.severity === 'critical' || i.severity === 'high'));
  if (brokenDeps.length > 0) {
    findings.push({
      id: randomUUID(),
      level: 'high',
      title: `${count(brokenDeps.length, 'dependency problem')} can break installs or production`,
      description: brokenDeps.slice(0, 2).map((i) => i.title.replace(/`/g, '')).join('; '),
      category: 'reliability',
      recommendation: startWith(brokenDeps),
      estimatedImpact: 'These work on a developer machine by accident and fail on a clean install, a stricter package manager, or a production deploy.',
      sourceGapIds: [],
      sourceIssueIds: brokenDeps.map((i) => i.id),
    });
  }

  // ── Critical test gaps ────────────────────────────────────────────────────
  const criticalGaps = testGaps.filter((g) => g.severity === 'critical');
  if (criticalGaps.length > 0) {
    findings.push({
      id: randomUUID(),
      level: 'critical',
      title: `${count(criticalGaps.length, 'critical testing gap')}`,
      description: `${count(criticalGaps.length, 'critical code path')} — including ${criticalGaps.slice(0, 2).map((g) => g.symbolName ?? g.title.replace(/^[^:]+:\s*/, '')).join(', ')} — ${criticalGaps.length === 1 ? 'lacks' : 'lack'} adequate automated tests.`,
      category: 'testing',
      recommendation: firstTest(criticalGaps),
      estimatedImpact: 'A bug in untested critical code could cause production failures with no automated safety net.',
      sourceGapIds: criticalGaps.map((g) => g.id),
      sourceIssueIds: [],
    });
  }

  // ── High-severity config issues ───────────────────────────────────────────
  const criticalConfigIssues = configIssues.filter((i) => (i.severity === 'critical' || i.severity === 'high')
    && !SECURITY_CATEGORIES.has(i.category) && !TESTING_CATEGORIES.has(i.category) && i.category !== 'dependencies');
  if (criticalConfigIssues.length > 0) {
    findings.push({
      id: randomUUID(),
      level: criticalConfigIssues.some((i) => i.severity === 'critical') ? 'critical' : 'high',
      title: `${count(criticalConfigIssues.length, 'configuration problem')} that ${criticalConfigIssues.length === 1 ? 'breaks' : 'break'} builds or deploys`,
      description: criticalConfigIssues.slice(0, 2).map((i) => i.title).join('; '),
      category: 'configuration',
      recommendation: startWith(criticalConfigIssues),
      estimatedImpact: 'Misconfiguration can cause the application to fail on startup or behave incorrectly in production.',
      sourceGapIds: [],
      sourceIssueIds: criticalConfigIssues.map((i) => i.id),
    });
  }

  // ── Security-related issues ────────────────────────────────────────────────
  const securityIssues = configIssues.filter((i) => SECURITY_CATEGORIES.has(i.category) && i.severity !== 'info');
  const authGaps = testGaps.filter((g) => g.category === 'missing_auth_test');
  if (securityIssues.length > 0 || authGaps.length > 0) {
    findings.push({
      id: randomUUID(),
      level: securityIssues.some((i) => i.severity === 'critical') ? 'critical' : securityIssues.some((i) => i.severity === 'high') || authGaps.length > 0 ? 'high' : 'medium',
      title: securityIssues.length > 0 ? `${count(securityIssues.length, 'security issue')} in the repository's configuration` : `${count(authGaps.length, 'authentication path')} never tested for rejection`,
      description: [
        securityIssues.length > 0 ? `${count(securityIssues.length, 'security or supply-chain issue')}, such as "${securityIssues[0].title.replace(/`/g, '')}"` : '',
        authGaps.length > 0 ? `${count(authGaps.length, 'authentication path')} not tested` : '',
      ].filter(Boolean).join(' and '),
      category: 'security',
      recommendation: securityIssues.length > 0 ? startWith(securityIssues) : `Start with ${authGaps[0].filePath}: assert that missing, wrong, and expired credentials are rejected.`,
      estimatedImpact: 'Auth bugs can expose sensitive data or allow unauthorized access.',
      sourceGapIds: authGaps.map((g) => g.id),
      sourceIssueIds: securityIssues.map((i) => i.id),
    });
  }

  // ── API routes without tests ───────────────────────────────────────────────
  const routeGaps = testGaps.filter((g) => g.category === 'no_test' && g.title.startsWith(ROUTE_GAP_PREFIX));
  if (routeGaps.length > 0) {
    findings.push({
      id: randomUUID(),
      level: 'high',
      title: `${count(routeGaps.length, 'API route')} ${routeGaps.length === 1 ? 'is' : 'are'} never called by a test`,
      description: `${routeGaps.slice(0, 3).map((g) => g.title.slice(ROUTE_GAP_PREFIX.length)).join(', ')}${routeGaps.length > 3 ? ` and ${routeGaps.length - 3} more` : ''}: no test sends a request there.`,
      category: 'reliability',
      recommendation: firstTest(routeGaps),
      estimatedImpact: 'Untested API routes may silently break in production without any automated detection.',
      sourceGapIds: routeGaps.map((g) => g.id),
      sourceIssueIds: [],
    });
  }

  // ── CI gaps ───────────────────────────────────────────────────────────────
  const ciIssues = configIssues.filter((i) => i.category === 'ci');
  if (ciIssues.length > 0) {
    findings.push({
      id: randomUUID(),
      level: 'medium',
      title: `CI has ${count(ciIssues.length, 'issue')}`,
      description: ciIssues.map((i) => i.title).join('; '),
      category: 'reliability',
      recommendation: startWith(ciIssues),
      estimatedImpact: 'Broken CI allows regressions to merge undetected.',
      sourceGapIds: [],
      sourceIssueIds: ciIssues.map((i) => i.id),
    });
  }

  // Sort by level
  const levelOrder: Record<FindingLevel, number> = { critical: 0, high: 1, medium: 2, low: 3 };
  return findings.sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
}

// ─── Health Score ─────────────────────────────────────────────────────────────

/** How much one finding of each severity removes from a dimension, before confidence. */
const SEVERITY_WEIGHT: Record<IssueSeverity, number> = { critical: 0.35, high: 0.18, medium: 0.08, low: 0.03, info: 0 };

/** Credit a file earns toward the testing score for each kind of test evidence. */
function evidenceCredit(m: TestMapping): number {
  switch (m.coverageStatus) {
    case 'DIRECTLY_TESTED': return 1;
    case 'INDIRECTLY_TESTED': return (m.depth ?? 2) <= 2 ? 0.85 : (m.depth ?? 2) === 3 ? 0.75 : 0.65;
    case 'PARTIALLY_TESTED': return 0.6;
    case 'NOT_ENOUGH_EVIDENCE': return 0.3;
    case 'NOT_TESTED': return 0;
  }
}

export interface ScoreInput {
  /** Mappings for production source files only */
  mappings: TestMapping[];
  symbols: CodeSymbol[];
  routes: RouteInfo[];
  testGaps: TestGap[];
  configIssues: ConfigIssue[];
  testProfile: TestProfile;
}

/** Summarize how much production code has test evidence. */
export function summarizeTestEvidence(input: Pick<ScoreInput, 'mappings' | 'symbols' | 'routes' | 'testGaps'>): TestEvidenceSummary {
  const fileImportance = new Map<string, SymbolImportance>();
  for (const s of input.symbols) {
    if (s.sourceType !== 'production') continue;
    fileImportance.set(s.filePath, maxImportance(fileImportance.get(s.filePath) ?? 'low', s.importance));
  }
  let weighted = 0;
  let total = 0;
  for (const m of input.mappings) {
    const w = IMPORTANCE_WEIGHT[fileImportance.get(m.sourceFile) ?? 'low'];
    total += w;
    weighted += w * evidenceCredit(m);
  }
  const count = (status: TestMapping['coverageStatus']): number => input.mappings.filter((m) => m.coverageStatus === status).length;
  const productionRoutes = input.routes.filter((r) => r.sourceType === 'production');
  return {
    productionFiles: input.mappings.length,
    directlyTested: count('DIRECTLY_TESTED'),
    indirectlyTested: count('INDIRECTLY_TESTED'),
    partiallyTested: count('PARTIALLY_TESTED'),
    untested: count('NOT_TESTED') + count('NOT_ENOUGH_EVIDENCE'),
    weightedRatio: total > 0 ? weighted / total : 1,
    routes: productionRoutes.length,
    untestedRoutes: input.testGaps.filter((g) => g.title.startsWith(ROUTE_GAP_PREFIX)).length,
  };
}

/** Apply findings with diminishing returns: each one removes a share of what is left. */
function applyFindings(
  dimension: ScoreDimension,
  findings: Array<{ severity: IssueSeverity; confidence: number; title: string }>,
  factors: ScoreFactor[],
  start = 100,
): number {
  let score = start;
  for (const f of [...findings].sort((a, b) => SEVERITY_WEIGHT[b.severity] * b.confidence - SEVERITY_WEIGHT[a.severity] * a.confidence)) {
    const loss = score * SEVERITY_WEIGHT[f.severity] * f.confidence;
    if (loss < 0.5) continue;
    score -= loss;
    factors.push({ dimension, label: f.title, points: -Math.round(loss), detail: `${f.severity} severity, ${Math.round(f.confidence * 100)}% confidence` });
  }
  return score;
}

const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));

/**
 * Score repository health. Every deduction is recorded as a factor so the UI can explain it.
 *
 * - Testing: importance-weighted share of production files with test evidence (blended
 *   with a parsed coverage percentage when one exists), less up to 30 points for API
 *   routes no test calls.
 * - Configuration: starts at 100; each issue removes a share of the remaining score
 *   scaled by severity and confidence, so many small issues cannot drive it to zero.
 * - Security: the same for security issues, plus up to 40% for untested auth code.
 */
function scoreDimensions(input: ScoreInput, factors: ScoreFactor[]): { testing: number; configuration: number; security: number; notScored: ScoreDimension[] } {
  const evidence = summarizeTestEvidence(input);
  const notScored: ScoreDimension[] = [];

  // ── Testing ───────────────────────────────────────────────────────────────
  let testing: number;
  const pct = input.testProfile.coverage.status === 'ACTUAL_COVERAGE' ? input.testProfile.coverage.percentage : undefined;
  if (evidence.productionFiles === 0) {
    testing = 100;
    notScored.push('testing');
    factors.push({ dimension: 'testing', label: 'Testing not scored: no production source files detected', points: 0 });
  } else if (input.testProfile.totalTestFiles === 0) {
    testing = 0;
    factors.push({ dimension: 'testing', label: 'No automated tests found', points: -100, detail: `${evidence.productionFiles} production file(s) with no test suite` });
  } else {
    const ratioScore = evidence.weightedRatio * 100;
    testing = pct !== undefined ? 0.6 * pct + 0.4 * ratioScore : ratioScore;
    const tested = evidence.directlyTested + evidence.indirectlyTested + evidence.partiallyTested;
    factors.push({
      dimension: 'testing',
      label: `Test evidence for ${tested} of ${evidence.productionFiles} production files`,
      points: -Math.round(100 - ratioScore),
      detail: `${Math.round(ratioScore)}% importance-weighted (${evidence.directlyTested} imported directly, ${evidence.indirectlyTested} indirectly, ${evidence.partiallyTested} by name or path)`,
    });
    if (pct !== undefined) {
      factors.push({ dimension: 'testing', label: `Coverage report: ${pct}% of lines`, points: Math.round(0.6 * pct + 0.4 * ratioScore - ratioScore), detail: 'Blended 60/40 with test evidence' });
    }
    if (evidence.routes > 0 && evidence.untestedRoutes > 0) {
      // A service's API is its contract: 30% of the testing score is route coverage.
      const penalty = 30 * (evidence.untestedRoutes / evidence.routes);
      testing -= penalty;
      factors.push({ dimension: 'testing', label: `${evidence.untestedRoutes} of ${evidence.routes} API routes are never called by a test`, points: -Math.round(penalty) });
    }
  }

  // Committed `.only` and skipped tests: present in the file list, absent from the run
  testing = applyFindings('testing', input.configIssues.filter((i) => TESTING_CATEGORIES.has(i.category)), factors, testing);

  // ── Configuration ─────────────────────────────────────────────────────────
  const configuration = applyFindings('configuration', input.configIssues.filter((i) => !SECURITY_CATEGORIES.has(i.category) && !TESTING_CATEGORIES.has(i.category)), factors);

  // ── Security ──────────────────────────────────────────────────────────────
  let security = applyFindings('security', input.configIssues.filter((i) => SECURITY_CATEGORIES.has(i.category)), factors);
  const authFiles = new Set(input.symbols
    .filter((s) => s.sourceType === 'production' && s.importanceReasons.includes('authentication/authorization logic'))
    .map((s) => s.filePath));
  const untestedAuthFiles = input.mappings.filter((m) => authFiles.has(m.sourceFile)
    && (m.coverageStatus === 'NOT_TESTED' || m.coverageStatus === 'NOT_ENOUGH_EVIDENCE')).length;
  const authRoutes = input.testGaps.filter((g) => g.title.startsWith(ROUTE_GAP_PREFIX) && g.severity === 'critical').length;
  const authSurface = authFiles.size + input.routes.filter((r) => r.sourceType === 'production' && isAuthRoute(r.path)).length;
  if (authSurface > 0 && untestedAuthFiles + authRoutes > 0) {
    const risk = Math.min(1, (untestedAuthFiles + authRoutes) / authSurface);
    const loss = security * 0.4 * risk;
    security -= loss;
    factors.push({ dimension: 'security', label: `${untestedAuthFiles + authRoutes} authentication file(s)/route(s) without tests`, points: -Math.round(loss) });
  }
  const rejectionGaps = input.testGaps.filter((g) => g.category === 'missing_auth_test').slice(0, 3);
  for (const g of rejectionGaps) {
    const loss = security * 0.06 * g.confidence;
    security -= loss;
    factors.push({ dimension: 'security', label: g.title, points: -Math.round(loss) });
  }

  return { testing, configuration, security, notScored };
}

/** Weighted total. A repository without code has nothing to test, so the other dimensions carry the score. */
function weigh(testing: number, configuration: number, security: number, notScored: ScoreDimension[]): number {
  return notScored.includes('testing') ? (configuration * 0.3 + security * 0.25) / 0.55 : testing * 0.45 + configuration * 0.3 + security * 0.25;
}

export function gradeOf(overall: number): HealthScore['grade'] {
  return overall >= 90 ? 'A' : overall >= 80 ? 'B' : overall >= 70 ? 'C' : overall >= 60 ? 'D' : 'F';
}

/** Overall score before rounding, for comparing small differences. */
export function scoreExact(input: ScoreInput): number {
  const bound = (n: number): number => Math.max(0, Math.min(100, n));
  const d = scoreDimensions(input, []);
  return weigh(bound(d.testing), bound(d.configuration), bound(d.security), d.notScored);
}

/** Score repository health, with every deduction recorded so the UI can explain it. */
export function calculateHealthScore(input: ScoreInput): HealthScore {
  const factors: ScoreFactor[] = [];
  const { testing, configuration, security, notScored } = scoreDimensions(input, factors);
  const t = clamp(testing);
  const c = clamp(configuration);
  const sec = clamp(security);
  const overall = clamp(weigh(t, c, sec, notScored));
  const grade = gradeOf(overall);
  const state: HealthState = overall >= 80 ? 'healthy' : overall >= 60 ? 'needs_attention' : 'critical';

  factors.sort((a, b) => a.points - b.points);
  return { overall, testing: t, configuration: c, security: sec, grade, state, factors, ...(notScored.length > 0 ? { notScored } : {}) };
}
