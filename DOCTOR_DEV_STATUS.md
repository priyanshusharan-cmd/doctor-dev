# Doctor Dev — Project Status

## Current Phase
**Phase 8 — Accuracy, more languages, pull requests, and coding agents (1.2.0)** ✅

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
- The public-repository scores in the README were measured with 1.1 and need another run
- History cloning is tested against a local git remote, not yet against github.com
- Rust support is tested on small fixtures only; Go, Java, and Python were also checked on real projects
- Django `urls.py` routes, and Ruby, PHP, and C# tests, are not traced

## Scan from the terminal

```bash
npm run scan -- demo-repository
npm run scan -- . --since main --fail-on high
npm run scan -- . --fail-under 60 --sarif doctor-dev.sarif
```

## Next Phase
- Measure the public calibration set again with 1.2
- Python dependency checks (imports vs requirements / pyproject)
- Django routes; Ruby and PHP adapters
- Publish to npm, so `npx` works without cloning
