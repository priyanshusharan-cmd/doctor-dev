// Frontend types — mirrors backend/src/types/index.ts exactly.

export type AnalysisStatus =
  | 'pending'
  | 'scanning'
  | 'analyzing_code'
  | 'analyzing_tests'
  | 'analyzing_config'
  | 'prioritizing'
  | 'complete'
  | 'error';

export interface AnalysisPoll {
  id: string;
  status: AnalysisStatus;
  statusLabel: string;
  repositoryPath: string;
  createdAt: string;
  completedAt?: string;
  error?: string;
}

export type Language = 'typescript' | 'javascript' | 'mixed' | 'python' | 'java' | 'go' | 'rust' | 'ruby' | 'php' | 'c++' | 'unknown';
export type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun' | 'pip' | 'poetry' | 'maven' | 'gradle' | 'cargo' | 'go-modules' | 'bundler' | 'composer' | 'unknown';
export type TestFramework = 'jest' | 'vitest' | 'mocha' | 'jasmine' | 'ava' | 'node-test' | 'pytest' | 'unittest' | 'junit' | 'cargo-test' | 'go-test' | 'rspec' | 'phpunit' | 'unknown';

export interface TestFrameworkEvidence {
  framework: TestFramework | string;
  confidence: number;
  evidence: string[];
  executionModel: 'cli_runner' | 'custom_script' | 'builtin_runner' | 'unknown';
}

export interface RepositoryProfile {
  name: string;
  description?: string;
  language: Language;
  primaryEcosystem?: string;
  packageManager: PackageManager;
  framework?: string;
  testFrameworks: TestFramework[];
  testFrameworkEvidence?: TestFrameworkEvidence;
  nodeVersion?: string;
  isMonorepo: boolean;
  workspaces: string[];
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
  isGitRepo: boolean;
  gitRemote?: string;
  totalFiles: number;
  sourceFiles: string[];
  testFiles: string[];
  fixtureFiles?: string[];
  helperFiles?: string[];
  benchmarkFiles?: string[];
  configFiles: string[];
  entryPoints: string[];
  hasTypes: boolean;
}

export interface CodeSymbol {
  name: string;
  kind: string;
  filePath: string;
  lineStart: number;
  lineEnd: number;
  isExported: boolean;
  importance: 'critical' | 'high' | 'medium' | 'low';
  importanceReasons: string[];
  isAsync: boolean;
  paramCount: number;
}

export interface RouteInfo {
  method: string;
  /** Path the application serves, mount prefixes included */
  path: string;
  /** Path as written in the router file, when it differs */
  localPath?: string;
  /** Whether a test sends this method to this path (production routes only) */
  tested?: boolean;
  filePath: string;
  handlerName?: string;
  /** File of the controller or view, when routes are declared away from their handlers */
  handlerFile?: string;
  line: number;
}

export interface TestSuite {
  filePath: string;
  framework: TestFramework;
  testCount: number;
  describeBlocks: string[];
  itBlocks: string[];
  importsUnder: string[];
  inheritedFramework?: boolean;
}

export type GlobalCoverageStatus =
  | 'ACTUAL_COVERAGE'
  | 'EVIDENCE_BASED'
  | 'UNAVAILABLE';

export interface CoverageInfo {
  status: GlobalCoverageStatus;
  percentage?: number;
  reason: string;
}

export interface TestProfile {
  totalTestFiles: number;
  totalTestCount: number;
  totalTestSuites?: number;
  suites: TestSuite[];
  classifiedTestFiles?: {
    filePath: string;
    category: 'unit' | 'integration' | 'fixture' | 'helper' | 'benchmark' | 'example';
    testCount: number;
  }[];
  coveredFiles: string[];
  detectedTestScript?: string;
  coverage: CoverageInfo;
  testFrameworkEvidence?: TestFrameworkEvidence;
}

export type CoverageStatus =
  | 'DIRECTLY_TESTED'
  | 'INDIRECTLY_TESTED'
  | 'PARTIALLY_TESTED'
  | 'NOT_ENOUGH_EVIDENCE'
  | 'NOT_TESTED';

export interface TestMapping {
  sourceFile: string;
  sourceSymbol?: string;
  relatedTests: string[];
  coverageStatus: CoverageStatus;
  confidence: number;
  /** Production modules between the test and this file (1 = imported directly) */
  depth?: number;
  evidence: string[];
}

export type GapSeverity = 'critical' | 'high' | 'medium' | 'low';
export type GapCategory =
  | 'no_test'
  | 'missing_error_test'
  | 'missing_edge_case'
  | 'missing_auth_test'
  | 'missing_integration_test'
  | 'partial_test';

export interface TestGap {
  id: string;
  severity: GapSeverity;
  confidence: number;
  category: GapCategory;
  title: string;
  description: string;
  filePath: string;
  symbolName?: string;
  /** Important exported symbols in the file, for file-level gaps */
  symbolNames?: string[];
  lineStart?: number;
  reason: string;
  evidence: string[];
  existingTests: string[];
  recommendedTests: string[];
  whyDoctorDevBelievesThis?: string;
  whyUncertain?: string;
}

export interface GeneratedTest {
  gapId: string;
  filePath: string;
  content: string;
  targetFile: string;
  targetSymbol?: string;
  framework: string;
}

export type TestRunStatus = 'not_run' | 'running' | 'passed' | 'failed' | 'error';

export interface TestFailure {
  name: string;
  error: string;
  file?: string;
}

export interface TestRunResult {
  status: TestRunStatus;
  command: string;
  exitCode: number;
  duration: number;
  testsRun: number;
  passed: number;
  failed: number;
  skipped: number;
  stdout: string;
  stderr: string;
  failures: TestFailure[];
}

export type IssueSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type IssueCategory =
  | 'environment'
  | 'runtime'
  | 'package'
  | 'ports'
  | 'docker'
  | 'ci'
  | 'documentation'
  | 'scripts'
  | 'security'
  | 'dependencies'
  | 'supply_chain'
  | 'tests';

export interface QuickFix {
  label: string;
  language: 'bash' | 'yaml' | 'dotenv' | 'json' | 'dockerfile' | 'text';
  content: string;
  path?: string;
}

export interface ConfigIssue {
  id: string;
  severity: IssueSeverity;
  confidence: number;
  category: IssueCategory;
  title: string;
  description: string;
  filePath?: string;
  line?: number;
  evidence: string[];
  recommendedFix: string;
  fix?: QuickFix;
  affectedFiles?: string[];
  whyDoctorDevBelievesThis?: string;
  whyUncertain?: string;
}

export type EnvVarCategory =
  | 'APPLICATION'
  | 'DATABASE'
  | 'SERVICE'
  | 'CI_CD'
  | 'OS_SHELL'
  | 'NODE_RUNTIME'
  | 'TEST'
  | 'BENCHMARK'
  | 'TOOLING'
  | 'UNKNOWN';

export interface EnvVarInfo {
  name: string;
  category?: EnvVarCategory;
  definedIn: string[];
  usedIn: string[];
  hasDefault: boolean;
  /** Code copes when it is missing, without a written default */
  optional?: boolean;
  /** Read by the code, and named in no template, document, or deploy file */
  undocumented?: boolean;
  isSecret: boolean;
}

export type PortRole =
  | 'server_listen'
  | 'client_dest'
  | 'docker_expose'
  | 'env_fallback'
  | 'doc_reference'
  | 'unknown';

export interface PortMention {
  port: number;
  filePath: string;
  context: string;
  line: number;
  role?: PortRole;
  isServerListen?: boolean;
}

export interface ConfigHealth {
  issues: ConfigIssue[];
  envVars: EnvVarInfo[];
  portMentions: PortMention[];
  dockerfiles: string[];
  ciFiles: string[];
  hasEnvExample: boolean;
  hasDotenv: boolean;
  summary: string;
}

export type HealthState = 'healthy' | 'needs_attention' | 'critical';

export type ScoreDimension = 'testing' | 'configuration' | 'security';

/** One explained contribution to a dimension score. */
export interface ScoreFactor {
  dimension: ScoreDimension;
  label: string;
  /** Points this factor moved the dimension score (negative = deduction) */
  points: number;
  detail?: string;
}

export interface HealthScore {
  overall: number;
  testing: number;
  configuration: number;
  security: number;
  state: HealthState;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  /** Why each dimension has its value, largest deductions first */
  factors: ScoreFactor[];
  /** Dimensions with nothing to measure; left out of `overall` */
  notScored?: ScoreDimension[];
}

/** One fix and what it is worth, given the fixes before it. */
export interface FixStep {
  title: string;
  action: string;
  dimension: ScoreDimension;
  filePath?: string;
  line?: number;
  quickFix: boolean;
  gain: number;
  scoreAfter: number;
  gradeAfter: HealthScore['grade'];
}

/** The few fixes that raise the score most, in order. */
export interface FixPlan {
  steps: FixStep[];
  stepsToNextGrade?: number;
}

/** Scores kept for history lists and trends. */
export type ScoreSummary = Pick<HealthScore, 'overall' | 'testing' | 'configuration' | 'security' | 'grade' | 'notScored'> & { issues: number; gaps: number };

/** How much of the production code has test evidence. */
export interface TestEvidenceSummary {
  productionFiles: number;
  directlyTested: number;
  indirectlyTested: number;
  partiallyTested: number;
  untested: number;
  /** Importance-weighted share of production code with test evidence, 0–1 */
  weightedRatio: number;
  routes: number;
  untestedRoutes: number;
}

export type FindingLevel = 'critical' | 'high' | 'medium' | 'low';

export interface PriorityFinding {
  id: string;
  level: FindingLevel;
  title: string;
  description: string;
  category: 'testing' | 'configuration' | 'security' | 'reliability';
  recommendation: string;
  estimatedImpact: string;
  sourceGapIds: string[];
  sourceIssueIds: string[];
}

// ─── Dependency health, workflow security, change hotspots ────────────────────

export interface DependencyProblem {
  name: string;
  manifest: string;
  files: string[];
  inProduction: boolean;
}

export interface DependencyReport {
  manifests: string[];
  declared: number;
  unlisted: DependencyProblem[];
  devOnlyInProduction: DependencyProblem[];
  unused: Array<{ name: string; manifest: string }>;
  lockfiles: string[];
}

export interface WorkflowReport {
  workflows: string[];
  thirdPartyActions: number;
  pinnedActions: number;
  workflowsWithPermissions: number;
  hasDependencyUpdateTool: boolean;
}

export interface ChangeHotspot {
  filePath: string;
  commits: number;
  authors: number;
  lastChanged: string;
  importance: 'critical' | 'high' | 'medium' | 'low';
  coverageStatus: CoverageStatus;
  complexity?: number;
  /** 0–1: change frequency × importance × complexity × missing test evidence */
  risk: number;
}

export interface KnowledgeRisk {
  busFactor: number;
  authors: number;
  filesAnalyzed: number;
  soloHotFiles: Array<{ filePath: string; commits: number }>;
}

export interface ChangeCoupling {
  a: string;
  b: string;
  together: number;
  degree: number;
  hidden: boolean;
}

export interface TestHygieneReport {
  focused: Array<{ file: string; line: number }>;
  skipped: number;
  skippedFiles: string[];
}

export interface VulnerablePackage {
  name: string;
  version: string;
  ecosystem: string;
  direct: boolean;
  dev: boolean;
  severity: IssueSeverity;
  ids: string[];
  summaries: string[];
  fixedIn?: string;
}

export interface VulnerabilityReport {
  checked: boolean;
  source: 'osv.dev';
  lockfiles: string[];
  packagesScanned: number;
  vulnerable: VulnerablePackage[];
  error?: string;
}

export interface AppliedConfig {
  file: string;
  ignore: string[];
  disable: string[];
  suppressed: number;
}

export interface FindingRef {
  key: string;
  kind: 'issue' | 'gap';
  title: string;
  severity: IssueSeverity;
  filePath?: string;
}

export interface ScanComparison {
  previousScannedAt: string;
  scoreBefore: number;
  gradeBefore: 'A' | 'B' | 'C' | 'D' | 'F';
  scoreAfter: number;
  gradeAfter: 'A' | 'B' | 'C' | 'D' | 'F';
  newFindings: FindingRef[];
  fixedFindings: FindingRef[];
  unchanged: number;
}

export interface GitActivity {
  commitsAnalyzed: number;
  firstCommitDate?: string;
  lastCommitDate?: string;
  truncated: boolean;
}

export interface AnalysisResult {
  analysisId: string;
  repositoryProfile: RepositoryProfile;
  symbols: CodeSymbol[];
  routes: RouteInfo[];
  testProfile: TestProfile;
  testMappings: TestMapping[];
  testGaps: TestGap[];
  generatedTests: GeneratedTest[];
  configHealth: ConfigHealth;
  priorityFindings: PriorityFinding[];
  healthScore: HealthScore;
  fixPlan?: FixPlan;
  testRunResult?: TestRunResult;
  testEvidence?: TestEvidenceSummary;
  dependencyReport?: DependencyReport;
  workflowReport?: WorkflowReport;
  hotspots?: ChangeHotspot[];
  gitActivity?: GitActivity;
  knowledge?: KnowledgeRisk;
  coupling?: ChangeCoupling[];
  testHygiene?: TestHygieneReport;
  vulnerabilityReport?: VulnerabilityReport;
  config?: AppliedConfig;
  comparison?: ScanComparison;
  /** Non-fatal problems hit during analysis (a stage that failed and was skipped) */
  warnings?: string[];
  scannedAt: string;
}

// UI
export type ActiveTab = 'overview' | 'testing' | 'configuration' | 'validation' | 'report';
