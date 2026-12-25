// ─── Core domain types for the Doctor Dev backend ────────────────────────────

// ─── Analysis ─────────────────────────────────────────────────────────────────

export type AnalysisStatus =
  | 'pending'
  | 'scanning'
  | 'analyzing_code'
  | 'analyzing_tests'
  | 'analyzing_config'
  | 'prioritizing'
  | 'complete'
  | 'error';

export interface Analysis {
  id: string;
  status: AnalysisStatus;
  statusLabel: string;
  repositoryPath: string;
  createdAt: string;
  completedAt?: string;
  error?: string;
  result?: AnalysisResult;
}

/** What history lists and trends need, without loading a full result. */
export interface AnalysisSummary {
  id: string;
  repositoryPath: string;
  createdAt: string;
  completedAt?: string;
  scores: Pick<HealthScore, 'overall' | 'testing' | 'configuration' | 'security' | 'grade' | 'notScored'> & { issues: number; gaps: number };
}

// ─── Repository Profile ───────────────────────────────────────────────────────

export type Language = 'typescript' | 'javascript' | 'mixed' | 'python' | 'java' | 'go' | 'rust' | 'ruby' | 'php' | 'c++' | 'unknown';
export type PackageManager = 'npm' | 'yarn' | 'pnpm' | 'bun' | 'pip' | 'poetry' | 'maven' | 'gradle' | 'cargo' | 'go-modules' | 'bundler' | 'composer' | 'unknown';
export type TestFramework = 'jest' | 'vitest' | 'mocha' | 'jasmine' | 'ava' | 'node-test' | 'pytest' | 'unittest' | 'junit' | 'cargo-test' | 'go-test' | 'rspec' | 'minitest' | 'phpunit' | 'pest' | 'unknown';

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

// ─── Code Symbol ─────────────────────────────────────────────────────────────

export type SymbolKind =
  | 'function'
  | 'class'
  | 'method'
  | 'arrow_function'
  | 'export'
  | 'route_handler'
  | 'middleware'
  | 'controller'
  | 'service'
  | 'utility';

export type SymbolImportance = 'critical' | 'high' | 'medium' | 'low';

export type SourceType =
  | 'production'
  | 'examples'
  | 'benchmarks'
  | 'fixtures'
  | 'tests'
  | 'documentation'
  | 'generated'
  | 'build'
  | 'configuration';

export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  filePath: string;
  sourceType: SourceType;
  lineStart: number;
  lineEnd: number;
  isExported: boolean;
  importance: SymbolImportance;
  importanceReasons: string[];
  isAsync: boolean;
  paramCount: number;
  /** Cyclomatic complexity (JavaScript/TypeScript functions only) */
  complexity?: number;
}

// ─── Routes ───────────────────────────────────────────────────────────────────

export interface RouteInfo {
  method: string;
  /** Path the application serves, including the prefixes of every router it is mounted under */
  path: string;
  /** Path as written in the router file, when a mount prefix was added to it */
  localPath?: string;
  /** Further full paths, for a router mounted more than once */
  otherPaths?: string[];
  /** Router variable the route was registered on */
  router?: string;
  filePath: string;
  sourceType: SourceType;
  handlerName?: string;
  /** File of the controller or view, when routes are declared away from their handlers */
  handlerFile?: string;
  /** Controller action, for frameworks whose tests call it by name */
  action?: string;
  /** Name tests can build the URL from: `route('users.show')`, `reverse('user-detail')`, `user_path` */
  name?: string;
  line: number;
  /** Whether a test sends this method to this path (production routes only) */
  tested?: boolean;
}

// ─── Test Profile ─────────────────────────────────────────────────────────────

export interface TestSuite {
  filePath: string;
  framework: TestFramework;
  testCount: number;
  describeBlocks: string[];
  itBlocks: string[];
  importsUnder: string[];
  inheritedFramework?: boolean;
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
  coveredFiles: Set<string>;
  detectedTestScript?: string;
  coverage: CoverageInfo;
  testFrameworkEvidence?: TestFrameworkEvidence;
}

// ─── Test Mapping ─────────────────────────────────────────────────────────────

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
  /** 0–1 confidence that the mapping is correct */
  confidence: number;
  /** Production modules between the test and this file (1 = imported directly) */
  depth?: number;
  evidence: string[];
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

// ─── Testing Gaps ─────────────────────────────────────────────────────────────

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
  /** 0–1 confidence */
  confidence: number;
  category: GapCategory;
  title: string;
  description: string;
  /** Relative path */
  filePath: string;
  symbolName?: string;
  /** Important exported symbols in the file, for file-level gaps */
  symbolNames?: string[];
  lineStart?: number;
  /** Why is this severity assigned? */
  reason: string;
  /** Concrete evidence from source code */
  evidence: string[];
  existingTests: string[];
  recommendedTests: string[];
  whyDoctorDevBelievesThis?: string;
  whyUncertain?: string;
}

// ─── Generated Test ───────────────────────────────────────────────────────────

export interface GeneratedTest {
  gapId: string;
  filePath: string;
  content: string;
  targetFile: string;
  targetSymbol?: string;
  framework: TestFramework | string;
}

// ─── Test Run ─────────────────────────────────────────────────────────────────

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

// ─── Config Issues ────────────────────────────────────────────────────────────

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

/** A copy-paste remedy for an issue: a command to run, a snippet, or a whole file. */
export interface QuickFix {
  label: string;
  language: 'bash' | 'yaml' | 'dotenv' | 'json' | 'dockerfile' | 'text';
  content: string;
  /** File the content belongs in, when it is a file or snippet */
  path?: string;
}

/** Categories scored under the testing dimension rather than configuration. */
export const TESTING_CATEGORIES: ReadonlySet<IssueCategory> = new Set<IssueCategory>(['tests']);

/** Categories scored under the security dimension rather than configuration. */
export const SECURITY_CATEGORIES: ReadonlySet<IssueCategory> = new Set<IssueCategory>(['security', 'supply_chain']);

export interface ConfigIssue {
  id: string;
  severity: IssueSeverity;
  /** 0–1 */
  confidence: number;
  category: IssueCategory;
  title: string;
  description: string;
  filePath?: string;
  line?: number;
  evidence: string[];
  recommendedFix: string;
  /** Copy-paste remedy shown with the issue */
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
  /** Values are NEVER stored — only name + secret flag */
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

// ─── Dependency Health ────────────────────────────────────────────────────────

/** A package imported by code but not declared where the importing file can rely on it. */
export interface DependencyProblem {
  name: string;
  /** package.json that should declare it (repo-relative) */
  manifest: string;
  /** Files that import it (repo-relative, first few) */
  files: string[];
  /** Production code imports it (rather than tests or tooling only) */
  inProduction: boolean;
}

export interface DependencyReport {
  /** package.json files analysed (repo-relative) */
  manifests: string[];
  declared: number;
  /** Imported but declared nowhere the importing file can see */
  unlisted: DependencyProblem[];
  /** Production code of an unbundled package imports a devDependency */
  devOnlyInProduction: DependencyProblem[];
  /** Runtime dependencies nothing appears to use */
  unused: Array<{ name: string; manifest: string }>;
  /** Lockfiles found (repo-relative) */
  lockfiles: string[];
}

// ─── Workflow Security ────────────────────────────────────────────────────────

export interface WorkflowReport {
  workflows: string[];
  /** `uses:` references to actions outside actions/* and github/* */
  thirdPartyActions: number;
  /** Of those, pinned to a full commit SHA */
  pinnedActions: number;
  /** Workflows that set `permissions:` at the top level */
  workflowsWithPermissions: number;
  hasDependencyUpdateTool: boolean;
}

// ─── Change Hotspots ──────────────────────────────────────────────────────────

/** A production file that changes often; risky when tests do not cover it. */
export interface ChangeHotspot {
  filePath: string;
  /** Commits touching the file in the analysed history */
  commits: number;
  /** Distinct authors (count only — names are never stored) */
  authors: number;
  lastChanged: string;
  importance: SymbolImportance;
  coverageStatus: CoverageStatus;
  /** Highest cyclomatic complexity of a function in the file, when known */
  complexity?: number;
  /** 0–1: change frequency × importance × complexity × missing test evidence */
  risk: number;
}

/** How concentrated knowledge of the code is (truck factor). Counts only: author names are never stored. */
export interface KnowledgeRisk {
  /** Fewest authors whose departure leaves over half the files without a remaining main author */
  busFactor: number;
  authors: number;
  filesAnalyzed: number;
  /** Frequently changed production files only one person has touched */
  soloHotFiles: Array<{ filePath: string; commits: number }>;
}

/** Two files that keep changing in the same commits (code-maat's temporal coupling). */
export interface ChangeCoupling {
  a: string;
  b: string;
  /** Commits that changed both */
  together: number;
  /** together ÷ average commits of the two files, 0–1 */
  degree: number;
  /** Neither file imports the other: the dependency is invisible in the code */
  hidden: boolean;
}

export interface GitActivity {
  commitsAnalyzed: number;
  firstCommitDate?: string;
  lastCommitDate?: string;
  /** History was cut short (shallow clone or commit limit) */
  truncated: boolean;
}

// ─── Test hygiene, vulnerabilities, config, comparison ───────────────────────

export interface TestHygieneReport {
  focused: Array<{ file: string; line: number }>;
  skipped: number;
  skippedFiles: string[];
}

export interface VulnerablePackage {
  name: string;
  version: string;
  ecosystem: string;
  /** Declared directly in a manifest, rather than pulled in by another package */
  direct: boolean;
  /** Installed only for development; scored one level lower */
  dev: boolean;
  severity: IssueSeverity;
  ids: string[];
  summaries: string[];
  fixedIn?: string;
}

export interface VulnerabilityReport {
  /** False when the scan was not requested */
  checked: boolean;
  source: 'osv.dev';
  lockfiles: string[];
  packagesScanned: number;
  vulnerable: VulnerablePackage[];
  /** Set when the database could not be reached; findings are then incomplete */
  error?: string;
}

/** `.doctordev.json` at the repository root. */
export interface DoctorDevConfig {
  ignore?: string[];
  /** Categories (`supply_chain`), gap kinds (`testing/no_test`), or `testing` to switch off */
  disable?: string[];
  failUnder?: number;
  failOn?: 'critical' | 'high' | 'medium' | 'low';
  vulnerabilities?: boolean;
}

export interface AppliedConfig {
  file: string;
  ignore: string[];
  disable: string[];
  /** Findings removed by ignore and disable */
  suppressed: number;
}

export interface FindingRef {
  key: string;
  kind: 'issue' | 'gap';
  title: string;
  severity: IssueSeverity;
  filePath?: string;
  line?: number;
}

/** One file a branch changed, with the functions its changed lines fall into. */
export interface ChangedFile {
  filePath: string;
  /** Test evidence; undefined for files that are not production code */
  coverageStatus?: CoverageStatus;
  symbols: string[];
}

/** What a branch or working tree changed since a git revision, and what is wrong in those files. */
export interface ChangeReview {
  base: string;
  filesChanged: number;
  productionFiles: number;
  /** Changed production files no test loads */
  untested: ChangedFile[];
  files: ChangedFile[];
  /** Findings located in the changed files */
  findings: FindingRef[];
}

/** What changed since an earlier scan of the same repository. */
export interface ScanComparison {
  previousScannedAt: string;
  scoreBefore: number;
  gradeBefore: HealthScore['grade'];
  scoreAfter: number;
  gradeAfter: HealthScore['grade'];
  newFindings: FindingRef[];
  fixedFindings: FindingRef[];
  unchanged: number;
}

// ─── Health Score ─────────────────────────────────────────────────────────────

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
  /** Dimensions with nothing to measure; they are left out of `overall` instead of counting as perfect */
  notScored?: ScoreDimension[];
}

/** One fix and what it is worth, given the fixes before it. */
export interface FixStep {
  title: string;
  action: string;
  dimension: ScoreDimension;
  filePath?: string;
  line?: number;
  /** The finding comes with a command or snippet to copy */
  quickFix: boolean;
  /** Points added to the overall score */
  gain: number;
  scoreAfter: number;
  gradeAfter: HealthScore['grade'];
}

/** The few fixes that raise the score most, in order. */
export interface FixPlan {
  steps: FixStep[];
  /** How many of the steps reach a better grade, when they do */
  stepsToNextGrade?: number;
}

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

// ─── Priority Finding ─────────────────────────────────────────────────────────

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

// ─── Full Result ──────────────────────────────────────────────────────────────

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
  /** Frequently changed production files, riskiest first */
  hotspots?: ChangeHotspot[];
  gitActivity?: GitActivity;
  knowledge?: KnowledgeRisk;
  coupling?: ChangeCoupling[];
  testHygiene?: TestHygieneReport;
  vulnerabilityReport?: VulnerabilityReport;
  config?: AppliedConfig;
  comparison?: ScanComparison;
  /** Present when the scan was asked to review changes since a git revision */
  changes?: ChangeReview;
  /** Non-fatal problems hit during analysis (a stage that failed and was skipped) */
  warnings?: string[];
  scannedAt: string;
}

// ─── API ──────────────────────────────────────────────────────────────────────

export interface AnalyzeRequest {
  repositoryPath: string;
  runTests?: boolean;
  generateTests?: boolean;
  checkVulnerabilities?: boolean;
}

export interface ApiError {
  error: string;
  detail?: string;
}
