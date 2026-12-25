# Doctor Dev — Project Status

## Current Phase
**Phase 9 — Python, PHP, and Ruby as accurate as JavaScript (1.3.0)** ✅

---

## Phase History

### ✅ Phase 0 — Greenfield Initialization
- Root `package.json`, `AGENTS.md`, `.gitignore`
- Backend: Express + TypeScript
- Frontend: React + Vite + TypeScript + Tailwind

### ✅ Phase 1 — Product Shell & UI Foundation
- Full tabbed dashboard (Overview / Testing / Configuration / Validation / Report)
- All empty states, loading state, error state
- RepoSelector with path input + demo button
- Header with disabled-tab logic pre-result

### ✅ Phase 2 — Backend + Repository Analyzer
- `POST /api/analyze` → returns analysisId
- `GET /api/analysis/:id` → status + full result
- Repository file scanner (fast-glob, ignore dirs)
- Technology detection (language, framework, package manager, test frameworks)
- Security: path sanitization, path traversal rejection, secret redaction

### ✅ Phase 3/4/5 — TestPilot + ConfigDoctor + Unified Pipeline
### ✅ Phase 6 — Test Evidence Model & Language Adapters
- Replaced naive filename matching with Layered Evidence Model (Actual Coverage, Evidence Based, Unavailable)
- Refactored `CodeSymbol` and `RouteInfo` to track `SourceType` (production, tests, examples, fixtures)
- Updated gap detection to ignore non-production code and properly downgrade confidence when testing evidence is insufficient
- Overhauled Health Score algorithm to avoid heavily penalizing mature repositories due to heuristic blindspots
- Created `LanguageAdapter` architecture for extending support to Python, Java, Go, C++, Rust, C#, PHP (JS/TS & Python stubs implemented)
- Successfully benchmarked against Express and Fastify to ensure mature projects score realistically

### ✅ Phase 7 — Release Risk, Supply Chain & CI (1.1.0)
Ideas borrowed from CodeScene (hotspots), knip (dependency drift), OpenSSF Scorecard (workflow security),
and CI-native scanners (SARIF, quality gates, badges).
- `services/pipeline.ts`: the analysis pipeline runs without the HTTP store, shared by the API and the CLI
- `gitHistory.ts`: change hotspots = churn × importance × missing tests; untested hotspots raise gap severity
- `dependencyAnalyzer.ts` / `lockfileAnalyzer.ts`: undeclared imports, devDependencies in unbundled runtime code,
  unused runtime deps, conflicting/missing lockfiles, and `npm ci` / `cache: npm` without a lockfile
- `workflowSecurity.ts`: script injection, pull_request_target checkouts, write-all tokens, missing permissions,
  unpinned third-party actions, no Dependabot/Renovate (new `dependencies` and `supply_chain` categories)
- `cli/`: `npm run scan`, `--fail-under`, `--fail-on`, SARIF/JSON/Markdown/badge output, GitHub annotations + job summary
- `GET /api/analysis/:id/export/:format` (sarif, markdown, badge.svg, badge.json); `action.yml` composite action
- `.env` files that git ignores are no longer reported as committed
- UI: Dependencies and GitHub Actions panels, issue category filter, change hotspots (Overview + TestPilot),
  "Run it on every pull request" card with SARIF, badge, and workflow snippet
- CI for this repository (pinned actions, least-privilege token, self-scan) and Dependabot

### ✅ Phase 8 — Accuracy, languages, pull requests, agents (1.2.0)
Started from scanning real repositories and tracing every wrong result to its cause.
- **Accuracy:** `utils/repoFiles.ts` leaves out git-ignored files; generated files are skipped; aliases come from the closest
  tsconfig (`pathAliases.ts`); pytest's implicit `conftest.py` is linked; a repository without code no longer gets testing points
- **Routes:** `routeExtractor.ts` (chains, NestJS, Next.js), `routeMounts.ts` (full paths), `routeTests.ts` (match by HTTP method)
- **Languages:** Go, Java/Kotlin, and Rust adapters with symbols, complexity, routes, and test links
- **Contradictions:** `runtimeVersions.ts`, `documentedCommands.ts`, `dockerBuild.ts`, `envTemplates.ts`, `workflowExposure.ts`
- **Fix plan:** `services/fixPlan.ts` scores the repository again without each finding and picks the largest gains
- **Pull requests:** `--since <ref>` and the action's `changed-only`; gates and annotations cover only changed files
- **History:** `models/analysisArchive.ts` keeps the last 50 analyses in `.doctor-dev/` on your own computer; a deployment
  saves nothing (`dataDirectory.ts`), as the privacy policy promises; score trend in the dashboard
- **MCP server:** `doctor-dev mcp`, no extra dependency, protocol 2026-07-28 and the older `initialize` handshake
- GitHub clones fetch 300 commits without old file contents, so change hotspots work for them too
- `npm run lint` checks for unused code (it used to print "lint ok"); the server listens on localhost outside production

### ✅ Phase 9 — Python, PHP, Ruby, and false alarms (1.3.0)
Started from scanning 29 public projects with 1.2 and tracing the wrong findings to their causes.
- **Environment variables:** `envUsage.ts` tells required, optional, and defaulted reads apart in every supported language; the Python
  default check could never match. Long lists become one finding
- **Ecosystems:** `ecosystem.ts` and `testFrameworks.ts`; a Laravel, Rails, or Django project with a `package.json` is not Node
- **PHP and Ruby:** adapters with symbols, complexity, and links; Laravel, Symfony, Slim, and Rails routes with their names
- **Django:** `djangoRoutes.ts` follows `include()`, class-based views, and DRF routers
- **Route tests:** `routeTests.ts` is an index built once: URLs, concatenated URLs, route names, and Rails controller actions.
  A request in a test links it to the controller behind the route
- **Python dependencies:** `pythonDependencies.ts`, checked on 30 projects; reports only what a lockfile or the declared list proves
- **Instruction files:** `instructionDocs.ts` finds commands and paths in AGENTS.md, CONTRIBUTING.md, and editor rules that are gone
- **Hostile input:** `^\s*` in multi-line patterns took quadratic time on blank lines, in new and old code
- **Project:** npm package prepared (`docs/releasing.md`), `npm run check:package`, CodeQL, security policy, contributing guide, issue forms

**TestPilot Updates**
- Test file detection (Jest, Vitest, Mocha)
- Evidence-based test mapping using exact name, import trees, and heuristic paths
- Test gap detection: no_test, missing_error_test, missing_edge_case, missing_auth_test
- API route gap detection
- Evidence-based, confidence-scored gaps
- Test skeleton generation for critical/high gaps

**ConfigDoctor**
- Env var scanning (used vs documented)
- Port mention detection + conflict detection
- Docker analysis (npm ci, USER directive)
- CI/CD analysis (Node version, install step, test step)
- Documentation analysis (README completeness)
- Runtime analysis (test script presence)

**Unified pipeline**
- `scanning → analyzing_code → analyzing_tests → analyzing_config → prioritizing → complete`
- Priority findings derived from real findings
- Health score (0–100) based on actual gaps and issues
- Grade A–F, state: healthy / needs_attention / critical

**Frontend**
- All tabs wired to real backend data
- AnalysisProgress shows real pipeline steps
- TestGapCard: expandable with evidence, reason, recommended tests
- ConfigIssueCard: expandable with evidence, fix
- OverviewPage: priority findings + real stats
- TestingPage: coverage bar reflects `CoverageInfo` (Actual, Evidence Based, Unavailable)
- ConfigurationPage: issues, env var table, port list, config file strip
- ValidationPage: test run results + generated test code
- ReportPage: Markdown + JSON download

---

## Run Commands

```bash
# Install
npm install && npm install --prefix backend && npm install --prefix frontend

# Dev (both services)
npm run dev

# Build
npm run build

# Typecheck
npm run typecheck
```

**Backend:** http://localhost:3001
**Frontend:** http://localhost:5173
**Health:** http://localhost:3001/api/health

## Demo

```bash
# Analyze the included demo repository
curl -X POST http://localhost:3001/api/analyze \
  -H 'Content-Type: application/json' \
  -d '{"repositoryPath":"/absolute/path/to/dev-guard/demo-repository","generateTests":true}'
```

Or use the **Try Demo Repository** button in the UI (set `DEMO_REPO_PATH` env).

---

## Known Issues
- Test execution (`runTests: true`) requires the target repo to have its own `node_modules`
- History cloning is tested against a local git remote, not yet against github.com
- Rust support is tested on small fixtures only; the other languages were also checked on real projects
- Rails routes added by engines and Laravel routes added by packages are not seen
- C#, C++, and other languages have no adapter

## Scan from the terminal

```bash
npm run scan -- demo-repository
npm run scan -- . --since main --fail-on high
npm run scan -- . --fail-under 60 --sarif doctor-dev.sarif
```

## Next Phase
- First npm release (needs an npm account; the steps are in `docs/releasing.md`)
- Composer and Bundler dependency checks
- C# adapter with ASP.NET routes
