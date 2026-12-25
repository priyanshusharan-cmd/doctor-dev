import path from 'node:path';
import { withGitVisibility } from '../utils/repoFiles';
import { readFileSafe } from '../utils/security';
import { analyzeRepository } from '../analyzers/repositoryAnalyzer';
import { analyzeCode, getSourceType } from '../analyzers/codeAnalyzer';
import { buildImportGraph, createResolver, linkConftests, reachFromTests } from '../analyzers/importGraph';
import { djangoRoutes } from '../analyzers/djangoRoutes';
import { resolveRouteMounts } from '../analyzers/routeMounts';
import { indexRouteTests } from '../analyzers/routeTests';
import { analyzeTests } from '../analyzers/configAnalyzer';
import { buildTestMappings, findTestingGaps, generateTestsForGaps } from '../analyzers/testPilot';
import { runConfigDoctor } from '../analyzers/configDoctor';
import { analyzeDependencies, type DependencyAnalysis } from '../analyzers/dependencyAnalyzer';
import { analyzePythonDependencies } from '../analyzers/pythonDependencies';
import { analyzeLockfiles } from '../analyzers/lockfileAnalyzer';
import { analyzeWorkflows } from '../analyzers/workflowSecurity';
import { findHotspots, readGitHistory, riskyHotspots } from '../analyzers/gitHistory';
import { analyzeKnowledge, findCoupling } from '../analyzers/teamHistory';
import { readChangeSet, reviewChanges } from '../analyzers/changeSet';
import { analyzeTestHygiene } from '../analyzers/testHygiene';
import { scanVulnerabilities } from '../analyzers/vulnerabilities';
import { createFilter, loadConfig, type LoadedConfig } from './config';
import { runTests, detectTestScript } from '../runners/testRunner';
import { buildPriorityFindings, calculateHealthScore, ROUTE_GAP_PREFIX, summarizeTestEvidence } from './prioritizationService';
import { planFixes } from './fixPlan';
import { getAllAdaptersFor } from '../analyzers/languages';
import type {
  AnalysisResult, AnalysisStatus, ChangeCoupling, ChangeHotspot, CodeSymbol, ConfigHealth, ConfigIssue, DependencyReport,
  GitActivity, IssueSeverity, KnowledgeRisk, RouteInfo, TestGap, TestMapping, TestProfile, VulnerabilityReport, WorkflowReport,
} from '../types';

/** Gaps listed in the report; scoring always uses every gap found. */
const MAX_REPORTED_GAPS = 60;
/** Files read for the import graph, and the per-file size cap. */
const MAX_GRAPH_FILES = 8_000;
const MAX_GRAPH_FILE_BYTES = 512_000;

export const STATUS_LABELS: Record<AnalysisStatus, string> = {
  pending:          'Waiting to start',
  scanning:         'Scanning repository files',
  analyzing_code:   'Analysing code structure',
  analyzing_tests:  'Mapping test coverage',
  analyzing_config: 'Checking configuration, dependencies and workflows',
  prioritizing:     'Prioritising findings',
  complete:         'Analysis complete',
  error:            'Analysis failed',
};

export interface PipelineOptions {
  analysisId: string;
  runTests?: boolean;
  generateTests?: boolean;
  /** Test scripts never run for repositories cloned from GitHub */
  isRemote?: boolean;
  /** Match lockfile versions against osv.dev (sends package names and versions) */
  checkVulnerabilities?: boolean;
  /** Also review what changed since this git revision (a branch, tag, or commit) */
  since?: string;
  onStatus?: (status: AnalysisStatus, label: string) => void;
  /** Non-fatal stage failures */
  onWarning?: (stage: string, message: string) => void;
}

function emptyTestProfile(): TestProfile {
  return {
    totalTestFiles: 0, totalTestCount: 0, totalTestSuites: 0, suites: [], coveredFiles: new Set(),
    coverage: { status: 'UNAVAILABLE', reason: 'Test analysis did not complete.' },
  };
}

/** One dependency report for a repository that has both a package.json and a pyproject.toml. */
function mergeDependencies(a: DependencyAnalysis | null, b: DependencyAnalysis | null): DependencyAnalysis | null {
  if (!a || !b) return a ?? b;
  const [x, y] = [a.report, b.report];
  return {
    report: { manifests: [...x.manifests, ...y.manifests], declared: x.declared + y.declared, unlisted: [...x.unlisted, ...y.unlisted],
      devOnlyInProduction: [...x.devOnlyInProduction, ...y.devOnlyInProduction], unused: [...x.unused, ...y.unused], lockfiles: [...x.lockfiles, ...y.lockfiles] },
    issues: [...a.issues, ...b.issues],
  };
}

const SEVERITY_ORDER: Record<IssueSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const RAISE: Record<TestGap['severity'], TestGap['severity']> = { low: 'medium', medium: 'high', high: 'high', critical: 'critical' };

/** Run every analysis stage on a local folder and return the full result. Never modifies the folder. */
export function runAnalysisPipeline(repoPath: string, opts: PipelineOptions): Promise<AnalysisResult> {
  return withGitVisibility(repoPath, () => runStages(repoPath, opts));
}

async function runStages(repoPath: string, opts: PipelineOptions): Promise<AnalysisResult> {
  const warnings: string[] = [];
  const status = (s: AnalysisStatus, label = STATUS_LABELS[s]): void => opts.onStatus?.(s, label);

  /** Run one analysis stage; a failure is recorded as a warning and the fallback is used. */
  async function stage<T>(label: string, fn: () => T | Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`${label} was skipped: ${msg}`);
      opts.onWarning?.(label, msg);
      return fallback;
    }
  }

  // ── 0. Repository config (.doctordev.json) ───────────────────────────────
  let loaded: LoadedConfig | null = null;
  try {
    loaded = loadConfig(repoPath);
  } catch (err: unknown) {
    warnings.push(`Config was ignored: ${err instanceof Error ? err.message : String(err)}`);
  }
  const filter = createFilter(loaded);

  // An unknown revision is the caller's mistake, so it fails the scan instead of being skipped
  const changeSet = opts.since ? await readChangeSet(repoPath, opts.since) : undefined;

  // ── 1. Scan files (required: nothing else works without it) ──────────────
  status('scanning');
  const repositoryProfile = await analyzeRepository(repoPath);
  filter.filterProfile(repositoryProfile);
  const contents = new Map<string, string>();
  const read = (rel: string): string | null => {
    if (!contents.has(rel)) contents.set(rel, readFileSafe(path.join(repoPath, rel), MAX_GRAPH_FILE_BYTES) ?? '');
    return contents.get(rel) || null;
  };
  // An empty __init__.py only marks a folder as a package
  const productionFiles = repositoryProfile.sourceFiles.filter((f) => getSourceType(f) === 'production'
    && !(f.endsWith('__init__.py') && !/^[ \t]*[^\s#]/m.test(read(f) ?? '')));
  // History is read in parallel with code analysis; it only needs git.
  const historyPromise = stage('Git history', () => readGitHistory(repoPath), null);

  // ── 2. Code structure (multi-language via adapters) ───────────────────────
  status('analyzing_code');
  const adapters = getAllAdaptersFor(repoPath, repositoryProfile.sourceFiles);
  const parsed = await stage('Code analysis', () => {
    if (adapters.length === 0) return analyzeCode(repoPath, repositoryProfile.sourceFiles);
    const out = { symbols: [] as CodeSymbol[], routes: [] as RouteInfo[] };
    for (const adapter of adapters) {
      const found = adapter.analyzeCode(repoPath, repositoryProfile.sourceFiles);
      out.symbols.push(...found.symbols);
      out.routes.push(...found.routes);
    }
    return out;
  }, { symbols: [] as CodeSymbol[], routes: [] as RouteInfo[] });

  const { symbols } = parsed;
  const testSide = [...repositoryProfile.testFiles, ...(repositoryProfile.helperFiles ?? []), ...(repositoryProfile.fixtureFiles ?? [])];
  const graphFiles = [...new Set([...testSide, ...repositoryProfile.sourceFiles])].slice(0, MAX_GRAPH_FILES);
  const resolver = await stage('Import resolution', () => createResolver(repoPath, new Set(graphFiles)), { resolve: () => null });
  const mounted = await stage('Route mounts', () => resolveRouteMounts(parsed.routes, repositoryProfile.sourceFiles, read, resolver), parsed.routes);
  const routes = [...mounted, ...await stage('Django routes', () => djangoRoutes(repositoryProfile.sourceFiles, read, resolver), [] as RouteInfo[])];

  // ── 3. Test evidence ──────────────────────────────────────────────────────
  status('analyzing_tests');
  const rawTestProfile = await stage('Test discovery',
    () => analyzeTests(repoPath, repositoryProfile.testFiles, repositoryProfile.testFrameworkEvidence),
    emptyTestProfile());
  const testScript = detectTestScript(repositoryProfile);
  const testProfile: TestProfile = { ...rawTestProfile, detectedTestScript: testScript ?? undefined };

  let importGraph = new Map<string, Set<string>>();
  const { testMappings, testGaps } = await stage('Test mapping', async () => {
    const graph = buildImportGraph(graphFiles, read, resolver);
    linkConftests(graph, repositoryProfile.testFiles);
    const selfTested = new Set<string>();
    for (const adapter of adapters) {
      const links = adapter.linkFiles?.(repoPath, graphFiles, read);
      for (const [from, targets] of links?.edges ?? []) graph.set(from, new Set([...(graph.get(from) ?? []), ...targets]));
      links?.selfTested.forEach((f) => selfTested.add(f));
    }
    const testContents = new Map<string, string>();
    for (const t of repositoryProfile.testFiles) testContents.set(t, read(t) ?? '');
    // A test that requests a URL runs the controller behind it, without ever naming the class
    const routeTests = indexRouteTests(testContents);
    for (const route of routes) {
      if (!route.handlerFile) continue;
      for (const test of routeTests.filesFor(route)) graph.set(test, (graph.get(test) ?? new Set()).add(route.handlerFile).add(route.filePath));
    }
    importGraph = graph;
    const productionSet = new Set(productionFiles);
    const reach = reachFromTests(graph, [...repositoryProfile.testFiles, ...selfTested], (f) => productionSet.has(f));
    for (const file of selfTested) reach.set(file, { depth: 1, tests: new Set([file]) });
    testProfile.coveredFiles = new Set(reach.keys());

    const testCorpus = [...testContents.values()].join('\n').toLowerCase();
    const importsTraceable = repositoryProfile.testFiles.some((t) => (graph.get(t)?.size ?? 0) > 0);

    const mappings = buildTestMappings({ sourceFiles: productionFiles, testFiles: repositoryProfile.testFiles, reach, testCorpus, importsTraceable });
    const gaps = findTestingGaps({ symbols, routes, mappings, testProfile, testContents, routeTests });
    return { testMappings: mappings, testGaps: gaps };
  }, { testMappings: [] as TestMapping[], testGaps: [] as TestGap[] });

  // ── 4. Change hotspots, knowledge risk, change coupling ───────────────────
  const history = await historyPromise;
  const hotspots: ChangeHotspot[] = history ? findHotspots(history, testMappings, symbols) : [];
  const gitActivity: GitActivity | undefined = history?.activity;
  const knowledge: KnowledgeRisk | undefined = history ? analyzeKnowledge(history, productionFiles) : undefined;
  const coupling: ChangeCoupling[] = history
    ? findCoupling(history, new Set(productionFiles), (a, b) => importGraph.get(a)?.has(b) ?? false)
    : [];
  const risky = new Map(riskyHotspots(hotspots).map((h) => [h.filePath, h]));
  for (const gap of testGaps) {
    const hot = risky.get(gap.filePath);
    if (!hot || gap.category !== 'no_test') continue;
    gap.severity = RAISE[gap.severity];
    gap.evidence = [`Changed in ${hot.commits} of the last ${history!.activity.commitsAnalyzed} commits by ${hot.authors} author(s)`, ...gap.evidence];
  }
  if (risky.size > 0) {
    testGaps.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.confidence - a.confidence);
  }

  // ── 5. Test generation (optional) ─────────────────────────────────────────
  const detectedFramework = repositoryProfile.testFrameworks[0];
  const primaryFramework = detectedFramework && detectedFramework !== 'unknown'
    ? detectedFramework
    : repositoryProfile.primaryEcosystem === 'python' ? 'pytest' : 'vitest';
  const generatedTests = opts.generateTests !== false
    ? await stage('Test generation', () => generateTestsForGaps(
        testGaps.filter((g) => g.severity === 'critical' || g.severity === 'high').slice(0, 5), primaryFramework, repositoryProfile.testFiles), [])
    : [];

  // ── 6. Configuration, dependencies, lockfiles, workflows ──────────────────
  status('analyzing_config');
  const configHealth: ConfigHealth = await stage('Configuration analysis', () => runConfigDoctor(repoPath, repositoryProfile, routes), {
    issues: [], envVars: [], portMentions: [], dockerfiles: [], ciFiles: [], hasEnvExample: false, hasDotenv: false,
    summary: 'Configuration analysis did not complete.',
  });
  const jsDependencies = await stage('Dependency analysis', () => analyzeDependencies(repoPath, repositoryProfile, read), null);
  const pythonDependencies = await stage('Python dependency analysis', () => analyzePythonDependencies(repoPath, repositoryProfile, read), null);
  const dependencies = mergeDependencies(jsDependencies, pythonDependencies);
  const lockfiles = await stage('Lockfile analysis', () => analyzeLockfiles(repoPath), null);
  const hasDependencies = Object.keys(repositoryProfile.dependencies).length + Object.keys(repositoryProfile.devDependencies).length > 0
    || repositoryProfile.primaryEcosystem !== 'node';
  const workflows = await stage('Workflow security', () => analyzeWorkflows(repoPath, hasDependencies), null);
  const hygiene = await stage('Test hygiene', () => analyzeTestHygiene(repositoryProfile.testFiles, read), null);
  const wantVulns = opts.checkVulnerabilities ?? loaded?.config.vulnerabilities ?? false;
  const vulns = wantVulns ? await stage('Vulnerability scan', () => scanVulnerabilities(repoPath), null) : null;
  if (vulns?.report.error) warnings.push(`Vulnerability scan is incomplete: ${vulns.report.error}`);
  const vulnerabilityReport: VulnerabilityReport | undefined = vulns?.report;

  // ── 6b. Apply ignore/disable from the config, then merge and sort ─────────
  const allIssues: ConfigIssue[] = [
    ...configHealth.issues, ...(dependencies?.issues ?? []), ...(lockfiles?.issues ?? []), ...(workflows?.issues ?? []),
    ...(hygiene?.issues ?? []), ...(vulns?.issues ?? []),
  ];
  const keptIssues = allIssues.filter(filter.keepIssue);
  const keptGaps = testGaps.filter(filter.keepGap);
  const suppressed = allIssues.length - keptIssues.length + testGaps.length - keptGaps.length;
  testGaps.splice(0, testGaps.length, ...keptGaps);
  configHealth.issues = keptIssues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  const critical = configHealth.issues.filter((i) => i.severity === 'critical').length;
  const high = configHealth.issues.filter((i) => i.severity === 'high').length;
  configHealth.summary = configHealth.issues.length === 0
    ? 'No configuration, dependency, or security issues detected.'
    : `Found ${configHealth.issues.length} issue(s): ${critical} critical, ${high} high.`;
  const dependencyReport: DependencyReport | undefined = dependencies
    ? { ...dependencies.report, lockfiles: [...(lockfiles?.lockfiles ?? []), ...dependencies.report.lockfiles] }
    : undefined;
  const workflowReport: WorkflowReport | undefined = workflows?.report;

  // ── 7. Run tests (optional, local repositories only) ──────────────────────
  const testRunResult = opts.runTests && !opts.isRemote
    ? await stage('Test execution', () => runTests(repoPath, repositoryProfile), undefined)
    : undefined;

  // ── 8. Prioritize findings + health score ─────────────────────────────────
  status('prioritizing');
  const scoreInput = { mappings: testMappings, symbols, routes, testGaps, configIssues: configHealth.issues, testProfile };
  const healthScore = calculateHealthScore(scoreInput);
  const fixPlan = await stage('Fix plan', () => planFixes(scoreInput), undefined);
  if (healthScore.notScored?.includes('testing')) {
    warnings.push('No source files in a language Doctor Dev reads were found, so testing was not scored. The grade covers configuration and security only.');
  }
  const priorityFindings = buildPriorityFindings(testGaps, configHealth.issues, [...risky.values()], { knowledge, coupling });

  const untestedRoutes = new Set(testGaps.filter((g) => g.title.startsWith(ROUTE_GAP_PREFIX)).map((g) => `${g.filePath}|${g.title.slice(ROUTE_GAP_PREFIX.length)}`));
  const changes = changeSet && reviewChanges(changeSet, { mappings: testMappings, symbols, issues: configHealth.issues, gaps: testGaps });

  return {
    analysisId: opts.analysisId,
    repositoryProfile,
    symbols,
    routes: routes.map((r) => (r.sourceType === 'production' ? { ...r, tested: !untestedRoutes.has(`${r.filePath}|${r.method} ${r.path}`) } : r)),
    testProfile,
    testMappings,
    testGaps: testGaps.slice(0, MAX_REPORTED_GAPS),
    generatedTests,
    configHealth,
    priorityFindings,
    healthScore,
    fixPlan,
    testRunResult,
    testEvidence: summarizeTestEvidence(scoreInput),
    dependencyReport,
    workflowReport,
    hotspots,
    gitActivity,
    knowledge,
    coupling,
    testHygiene: hygiene?.report,
    vulnerabilityReport,
    config: loaded ? filter.applied(suppressed) : undefined,
    changes,
    warnings,
    scannedAt: new Date().toISOString(),
  };
}
