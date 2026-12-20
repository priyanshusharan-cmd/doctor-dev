import path from 'node:path';
import { readFileSafe } from '../utils/security';
import { analyzeRepository } from '../analyzers/repositoryAnalyzer';
import { analyzeCode, getSourceType } from '../analyzers/codeAnalyzer';
import { buildImportGraph, createResolver, reachFromTests } from '../analyzers/importGraph';
import { analyzeTests } from '../analyzers/configAnalyzer';
import { buildTestMappings, findTestingGaps, generateTestsForGaps } from '../analyzers/testPilot';
import { runConfigDoctor } from '../analyzers/configDoctor';
import { analyzeDependencies } from '../analyzers/dependencyAnalyzer';
import { analyzeLockfiles } from '../analyzers/lockfileAnalyzer';
import { analyzeWorkflows } from '../analyzers/workflowSecurity';
import { findHotspots, readGitHistory, riskyHotspots } from '../analyzers/gitHistory';
import { analyzeKnowledge, findCoupling } from '../analyzers/teamHistory';
import { analyzeTestHygiene } from '../analyzers/testHygiene';
import { scanVulnerabilities } from '../analyzers/vulnerabilities';
import { createFilter, loadConfig, type LoadedConfig } from './config';
import { runTests, detectTestScript } from '../runners/testRunner';
import { buildPriorityFindings, calculateHealthScore, summarizeTestEvidence } from './prioritizationService';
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

const SEVERITY_ORDER: Record<IssueSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const RAISE: Record<TestGap['severity'], TestGap['severity']> = { low: 'medium', medium: 'high', high: 'high', critical: 'critical' };

/** Run every analysis stage on a local folder and return the full result. Never modifies the folder. */
export async function runAnalysisPipeline(repoPath: string, opts: PipelineOptions): Promise<AnalysisResult> {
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

  // ── 1. Scan files (required: nothing else works without it) ──────────────
  status('scanning');
  const repositoryProfile = await analyzeRepository(repoPath);
  filter.filterProfile(repositoryProfile);
  const productionFiles = repositoryProfile.sourceFiles.filter((f) => getSourceType(f) === 'production');
  const contents = new Map<string, string>();
  const read = (rel: string): string | null => {
    if (!contents.has(rel)) contents.set(rel, readFileSafe(path.join(repoPath, rel), MAX_GRAPH_FILE_BYTES) ?? '');
    return contents.get(rel) || null;
  };
  // History is read in parallel with code analysis; it only needs git.
  const historyPromise = stage('Git history', () => readGitHistory(repoPath), null);

  // ── 2. Code structure (multi-language via adapters) ───────────────────────
  status('analyzing_code');
  const { symbols, routes } = await stage('Code analysis', () => {
    const adapters = getAllAdaptersFor(repoPath, repositoryProfile.sourceFiles);
    if (adapters.length === 0) return analyzeCode(repoPath, repositoryProfile.sourceFiles);
    const out = { symbols: [] as CodeSymbol[], routes: [] as RouteInfo[] };
    for (const adapter of adapters) {
      const parsed = adapter.analyzeCode(repoPath, repositoryProfile.sourceFiles);
      out.symbols.push(...parsed.symbols);
      out.routes.push(...parsed.routes);
    }
    return out;
  }, { symbols: [] as CodeSymbol[], routes: [] as RouteInfo[] });

  // ── 3. Test evidence ──────────────────────────────────────────────────────
  status('analyzing_tests');
  const rawTestProfile = await stage('Test discovery',
    () => analyzeTests(repoPath, repositoryProfile.testFiles, repositoryProfile.testFrameworkEvidence),
    emptyTestProfile());
  const testScript = detectTestScript(repositoryProfile);
  const testProfile: TestProfile = { ...rawTestProfile, detectedTestScript: testScript ?? undefined };

  let importGraph = new Map<string, Set<string>>();
  const { testMappings, testGaps } = await stage('Test mapping', async () => {
    const testSide = [...repositoryProfile.testFiles, ...(repositoryProfile.helperFiles ?? []), ...(repositoryProfile.fixtureFiles ?? [])];
    const graphFiles = [...new Set([...testSide, ...repositoryProfile.sourceFiles])].slice(0, MAX_GRAPH_FILES);
    const resolver = await createResolver(repoPath, new Set(graphFiles));
    const graph = buildImportGraph(graphFiles, read, resolver);
    importGraph = graph;
    const productionSet = new Set(productionFiles);
    const reach = reachFromTests(graph, repositoryProfile.testFiles, (f) => productionSet.has(f));
    testProfile.coveredFiles = new Set(reach.keys());

    const testContents = new Map<string, string>();
    for (const t of repositoryProfile.testFiles) testContents.set(t, read(t) ?? '');
    const testCorpus = [...testContents.values()].join('\n').toLowerCase();
    const importsTraceable = repositoryProfile.testFiles.some((t) => (graph.get(t)?.size ?? 0) > 0);

    const mappings = buildTestMappings({ sourceFiles: productionFiles, testFiles: repositoryProfile.testFiles, reach, testCorpus, importsTraceable });
    const gaps = findTestingGaps({ symbols, routes, mappings, testProfile, testContents });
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
        testGaps.filter((g) => g.severity === 'critical' || g.severity === 'high').slice(0, 5), primaryFramework), [])
    : [];

  // ── 6. Configuration, dependencies, lockfiles, workflows ──────────────────
  status('analyzing_config');
  const configHealth: ConfigHealth = await stage('Configuration analysis', () => runConfigDoctor(repoPath, repositoryProfile, routes), {
    issues: [], envVars: [], portMentions: [], dockerfiles: [], ciFiles: [], hasEnvExample: false, hasDotenv: false,
    summary: 'Configuration analysis did not complete.',
  });
  const dependencies = await stage('Dependency analysis', () => analyzeDependencies(repoPath, repositoryProfile, read), null);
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
    ? { ...dependencies.report, lockfiles: lockfiles?.lockfiles ?? [] }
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
  const priorityFindings = buildPriorityFindings(testGaps, configHealth.issues, [...risky.values()], { knowledge, coupling });

  return {
    analysisId: opts.analysisId,
    repositoryProfile,
    symbols,
    routes,
    testProfile,
    testMappings,
    testGaps: testGaps.slice(0, MAX_REPORTED_GAPS),
    generatedTests,
    configHealth,
    priorityFindings,
    healthScore,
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
    warnings,
    scannedAt: new Date().toISOString(),
  };
}
