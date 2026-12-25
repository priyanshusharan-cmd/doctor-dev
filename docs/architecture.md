# Doctor Dev — Architecture

## System Overview

Doctor Dev is a two-service application:

- **Frontend** (React + Vite, port 5173) — developer dashboard
- **Backend** (Node.js + Express, port 3001) — analysis engine

The frontend is a pure client that polls the backend for analysis progress and results.
No WebSockets are used — a simple polling interval of 1.2 seconds is sufficient.

## Backend Architecture

### Directory Structure

```
backend/src/
├── server.ts              Express app entry point
├── types/
│   └── index.ts           Single source of truth for all types
├── routes/
│   └── analysisRoutes.ts  Route definitions (thin layer)
├── controllers/
│   └── analysisController.ts  HTTP handler logic
├── services/
│   ├── pipeline.ts            Every analysis stage, shared by the API, the CLI, and MCP
│   ├── analysisService.ts     Background jobs for the API
│   ├── prioritizationService.ts  Health score + priority findings
│   └── fixPlan.ts             The fixes that raise the score most
├── analyzers/
│   ├── repositoryAnalyzer.ts  File scanner
│   ├── ecosystem.ts           Language, package manager, and framework
│   ├── testFrameworks.ts      Test runner, with the evidence for it
│   ├── codeAnalyzer.ts        AST symbol + route extraction (ts-morph)
│   ├── importance.ts          Word-level auth/payment/DB importance rules
│   ├── importGraph.ts         ESM/CJS/Python import graph + test reach
│   ├── pathAliases.ts         tsconfig/jsconfig paths and package.json imports, per folder
│   ├── routeExtractor.ts      Endpoints a file defines (Express, NestJS, Next.js)
│   ├── routeMounts.ts         Full route paths through router mounts
│   ├── djangoRoutes.ts        Django routes through include(), views, and DRF routers
│   ├── routeTests.ts          One index of every URL and route name in the tests
│   ├── changeSet.ts           What a branch changed, and what is wrong there
│   ├── configAnalyzer.ts      Test profile + env var categories
│   ├── testPilot.ts           Test evidence mapping and gaps
│   ├── testGenerator.ts       Test skeletons in the repository's own layout
│   ├── configDoctor.ts        Runs the checks below; docs and scripts (service vs library)
│   ├── envUsage.ts, envVars.ts  Variables code reads, how much it needs them, and who documents them
│   ├── portsAndDocker.ts      Ports, container user, and Compose secrets
│   ├── instructionDocs.ts     Paths in AGENTS.md and similar files that do not exist
│   ├── pythonDependencies.ts  Python imports against pythonManifests.ts and pythonPackages.ts
│   ├── runtimeVersions.ts     Node/Python versions across engines, Docker, .nvmrc, README
│   ├── documentedCommands.ts  Scripts and make targets that do not exist
│   ├── dockerBuild.ts         Dockerfile and Compose against package.json and the app
│   ├── envTemplates.ts        Unused template variables, .env files git would commit
│   ├── ciAnalyzer.ts          CI install/test/Node-version checks across workflows
│   ├── securityScanner.ts     Committed .env files + hardcoded keys
│   └── languages/             JavaScript/TypeScript, Python, PHP, Ruby, Go, Java/Kotlin, Rust adapters
├── mcp/
│   ├── protocol.ts            JSON-RPC and both protocol generations
│   ├── tools.ts               scan_repository, review_changes, explain_finding, suggest_tests
│   └── server.ts              stdio loop
├── runners/
│   └── testRunner.ts          Controlled test execution (execa)
├── models/
│   ├── analysisStore.ts       Running and finished analyses
│   ├── analysisArchive.ts     Finished analyses on disk
│   └── dataDirectory.ts       Whether and where they are saved
└── utils/
    ├── repoFiles.ts           Globs limited to files git considers part of the project
    └── security.ts            Path sanitization, secret detection
```

### Analysis Pipeline

`services/pipeline.ts` (`runAnalysisPipeline`) is shared by the HTTP API, the CLI, and the MCP server. It never touches the analysis store; the API wraps it with status updates and the CLI calls it inline.

0. **Config** — `.doctordev.json` is validated with zod; `ignore` globs are removed from every file list, `disable` drops categories after analysis. An invalid file becomes a warning.
1. **Scanning** — fast-glob discovers all source, test, and config files, minus everything git ignores (`git ls-files` sets the scope for the whole scan through `AsyncLocalStorage`) and generated files. `git log` (no shell, `--relative -- .`) starts in parallel.
2. **Analyzing code** — ts-morph extracts symbols, routes, and the cyclomatic complexity of every function (`complexity.ts`); Python, PHP, Ruby, Go, Java, Kotlin, and Rust are read with patterns over text whose strings and comments are blanked out. Routes are then rewritten to the path they are served at
3. **Analyzing tests** — a file graph maps each production file to the tests that load it. Languages whose tests do not import files by path (PHP, Ruby, Go, Java, Kotlin, Rust) link files by the names they use (`linkFiles` in their adapter). A test that requests a Laravel, Rails, or Django route is also linked to its controller (`handlerFile`); untested files and routes become gaps. Git history then ranks hotspots (churn × importance × complexity × missing evidence), raises the severity of untested hotspots, and yields the bus factor and change coupling (`teamHistory.ts`, author names hashed on read)
4. **Analyzing config** — env vars, Docker, CI, README, secrets (`configDoctor.ts`), dependencies and lockfiles (`dependencyAnalyzer.ts`, `pythonDependencies.ts`, `lockfileAnalyzer.ts`), GitHub Actions (`workflowSecurity.ts`), committed `.only`/skipped tests (`testHygiene.ts`), and — only when asked — osv.dev advisories (`vulnerabilities.ts`)
5. **Prioritizing** — gaps + issues are ranked; the health score is computed with every deduction recorded as a factor (see "How the score works" in the README). The API compares the result with the previous scan of the same repository (`compare.ts`); the CLI does the same with `--baseline`. `fixPlan.ts` then scores the repository again without each finding, and picks the largest gain step by step. With `--since`, `changeSet.ts` narrows the result to the files a branch changed
6. **Complete** — the result is stored (API; on disk for local use, in memory only on a deployment) or rendered and exported (CLI: terminal, JSON, Markdown, SARIF, badge, GitHub annotations)

Each stage updates the `Analysis.status` field, which the frontend reads via polling. Stages after scanning are isolated: if one fails, it is skipped, recorded in `result.warnings`, and shown in the UI instead of failing the whole analysis.

### Security Constraints

| Constraint | Implementation |
|-----------|---------------|
| Path traversal prevention | `resolveRepoPath()` normalizes and validates all paths |
| Null byte rejection | Checked before path normalization |
| Secret value redaction | Values are never stored; only names are reported |
| Safe test execution | `isSafeTestScript()` validates before `execa()` |
| Read-only analysis | No file is written to the target repository |
| Local by default | The server binds to 127.0.0.1 unless `NODE_ENV=production` or `HOST` says otherwise |
| Private history | Archived reports are readable by their owner only; ids are validated before any file access |
| No option injection | Git revisions are validated, and clone URLs follow `--` |
| File size cap | Files > 2 MB are skipped |

## Frontend Architecture

### Directory Structure

```
frontend/src/
├── App.tsx            Root component — session state, polling, tab routing
├── api/
│   └── client.ts      Typed fetch-based REST client
├── components/        Reusable primitives
│   ├── Header.tsx
│   ├── RepoSelector.tsx
│   ├── AnalysisProgress.tsx
│   ├── HealthScoreCard.tsx
│   ├── RepoOverviewCard.tsx
│   ├── TestGapCard.tsx
│   └── ConfigIssueCard.tsx
├── pages/             Tab-level page components
│   ├── EmptyDashboard.tsx
│   ├── OverviewPage.tsx
│   ├── TestingPage.tsx
│   ├── ConfigurationPage.tsx
│   ├── ValidationPage.tsx
│   └── ReportPage.tsx
├── lib/
│   └── utils.ts       Severity colors, labels, formatters
└── types/
    └── index.ts       Frontend types (mirrors backend)
```

### State Management

No external state library. All state lives in `App.tsx`:

```typescript
const [status, setStatus] = useState<AnalysisStatus>('pending');
const [result, setResult] = useState<AnalysisResult | null>(null);
const [error, setError] = useState<string | null>(null);
```

Polling uses `setInterval` with a `useRef` for cleanup.

## API Contract

```
POST /api/analyze
  Body: { repositoryPath: string, runTests?: boolean, generateTests?: boolean }
  Response 202: { analysisId: string, status: "pending" }
  Response 400: { error: string, detail?: string }

GET /api/analysis/:id
  Response 200: Analysis object (with result when complete)
  Response 404: { error: "Analysis not found" }

GET /api/analyses
  Response 200: Analysis[] (status and scores, no results), newest first

GET /api/health
  Response 200: { status: "ok", service: "doctor-dev", version: "...", timestamp: "..." }
```
