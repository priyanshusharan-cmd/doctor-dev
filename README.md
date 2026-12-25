<a id="top"></a>
<a id="-doctor-dev"></a>

<div align="center">

<img src="docs/assets/hero.svg" alt="Doctor Dev — Find what will break before your developers do." width="100%">

<br>

<a href="https://github.com/priyanshusharan-cmd/doctor-dev">
  <img src="https://readme-typing-svg.demolab.com?font=Archivo&weight=800&size=22&duration=2600&pause=900&color=111111&background=FFD23F&center=true&vCenter=true&width=760&height=48&lines=Scans+real+files+%E2%80%94+not+vibes.;Finds+untested+auth%2C+payments%2C+and+API+routes.;Ranks+untested+code+by+how+often+it+changes.;Catches+env%2C+Docker%2C+CI%2C+and+dependency+drift.;Audits+GitHub+Actions+for+supply-chain+risks.;Reviews+your+coding+agent%27s+changes+over+MCP.;Scores+repository+health+from+A+to+F." alt="Scans real files — not vibes. Finds untested auth, payments, and API routes. Ranks untested code by how often it changes. Catches env, Docker, CI, and dependency drift. Audits GitHub Actions for supply-chain risks. Scores repository health from A to F.">
</a>

<br><br>

[![TypeScript](https://img.shields.io/badge/TypeScript-strict-7CB7FF?style=for-the-badge&logo=typescript&logoColor=white&labelColor=111111)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-B69CFF?style=for-the-badge&logo=react&logoColor=white&labelColor=111111)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4-FF8FC7?style=for-the-badge&logo=express&logoColor=white&labelColor=111111)](https://expressjs.com/)
[![Vite](https://img.shields.io/badge/Vite-6-FFD23F?style=for-the-badge&logo=vite&logoColor=white&labelColor=111111)](https://vite.dev/)
[![Node](https://img.shields.io/badge/Node-22%2B-7BE495?style=for-the-badge&logo=node.js&logoColor=white&labelColor=111111)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/tests-201_passing-7BE495?style=for-the-badge&logo=vitest&logoColor=white&labelColor=111111)](#-quality-and-validation)
[![License: MIT](https://img.shields.io/badge/License-MIT-FF9F45?style=for-the-badge&labelColor=111111)](LICENSE)

**A repository health scanner that finds missing test coverage, configuration drift, unsafe runtime assumptions, and release risks — before they become expensive failures.**

Static analysis, not guesswork · Every point of the score explained · Calibrated on real open-source projects

<kbd>[🎬 Demo](#-demo-video)</kbd>&nbsp;
<kbd>[📸 Tour](#-product-tour)</kbd>&nbsp;
<kbd>[🏗️ Architecture](#-architecture)</kbd>&nbsp;
<kbd>[⚡ Quick start](#-quick-start)</kbd>&nbsp;
<kbd>[🤖 CI](#-run-it-in-ci)</kbd>&nbsp;
<kbd>[📐 Scoring](#-how-the-score-works)</kbd>&nbsp;
<kbd>[📚 Manual](docs/USER_MANUAL.md)</kbd>&nbsp;
<kbd>[🔐 Security](#-security-model)</kbd>&nbsp;
<kbd>[🎤 Deck](#-presentation)</kbd>

</div>

<img src="docs/assets/divider.svg" width="100%" alt="">

> [!NOTE]
> Doctor Dev does not return a vague AI review. It scans real files, builds structured evidence, assigns confidence, prioritizes risks, and produces concrete recommendations that a developer can act on.

## 🎬 Demo video

<div align="center">

<img src="docs/demo/doctor-dev-demo.gif" alt="Walkthrough: typing ./demo-repository and pressing Analyze, the report appearing with grade D 63, scrolling through what to fix first and why the score, the TestPilot gaps, ConfigDoctor's dependency and GitHub Actions panels, opening a script-injection finding and copying its quick fix, and the Report page with SARIF, badge, and workflow exports." width="100%">

<sub>The current dashboard, recorded end to end · <a href="docs/demo/doctor-dev-demo.mp4">full-quality MP4 (56 s)</a></sub>

</div>

<details>
<summary><strong>🎞️ Original 1.0 hackathon demo</strong></summary>
<br>

https://github.com/user-attachments/assets/0f762bcb-6212-45c9-b160-565cfe1926e8

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## ✨ The idea in one minute

Modern repositories rarely fail because of one obvious syntax error. They fail **in the gaps between systems**:

<table>
<tr>
<td width="50%" valign="top">

🧪 **Testing gaps**
- a critical function exists, but no test proves its behavior
- a public API route has happy-path tests but no authorization test

</td>
<td width="50%" valign="top">

⚙️ **Configuration drift**
- code reads `JWT_SECRET`, but onboarding docs never mention it
- Docker exposes one port while the application binds to another
- CI uses a Node version that conflicts with `package.json`
- the README documents a command that no longer exists

</td>
</tr>
</table>

Each file can look correct while the repository as a whole is inconsistent. **Doctor Dev connects those signals:**

<div align="center">
<img src="docs/assets/scanner.svg" alt="Animated: a scan line moves down a repository's files; as it passes each one, a finding appears with its severity — an auth route no test calls, an untested payments route, an undeclared morgan import, a Docker port mismatch, and a script injection in a workflow." width="100%">
</div>

Point it at a local directory or a public GitHub repository and it produces:

| | Output | |
|:-:|---|---|
| 1 | 🧬 **Technology profile** | language, framework, package manager, test runner, monorepo layout |
| 2 | 🧪 **Test evidence** | which production files your tests actually load, in JavaScript, TypeScript, Python, PHP, Ruby, Go, Java, Kotlin, and Rust |
| 3 | ⚙️ **Config consistency** | env vars, Docker, Compose, CI, ports, runtime versions, and every command the docs and agent instructions name |
| 4 | 🚨 **Prioritized findings** | severity *and* confidence, with the evidence behind each |
| 5 | 🔥 **Change hotspots** | the untested files that change most, from git history |
| 6 | 📦 **Dependency health** | imports with no declared package, development packages used at runtime, missing lockfiles, for JavaScript and Python |
| 7 | 🔗 **CI supply chain** | script injection, untrusted PR checkouts, unpinned actions, token permissions |
| 8 | 🐛 **Known vulnerabilities** | exact lockfile versions matched against osv.dev (opt-in) |
| 9 | 👥 **Team & history** | bus factor, files only one person knows, hidden change coupling |
| 10 | 💊 **Quick fixes** | a copy-paste command, snippet, or file for every mechanical problem |
| 11 | 📊 **Health score** | testing, configuration, and security scores, graded **A → F**, compared with the last scan |
| 12 | 🧩 **Test skeletons** | starter tests for the highest-impact gaps, with correct imports |
| 13 | 🪜 **A fix plan** | the few fixes that raise the score most, with the points each one adds |
| 14 | 🔍 **Pull request review** | only the files a branch changed: which have no tests, and what is wrong in them |
| 15 | 🤖 **An MCP server** | the same checks for coding agents, while they work |
| 16 | 📋 **Reports** | Markdown, JSON, SARIF for code scanning, a README badge, and shareable report links |

<img src="docs/assets/divider.svg" width="100%" alt="">

## 📸 Product tour

A neo-brutalist dashboard: paper-mint chart grid, ink borders, hard shadows, and one flat colour per meaning — red critical, orange high, yellow medium, green healthy, blue info and ConfigDoctor, violet TestPilot. The grade is stamped onto every report. Every view has a shareable URL (`?analysis=<id>&tab=testing`).

<div align="center">
<img src="docs/screenshots/01-landing.png" alt="Doctor Dev home: a repository input with options for test skeletons, running the test suite, and known vulnerabilities, a large headline, and an example report card stamped D." width="100%">
</div>

<details open>
<summary><strong>📊 Overview — score, trend, and the shortest path to a better grade</strong></summary>
<br>

[![Overview of the demo repository after three rounds of fixes: grade B 82, a trend from F 53 through D 62 and C 71, seven findings fixed since the last scan, and two more fixes to grade A](docs/screenshots/02-overview.png)](docs/screenshots/02-overview.png)

</details>

<details>
<summary><strong>🔥 TestPilot — test evidence and change hotspots</strong></summary>
<br>

[![TestPilot for doctor-dev itself: where the test evidence for 102 production files comes from, no testing gaps, and the files that change most](docs/screenshots/03-testpilot.png)](docs/screenshots/03-testpilot.png)

</details>

<details>
<summary><strong>⚙️ ConfigDoctor — dependencies, GitHub Actions, and every issue</strong></summary>
<br>

[![ConfigDoctor for the demo repository: issue counts, quick fixes, dependency and GitHub Actions panels, and filterable issues](docs/screenshots/04-configdoctor.png)](docs/screenshots/04-configdoctor.png)

</details>

<details>
<summary><strong>💊 A finding, opened — evidence and a copy-paste quick fix</strong></summary>
<br>

[![An expanded script-injection finding with its recommended fix and an Rx quick-fix block](docs/screenshots/06-quickfix.png)](docs/screenshots/06-quickfix.png)

</details>

<details>
<summary><strong>📋 Report — exports, SARIF, badge, a GitHub Actions workflow, and setup for coding agents</strong></summary>
<br>

[![Report page with download buttons, a live README badge, a SARIF download, and a GitHub Actions workflow to copy](docs/screenshots/05-report.png)](docs/screenshots/05-report.png)

</details>

<details>
<summary><strong>📱 On a phone</strong></summary>
<br>

<img src="docs/screenshots/07-mobile.png" alt="The overview on a 390px-wide phone screen" width="320">

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🎯 The problem

Developers lose time to repository-wide inconsistencies that ordinary tools inspect in isolation. Linters validate syntax. Test runners execute the tests that already exist. CI runs whatever it was configured to run. Documentation drifts away from code.

| Question | Why existing tools miss it |
|---|---|
| Which important behaviors have no meaningful test evidence? | A passing suite says nothing about code that was never exercised. |
| Are environment variables used in code actually documented? | Code, templates, Docker, and docs are usually checked separately. |
| Do runtime, Docker, CI, and documentation agree? | Each source can be valid by itself and contradictory as a system. |
| What should the team fix first? | Raw warnings do not explain impact, confidence, or priority. |
| Can a new contributor run the project successfully? | Onboarding failures emerge only after someone follows stale instructions. |

Doctor Dev treats the **repository as a connected system**, not a bag of unrelated files.

## 💡 The solution — two diagnostic engines

<table>
<tr>
<td width="50%" valign="top">

### 🧪 TestPilot

*Finds important behavior that lacks sufficient test evidence.*

- Builds a **graph of what each test loads**: imports for JavaScript, TypeScript, and Python (`conftest.py` included), and the names a test uses for PHP, Ruby, Go, Java, Kotlin, and Rust, whose tests do not import files by path
- Follows a request in a test **through the route to its controller** (Laravel, Rails, Django), by URL or by route name
- Credits end-to-end tests that visit pages by URL or run files by path
- Extracts symbols with a real AST (`ts-morph`), and API routes at the **full path they are served at**, through every router they are mounted under
- Ranks code by importance — auth, payments, database calls, route handlers
- Finds untested files, API routes no test calls **with that HTTP method**, and auth/payment code whose tests never check a failure
- Separates production code from tests, fixtures, examples, benchmarks, and type tests
- Generates starter tests where your repository keeps them (Jest, Vitest, Mocha, `node:test`, pytest, PHPUnit, Pest, RSpec, Minitest, Go, JUnit, Rust); unfinished cases are marked `todo`, never as passing

</td>
<td width="50%" valign="top">

### ⚙️ ConfigDoctor

*Finds drift across code, config, containers, CI, runtime, and docs.*

- Tells **services** from **libraries**, so a library is never asked for a `.env.example`
- Compares env-var usage in every supported language with templates, deploy config, and the docs, and knows a required variable from an optional one
- Reads Dockerfiles next to `package.json`: builds that need a skipped devDependency, a missing `.dockerignore`, literal secrets, ports, root users
- Compares **runtime versions** across `engines`, `.nvmrc`, Docker, CI, and the README, and flags releases past end of life
- Checks that every `npm run` and `make` command in the docs, CI, and Docker **exists**, and every path that `AGENTS.md` and similar files name
- Reviews CI across *all* workflows: install steps, tests (incl. `make ci`, matrix tasks, renamed scripts), Node versions
- Finds **committed `.env` files** and **hardcoded keys** (AWS, GitHub, Stripe, Google, OpenAI…) — values never shown
- Verifies README setup guidance
- Recommends a specific fix for every issue

</td>
</tr>
</table>

Together they answer one practical question: **what is most likely to break, why does Doctor Dev believe that, and what should the developer do next?**

### 🆕 New in 1.3 — as accurate on Python, PHP, and Ruby as on JavaScript

Started by scanning 29 well-known projects and checking the findings against their source. saleor had 123 configuration findings. 120 were about environment variables: 78 of those have a default in the code, and the other 42 are optional.

| Change | What it means |
|---|---|
| 🐘 **PHP and 💎 Ruby** | Symbols, complexity, and test evidence, with Laravel, Symfony, Slim, and Rails routes. guzzle went from D, with 0 of its 79 files linked to a test, to **A with 78**. |
| 🐍 **Django** | Routes through every `include()`, class-based views, and DRF routers. A test that calls `reverse("shop:order")` counts for the route and its view. |
| 📦 **Python dependencies** | Imports nobody declared, packages that are only there because another package needs them, development packages in production code, and unused ones. Reads `pyproject.toml` (PEP 621, Poetry, uv, PDM, Hatch), requirements files, `setup.py`, `setup.cfg`, and Pipfile. |
| 🤖 **Agent instructions** | `AGENTS.md`, `CONTRIBUTING.md`, and editor rules are checked for commands and paths that no longer exist. A coding agent believes them on every task. |
| 🎯 **Fewer false alarms** | Required, optional, and defaulted environment variables are told apart. A Laravel or Rails app with a `package.json` is no longer read as a Node project. A PEM header without a key is not a leaked key. |
| 🧱 **Hostile files** | Every new parser was timed on 90 kinds of broken input, and none can stall a scan. A Java file of blank lines took version 1.2 48 seconds; it now takes less than one. |

### 1.2 — results you can trust, where you already work

| Change | What it means |
|---|---|
| 🎯 **Only your code** | Files git ignores (installed Pods, build output, virtualenvs) and generated files are left out. One React Native app went from 8,839 "source files" to its real 542. |
| 🧭 **Real API paths** | `router.post('/login')` is reported as `POST /api/auth/login`. Express, Koa, Hono, Fastify, NestJS, Next.js, FastAPI, Flask, Gin, Spring, Actix, and Axum. A test that only sends `GET` no longer counts for `DELETE`. |
| 🐹 **Go, Java, Kotlin, Rust** | Symbols, complexity, routes, and test evidence, not only file counts. |
| 🧾 **Contradictions between files** | Docker builds that cannot succeed, commands that do not exist, runtime versions that disagree, template variables nothing reads, a `.env` git would commit. |
| 🪜 **Fix plan** | "2 fixes to grade D", each with the points it adds. Every gain comes from scoring the repository again without that finding. |
| 🔍 **`--since <branch>`** | Review a branch, including uncommitted work, by the files it changes. |
| 🤖 **MCP server** | Coding agents can check their own changes before they finish. |
| 🕰️ **History** | On your own computer, reports, links, and the score trend survive a restart. The hosted version still keeps nothing. |

### 1.1 — ideas borrowed from the best tools in the space

| Check | Inspired by | What it catches |
|---|---|---|
| 🧮 **Complexity-weighted hotspots** | CodeScene's churn × complexity | Cyclomatic complexity for every JS/TS function; busy, complex, untested files rise to the top. |
| 👥 **Bus factor & change coupling** | truck-factor research, [code-maat](https://github.com/adamtornhill/code-maat) | How many authors could leave before most files have no one who knows them; files that keep changing together although neither imports the other. |
| 🎯 **Tests that do not run** | eslint-plugin-no-only-tests, Mocha `--forbid-only` | Committed `.only` (CI goes green while most of the suite is skipped) and skipped tests. |
| 🐛 **Known vulnerabilities** | [osv-scanner](https://github.com/google/osv-scanner) | Opt-in: exact versions from package-lock, yarn.lock, pnpm-lock, pinned requirements, Cargo.lock, and go.sum matched against [osv.dev](https://osv.dev); development-only packages count one level lower. |
| 🧾 **`.doctordev.json`** | knip.json, .eslintrc | Ignore folders (a demo, generated code), switch off categories, and set CI defaults. |
| 🔁 **Baselines** | SonarQube "new code" | New and fixed findings since the last scan; `--baseline` + `--new-only` fail CI only on what a change introduced. |
| 💊 **Quick fixes** | IDE quick fixes | The exact command, snippet, or file for mechanical problems: `npm install`, a `dependabot.yml` for the ecosystems present, `permissions:`, `USER node`, SHA lookups for actions. |
| 🔥 **Change hotspots** | [CodeScene](https://codescene.com) and *Your Code as a Crime Scene* | Reads `git log` and ranks files by change frequency × importance × missing tests. Busy files with no tests are raised in severity and listed as **release risk**. Only counts are kept; author names are never stored. |
| 📦 **Dependency health** | [knip](https://knip.dev), depcheck | Imports no `package.json` declares (they only work through hoisting), devDependencies imported by unbundled runtime code (crash after `npm ci --omit=dev`), runtime dependencies nothing uses, conflicting or missing lockfiles, and `npm ci` / `cache: npm` steps that will fail because no lockfile is committed. |
| 🔗 **CI supply chain** | [OpenSSF Scorecard](https://scorecard.dev) | Script injection (`${{ github.event.issue.title }}` inside `run:`), `pull_request_target` workflows that check out PR code, `write-all` tokens, missing `permissions:`, third-party actions on moving branches or tags instead of commit SHAs, and no Dependabot/Renovate. |
| 🤖 **Runs in CI** | RepoProof, devguard, Lighthouse CI | A CLI with `--fail-under` / `--fail-on` gates, SARIF 2.1.0 for GitHub code scanning, inline annotations and a job summary inside GitHub Actions, and an SVG or shields.io badge. |

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🏗️ Architecture

<div align="center">
<img src="docs/assets/architecture.svg" alt="Animated architecture diagram: the React dashboard calls the Express API, which runs secure ingestion, the repository profiler, language adapters, TestPilot and ConfigDoctor, then prioritization and scoring; results land in the analysis store, are polled by the dashboard, and exported as reports. An opt-in local test runner feeds the store." width="100%">
</div>

<br>

<div align="center">
<img src="docs/assets/pipeline.svg" alt="Animated pipeline: pending, scanning, analyzing_code, analyzing_tests, analyzing_config, prioritizing, complete." width="100%">
</div>

| Stage | What happens |
|---|---|
| 🛡️ **Secure ingestion** | Validates an allowed local path, or shallow-clones a public GitHub repository without a shell. An existing local folder always wins over the `owner/repo` short form. |
| 📂 **Repository scan** | Finds and classifies source, test, config, fixture, example, and benchmark files. |
| 🌳 **Code analysis** | Extracts symbols, routes, importance signals, and source classifications. |
| 🧪 **Test analysis** | Detects runners, counts tests, maps evidence, and reads supported coverage artifacts. |
| ⚙️ **Config analysis** | Cross-checks variables, ports, containers, CI, docs, and runtime metadata. |
| 📊 **Prioritization** | Converts gaps and issues into ranked findings and component scores. |
| 📋 **Reporting** | Stores structured results for the dashboard and exports. |

<details>
<summary><strong>🧭 Text version (Mermaid)</strong></summary>
<br>

```mermaid
flowchart TB
    UI[React + TypeScript dashboard]
    API[Express REST API]
    STORE[Analysis store]
    INGEST[Path validation / GitHub clone]
    PROFILE[Repository profiler]
    AST[Language adapters + AST analysis]
    TEST[TestPilot]
    CONFIG[ConfigDoctor]
    SCORE[Prioritization + health scoring]
    RUNNER[Controlled test runner]
    REPORT[Markdown / JSON report]

    UI <-->|Typed JSON + polling| API
    API --> STORE
    API --> INGEST
    INGEST --> PROFILE
    PROFILE --> AST
    AST --> TEST
    PROFILE --> CONFIG
    TEST --> SCORE
    CONFIG --> SCORE
    PROFILE -. optional .-> RUNNER
    SCORE --> STORE
    RUNNER --> STORE
    STORE --> REPORT
```

</details>

<details>
<summary><strong>🗂️ Code layout</strong></summary>
<br>

```text
backend/src/
├── routes/          Express route definitions
├── controllers/     Validation, rate limits, HTTP orchestration
├── services/        Pipeline, config, comparison, GitHub ingestion, prioritization, SARIF/badge/Markdown export
├── analyzers/
│   ├── languages/   JavaScript/TypeScript, Python, PHP, Ruby, Go, Java/Kotlin, and Rust adapters
│   ├── repositoryAnalyzer.ts
│   ├── codeAnalyzer.ts
│   ├── configAnalyzer.ts
│   ├── testPilot.ts
│   ├── configDoctor.ts
│   ├── dependencyAnalyzer.ts   Undeclared, dev-only, and unused packages
│   ├── pythonDependencies.ts   The same for Python, with pythonManifests.ts
│   ├── lockfileAnalyzer.ts     Missing, conflicting, and required lockfiles
│   ├── workflowSecurity.ts     GitHub Actions supply-chain checks
│   ├── gitHistory.ts           Change hotspots from git log
│   ├── teamHistory.ts          Bus factor and change coupling
│   ├── complexity.ts           Cyclomatic complexity
│   ├── testHygiene.ts          Committed .only and skipped tests
│   ├── routeExtractor.ts       Endpoints a file defines
│   ├── routeMounts.ts          Full paths, through router mounts
│   ├── djangoRoutes.ts         Django routes through urls.py, views, and DRF routers
│   ├── routeTests.ts           Which routes tests call, by path or name, and by method
│   ├── pathAliases.ts          tsconfig, jsconfig, and package.json aliases
│   ├── changeSet.ts            Review of what a branch changed
│   ├── runtimeVersions.ts      Node and Python version drift, end of life
│   ├── documentedCommands.ts   Scripts and targets that do not exist
│   ├── dockerBuild.ts          Dockerfile and Compose against package.json
│   ├── instructionDocs.ts      Paths in AGENTS.md and similar files that do not exist
│   ├── envVars.ts              Variables code reads and nothing documents
│   ├── envTemplates.ts         Stale template variables, unprotected .env
│   └── vulnerabilities.ts      Lockfile parsing and osv.dev lookups
├── cli/             Terminal report, quality gates, GitHub annotations
├── mcp/             Model Context Protocol server for coding agents
├── runners/         Controlled test execution
├── models/          Analysis store, saved on disk for local use
├── types/           Shared domain model
└── utils/           Security and filesystem helpers

frontend/src/
├── api/             Typed REST client
├── components/      Cards, navigation, progress, and inputs
├── pages/           Overview, Testing, Configuration, Validation, Report
├── lib/             Pure presentation helpers
└── types/           Frontend result types
```

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## 📐 How the score works

There are no hardcoded base scores. Each dimension is computed from evidence, and **every deduction is listed in the app under "Why this score"** and in the Markdown report.

| Dimension | Weight | How it is computed |
|---|:-:|---|
| 🧪 **Testing** | 45% | Share of production files with test evidence, weighted by importance (auth/payment code counts 3×). Direct imports earn full credit, indirect loads 65–85%, name/URL matches 60%. A parsed coverage report is blended in 60/40. Services lose up to 30 points for API routes no test calls, and committed `.only` or skipped tests are deducted the same way as config issues. |
| ⚙️ **Configuration** | 30% | Starts at 100. Each issue (env, Docker, CI, docs, runtime, **dependencies**) removes a share of what is left — critical 35%, high 18%, medium 8%, low 3% — scaled by confidence, so many small issues can never drive it to zero. |
| 🔐 **Security** | 25% | The same model for security and **supply-chain** findings (committed secrets, hardcoded keys, root containers, script injection, unpinned actions, known vulnerabilities), plus up to 40% for untested authentication code and routes. |

A repository with no source code is not given testing points for free: testing is shown as *not scored*, and the other two dimensions carry the grade.

**Grades:** A ≥ 90 · B ≥ 80 · C ≥ 70 · D ≥ 60 · F < 60.

<details>
<summary><strong>📊 Calibration on real repositories</strong></summary>
<br>

Measured on shallow clones of each project's default branch (December 2026, Doctor Dev **1.3**), with the 1.2 result for comparison:

| Repository | 1.2 | 1.3 | Why |
|---|:-:|:-:|---|
| expressjs/express · koajs/koa · fastify/fastify | A 93–95 | **A 95–97** | Every production file loaded by tests, clean configuration |
| pallets/flask · psf/requests · encode/httpx · Textualize/rich · cookiecutter | A 91–97 | **A 92–97** | Well tested, almost nothing to report |
| guzzle/guzzle · jwt/ruby-jwt · sinatra/sinatra | C–D 66–78 | **A 95–96** | PHP and Ruby tests are linked to the code they use |
| gin-gonic/gin · openai/openai-python · zulip/zulip-terminal | A 90–95 | **A 90–95** | |
| saleor/saleor | F 41 | **B 87** | 120 findings about variables that have a default or are optional |
| rubygems/rubygems.org · koel/koel | D–F 53–62 | **B 84–85** | Rails and Laravel routes, controllers, and tests |
| colinhacks/zod · hagopj13/node-express-boilerplate | B 85–86 | **B 85–86** | Untested tooling packages; Compose misses required secrets |
| vitejs/vite | F 36 | **B 80** | Its playground was judged as production code |
| monicahq/monica · mastodon/mastodon · django/djangoproject.com | F 33–47 | **C 73–79** | Real gaps in large applications |
| sahat/hackathon-starter | C 72 | **C 77** | Most API routes never called by a test; `zod` is required but not declared |
| gothinkster/node-express-realworld-example-app | D 69 | **C 70** | Unit tests only: none of its API routes is called by a test |
| fastapi/full-stack-fastapi-template | D 61 | **D 60** | The frontend has few unit tests; `sqlalchemy` is imported but not declared |
| bradtraversy/proshop_mern | F 42 | **F 42** | No tests at all, yet three testing libraries ship as runtime dependencies |
| wagtail/bakerydemo | F 14 | **F 31** | A demo site with five test files and an API key in its settings |

A good result rises when a wrong finding goes away. A project that really is untested stays where it was.

Doctor Dev 1.3 scores itself **A (98)** with `demo-repository/` ignored through `.doctordev.json`.

The new 1.1 checks cost a well-kept repository at most a point or two (an unpinned third-party action is a low-severity finding), while the real problems they find — an undeclared runtime dependency, a lockfile-less `npm ci` — move the score.

The included `demo-repository/` (deliberately broken) scores **F (53)**: 15 of 17 routes untested, a Docker build that cannot succeed, Docker and CI on an unsupported and expired Node version, `npm ci` without a lockfile, an undeclared `morgan` import, a README command that does not exist, an issue-title script injection in a workflow, a third-party action on a moving branch, Compose missing secrets, a port mismatch, and a root container. With 1.1 it scored D (63): four more routes looked tested, because comments in a test file mentioned them or because their path was only a parameter.

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🚀 What Doctor Dev finds

<details open>
<summary><strong>🧬 Repository understanding</strong></summary>

- Detects language, ecosystem, framework, package manager, test runner, entry points, and monorepo structure.
- Recognizes npm, yarn, pnpm, Bun, pip, Poetry, Maven, Gradle, Cargo, Go modules, Bundler, and Composer metadata.
- Separates source, test, fixture, helper, benchmark, example, generated, and build files.
- Reads package scripts, dependency evidence, config files, Git metadata (with credentials stripped), and coverage artifacts.

</details>

<details>
<summary><strong>🧪 Evidence-based testing analysis</strong></summary>

- JavaScript/TypeScript structural analysis with `ts-morph`.
- Python, PHP, Ruby, Go, Java, Kotlin, and Rust symbols, routes, and tests through language adapters.
- Importance scoring for exported functions, services, controllers, middleware, and route handlers.
- Test-to-source mapping through the import graph, including `require('..')`, the package's own name, workspace packages, path aliases from the closest `tsconfig.json`, and Python packages next to the tests or under any project root.
- Route detection that ignores HTTP-client calls (`axios.get('/users')`), `app.use()` mounts, and examples inside docstrings; a route counts as tested when a test sends its method to its path.
- One gap per untested file (listing its important symbols) instead of dozens of noisy per-function warnings.
- A confidence score and human-readable evidence on every finding.

</details>

<details>
<summary><strong>📏 Honest coverage states</strong></summary>

Doctor Dev never presents a made-up percentage:

| State | Meaning |
|---|---|
| **Actual Coverage** | Parsed from a supported artifact such as LCOV or `coverage-summary.json`. |
| **Test evidence** | Importance-weighted share of production code that tests load, traced through imports. Shown as an estimate, never as line coverage. |
| **Unavailable** | Not enough trustworthy evidence to claim coverage. |

A coverage report whose percentage can't be parsed is scored on test evidence — never on an assumed number.

</details>

<details>
<summary><strong>⚙️ Configuration diagnosis</strong></summary>

- Compares code-level environment-variable usage with templates across the whole repository.
- Filters tooling, CI, OS, and runtime variables (and Vite built-ins) to reduce false positives.
- Reviews Dockerfiles for deterministic installs, exposed ports, and non-root execution.
- Compares Docker Compose variables with required secrets, honoring `env_file:`.
- Reviews CI configuration for runtime version, installation, and test steps.
- Finds README omissions, stale commands, and documented port conflicts.
- Only asks for a `package.json` test script in projects that actually have a `package.json`.

</details>

<details>
<summary><strong>📊 Prioritization and reporting</strong></summary>

- Produces testing, configuration, security, and overall scores.
- Assigns grades from **A** to **F** and a state of healthy, needs attention, or critical.
- Groups related issues into a focused priority list with evidence, reasoning, a recommended action, and estimated impact.
- Exports results as Markdown or structured JSON.

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## ⚡ Quick start

> **Prerequisites:** Node.js 22+ · npm 10+ · Git (for GitHub repositories and change history)

```bash
git clone https://github.com/priyanshusharan-cmd/doctor-dev.git
cd doctor-dev
npm run install:all
cp backend/.env.example backend/.env
npm run dev
```

| Service | URL |
|---|---|
| 🖥️ Frontend | `http://localhost:5173` |
| 🔌 Backend | `http://localhost:3001` |
| 💓 Health | `http://localhost:3001/api/health` |

Then paste a public GitHub URL, enter an allowed local path, or choose **Try Demo**.

<details>
<summary><strong>🔧 Configuration options</strong></summary>
<br>

```dotenv
PORT=3001
FRONTEND_URL=http://localhost:5173

# Analyze local repositories outside the Doctor Dev folder and the system temp directory
DOCTOR_DEV_ALLOWED_ROOTS=/path/to/projects,/another/approved/root

# Maximum analyses running at once (default 3); extra requests get HTTP 429
DOCTOR_DEV_MAX_CONCURRENT=3

# Where finished analyses are saved: .doctor-dev/ in this project by default, nowhere when NODE_ENV=production.
# "off" keeps them in memory only
DOCTOR_DEV_DATA_DIR=/path/to/history

# Interface to listen on: 127.0.0.1 by default, 0.0.0.0 when NODE_ENV=production
HOST=127.0.0.1
```

Equivalent manual installation:

```bash
npm install
npm install --prefix backend
npm install --prefix frontend
```

</details>

### 🧭 Workflow

1. **Choose a repository** — an approved local path, a full GitHub URL, or `owner/repository` shorthand.
2. **Choose options** — generate test suggestions, and optionally run a detected safe local test script.
3. **Watch the pipeline** — the UI reports each asynchronous stage live.
4. **Inspect evidence** — expand findings to see why they exist.
5. **Prioritize** — start with high-impact, high-confidence risks.
6. **Export** — download Markdown or JSON for review or planning.

### ☁️ Render deployment

The public version is split in two: the dashboard is on **[GitHub Pages](https://priyanshusharan-cmd.github.io/doctor-dev/)** and opens at once, and the scans run on Render, whose free server sleeps when idle and needs up to a minute to wake. Every push to `main` publishes both.

You can also run it as **one Node web service** serving both. Run `npm run build` from the repository root, then `NODE_ENV=production npm start`. The dashboard then calls `/api` on the same origin, so `VITE_API_URL` is not needed. See the [Render deployment guide](docs/render-deployment.md); new deployments can use the included `render.yaml` Blueprint.

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🤖 Run it in CI

Doctor Dev also runs headless, so every pull request gets a health check.

### From the terminal

```bash
npm run scan -- .                          # this folder
npm run scan -- expressjs/express          # any public GitHub repository
npm run scan -- . --since main --fail-on high   # only what this branch changed
npm run scan -- . --fail-under 75 --sarif doctor-dev.sarif --badge doctor-dev-badge.svg
```

```text
🩺 Doctor Dev 1.3.0  rideshare-api · Express · typescript · npm

  Health  F · 53/100  critical
  █████████████████░░░░░░░  Testing         69
  ██████░░░░░░░░░░░░░░░░░░  Configuration   27
  █████████████░░░░░░░░░░░  Security        56
  7/7 production files have test evidence · 2/17 API routes called by tests

  Fix first
  CRITICAL 2 critical testing gaps
  HIGH     2 dependency problems can break installs or production
  HIGH     4 configuration problems that break builds or deploys
  HIGH     5 security issues in the repository's configuration
  HIGH     15 API routes are never called by a test

  Fastest way up (2 fixes to grade D)
   +5.1  Test the 2 API routes in src/auth/authRouter.ts → F 58
   +4.0  Test the 5 API routes in src/rides/ridesRouter.ts → D 62
   +3.2  Test the 4 API routes in src/users/usersRouter.ts → D 65
   +2.9  Script injection: github.event.issue.title is expanded inside a script in .github/w… → D 68
   +2.4  Test the 3 API routes in src/payments/paymentsRouter.ts → C 70
  ...
```

| Option | Effect |
|---|---|
| `--fail-under <0-100>` | Exit 1 when the overall score is below the threshold |
| `--fail-on <critical\|high\|medium\|low>` | Exit 1 on any finding at or above that severity |
| `--sarif <file>` | SARIF 2.1.0 for GitHub code scanning |
| `--json <file>` · `--markdown <file>` | Full result, or a short summary for PR comments |
| `--badge <file.svg\|file.json>` | A README badge, as an image or a shields.io endpoint |
| `--format <pretty\|json\|markdown\|sarif>` | What to print to stdout |
| `--since <branch\|tag\|commit>` | Review what changed since then, uncommitted work included; `--fail-on` counts only findings in those files |
| `--baseline <old.json>` · `--new-only` | Compare with an earlier `--json` result; gate only on new findings |
| `--vulns` | Match lockfile versions against osv.dev (sends package names and versions) |

### Repository config — `.doctordev.json`

```json
{
  "ignore": ["demo-repository/**", "src/generated/**"],
  "disable": ["supply_chain", "testing/partial_test"],
  "failUnder": 75,
  "failOn": "high",
  "vulnerabilities": true
}
```

`ignore` takes globs; `disable` takes categories (`dependencies`, `supply_chain`, `docker`, `tests`, …), `testing` for every testing gap, or `testing/<kind>`. Command-line flags win over the file. An invalid file is reported as a warning and ignored, never fatal.

Exit codes: `0` passed · `1` a quality gate failed · `2` the scan could not run.

### As a GitHub Action

```yaml
name: Doctor Dev
on: [push, pull_request]

permissions:
  contents: read
  security-events: write   # upload findings to code scanning

jobs:
  health:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0     # full history for change hotspots
      - uses: priyanshusharan-cmd/doctor-dev@main   # pin to a commit SHA once adopted
        with:
          fail-on: high
          changed-only: true       # on a pull request, judge only the files it touches
          vulnerabilities: true    # match lockfiles against osv.dev
          sarif: doctor-dev.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: doctor-dev.sarif
```

Inside Actions, findings are annotated on the changed files, a summary is added to the job page, and `score` / `grade` are step outputs. With `changed-only`, a pull request answers only for the files it changes, and old findings stay out of its way. The **Report** tab in the dashboard has the same workflow, a SARIF download, and a live badge.

## 🧠 Give it to your coding agent

Doctor Dev is also an [MCP](https://modelcontextprotocol.io) server, so an agent can find out that the function it just rewrote has no test, before it tells you it is done. Build once with `npm run build`, then add it to your client:

```json
{
  "mcpServers": {
    "doctor-dev": {
      "command": "node",
      "args": ["/path/to/doctor-dev/backend/dist/cli/index.js", "mcp"]
    }
  }
}
```

| Tool | What it answers |
|---|---|
| `review_changes` | Which changed files have no tests, naming the functions that changed, and what is wrong in those files |
| `scan_repository` | Score, biggest risks, and findings, each with an id that stays the same between scans |
| `explain_finding` | The evidence behind one finding, why it could be wrong, and the fix |
| `suggest_tests` | The cases worth covering in a file, and a skeleton in the framework and folder you already use |

It runs over stdio on your machine, only reads, and makes no network requests. Both the current protocol revision (2026-07-28) and clients that still open with `initialize` are supported.

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🎬 Demo scenario

The included [`demo-repository/`](demo-repository/) is a **deliberately imperfect** TypeScript rideshare API. It makes Doctor Dev's value visible in a short demo without hardcoding any results.

<table>
<tr>
<td width="50%" valign="top">

**🧪 Planted test risks**
- Ride cancellation lacks state-transition and auth cases
- Fare calculation lacks zero, negative, and boundary tests
- Peak-hour logic lacks weekend and off-peak coverage
- Payments lack idempotency and failure-path coverage
- Ride history lacks a meaningful authorization test

</td>
<td width="50%" valign="top">

**⚙️ Planted configuration and supply-chain risks**
- Docker and application ports disagree
- Docker Compose omits a required secret
- CI's Node version conflicts with `engines`
- CI does not run the test suite, and its `npm ci` has no lockfile
- `morgan` is imported but never declared
- A workflow echoes the issue title into a shell script
- A third-party action follows a moving branch
- Docker runs an expired Node version and skips the compiler its build needs
- There is no `.dockerignore`
- README has a stale port and command

</td>
</tr>
</table>

> [!IMPORTANT]
> These results are not injected into the product. Doctor Dev discovers them through the same pipeline it uses for every repository.

**Three-minute demo:** **Try Demo** → watch the stages → reveal the score and top finding → expand a TestPilot card → expand a ConfigDoctor card → open **Validation** for a generated test → download the Markdown report.

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🔐 Security model

Doctor Dev analyzes repositories that may not be trustworthy, so safety is a product constraint.

<table>
<tr>
<td width="33%" valign="top">

### 🔑 Secrets
- Variable **names** may be reported; values never are.
- `API_KEY`, `SECRET`, `TOKEN`, `PASSWORD`, `PRIVATE_KEY`, `CREDENTIAL`, `AUTH`, `ACCESS_KEY` are flagged case-insensitively.
- Credentials embedded in git remotes (`https://user:token@…`) are stripped before display.
- Test runs do **not** inherit the server's environment.

</td>
<td width="33%" valign="top">

### 📁 Filesystem
- Paths are normalized, resolved through real paths, and checked against approved roots.
- Null bytes, traversal, symlink escapes, and non-directories are rejected.
- Another analysis's temporary GitHub clone can never be targeted.
- Analysis is read-only; file reads are size-capped.
- Error messages don't reveal server paths.

</td>
<td width="33%" valign="top">

### ⚙️ Processes
- Clones carry limited history without old file contents, and are time-limited, non-interactive, isolated, and deleted afterwards.
- Git history is read with `git log` only; author names are hashed on read and never stored — reports carry counts and dates.
- The vulnerability check is off by default; when on, only package names and versions are sent to osv.dev.
- Test execution is opt-in and local-only.
- Only recognized direct test-runner commands are accepted, and they run **directly** — `pretest`/`posttest` hooks never execute.
- Concurrent analyses are capped. On your own computer the last 50 results are saved, readable by your user only; a deployment keeps them in memory until it restarts.
- Outside production the server listens on this machine only, not the network.

</td>
</tr>
</table>

> [!WARNING]
> Running a repository's tests still executes that repository's test code. Enable **Run tests** only for local repositories you trust. Static analysis remains read-only.

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🔌 API reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Backend health and version |
| `POST` | `/api/analyze` | Start an asynchronous analysis (`202`, or `429` when busy); body `{ repositoryPath, generateTests?, runTests?, checkVulnerabilities? }` |
| `GET` | `/api/analysis/:analysisId` | Progress, error, or completed results |
| `GET` | `/api/analysis/:analysisId/export/:format` | `sarif`, `markdown`, `badge.svg`, or `badge.json` (`409` until complete) |
| `GET` | `/api/analyses` | Every kept analysis, newest first, with its scores |

<details>
<summary><strong>Example: start and poll an analysis</strong></summary>
<br>

```bash
curl --request POST http://localhost:3001/api/analyze \
  --header 'Content-Type: application/json' \
  --data '{ "repositoryPath": "./demo-repository", "runTests": false, "generateTests": true }'
```

```json
{ "analysisId": "8ad32bb4-1fd5-4dc9-bfde-000000000000", "status": "pending" }
```

```bash
curl http://localhost:3001/api/analysis/8ad32bb4-1fd5-4dc9-bfde-000000000000
```

```json
{
  "id": "8ad32bb4-1fd5-4dc9-bfde-000000000000",
  "status": "analyzing_tests",
  "statusLabel": "Mapping test coverage",
  "repositoryPath": "/approved/path/to/repository",
  "createdAt": "2026-09-27T00:00:00.000Z"
}
```

Completed responses include the profile, symbols, routes, tests, mappings, gaps, generated tests, configuration health, priority findings, score, optional test-run result, and scan timestamp.

</details>

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🧰 Technology stack

<div align="center">

<img src="https://skillicons.dev/icons?i=ts,react,vite,tailwind,nodejs,express,python,git,docker,githubactions&perline=10" alt="TypeScript, React, Vite, Tailwind, Node.js, Express, Python, Git, Docker, GitHub Actions">

</div>

| Area | Technology | Purpose |
|---|---|---|
| UI | React 18 + TypeScript | Strict component-based dashboard |
| Tooling | Vite 6 | Fast development and optimized builds |
| Styling | Tailwind CSS | Neo-brutalist design tokens: ink, paper, flat accents, hard shadows |
| Type | Archivo · JetBrains Mono | Self-hosted variable fonts (SIL OFL) |
| Icons | Lucide React | Visual language |
| API | Express + TypeScript | Typed analysis endpoints |
| Validation | Zod 4 | Runtime request validation |
| AST | ts-morph | Structural JavaScript/TypeScript analysis |
| Discovery | fast-glob | Repository file classification |
| Workflows | yaml | GitHub Actions parsing for supply-chain checks |
| Config | picomatch | `.doctordev.json` ignore globs |
| Vulnerabilities | osv.dev API | Opt-in advisory lookups for locked versions |
| Testing | Vitest · Testing Library | Backend, CLI, and dashboard tests |
| Processes | execa | Argument-based Git and controlled test execution |

## ⌨️ Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start backend (tsx watch) and frontend (Vite) together |
| `npm run scan -- <path or owner/repo>` | Scan from the terminal (see [Run it in CI](#-run-it-in-ci)) |
| `npm run build` | Compile the backend and build the frontend |
| `npm run typecheck` | Strict TypeScript checks |
| `npm test` | API tests, regression tests, and analyzer benchmarks |
| `npm run lint` | Strict checks for unused code |
| `npm run install:all` | Install all workspace dependencies |

## 🧪 Quality and validation

**250 automated checks** run on `npm test`:

- **API tests** (vitest) — SPA serving, JSON errors, malformed bodies, dotfile protection, same-origin API.
- **Engine tests** (vitest) — import extraction and resolution, word-level importance rules, score calibration (clean → A, untested → F, diminishing config penalties), full-pipeline grading, CI and env-var context, secret scanning without echoing values, docstring routes.
- **Regression tests** (vitest) — GitHub URL parsing, clone isolation, credential stripping, test-runner output parsing, route false positives, generated-test imports, ConfigDoctor false positives.
- **Dependency, workflow, and history tests** (vitest) — undeclared and dev-only imports, bundler and workspace exceptions, lockfile rules, script injection and pwn-request detection, action pinning, git churn ranking inside a larger repository, and git-ignored `.env` files.
- **Language and route tests** (vitest) — Python, PHP, Ruby, Go, Java, Kotlin, and Rust evidence and symbols; mounted, nested, and decorated routes in eleven frameworks; matching by HTTP method; path aliases, `conftest.py`, git-ignored and generated files.
- **Contradiction tests** (vitest) — Docker builds, runtime versions and end of life, documented commands, stale templates, workflow exposures.
- **False alarm tests** (vitest) — one for each wrong finding that scanning a real project turned up, named after the project.
- **Hostile input tests** (vitest) — files written to make a parser hang, which every repository from the internet could contain.
- **Pull request, history, and MCP tests** (vitest) — change sets against a moved base branch, gates on changed files, partial clones, archives that survive a restart and ignore damaged files, both MCP protocol generations.
- **CLI and export tests** (vitest) — argument validation, quality gates, baselines, config defaults, SARIF structure, badges, GitHub annotations, job summaries, and the export API.
- **History, hygiene, and vulnerability tests** (vitest) — cyclomatic complexity, bus factor, change coupling (bulk commits skipped), `.only`/skip detection outside strings and comments, every lockfile format, and OSV responses including an unreachable database.
- **Dashboard tests** (Vitest + Testing Library) — the whole app against a recorded analysis of the demo repository, from landing page to Markdown download; switches and their accessible names, analyze options, quick-fix cards, hotspot tables, the fix plan, the score trend, history, and the scan comparison.
- **Analyzer benchmarks** — ecosystem and package-manager detection, env-var semantics, port filtering, Python discovery, coverage states, path traversal, and test-command injection.

Score real repositories at any time:

```bash
npm run eval --prefix backend -- /path/to/repo-a /path/to/repo-b --details
```

```bash
npm test && npm run typecheck && npm run build
```

Engineering principles: strict TypeScript · structured JSON, not prose · evidence on every finding · no hardcoded results · read-only analysis · honest confidence labels.

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🎤 Presentation

The eight-slide deck covers the developer-workflow problem, the two analysis engines, the evidence-based pipeline, the product experience, and how it is built.

<div align="center">

### [⬇️ Download the Doctor Dev presentation deck](submission/Doctor_Dev_Hackathon_Presentation_Deck.pptx)

**Microsoft PowerPoint · 8 slides · Includes presenter notes**

</div>

<img src="docs/assets/divider.svg" width="100%" alt="">

## 🗂️ Project structure

```text
doctor-dev/
├── frontend/                 React dashboard
├── backend/                  Express analysis API
├── demo-repository/          Deliberately imperfect rideshare API
├── docs/
│   ├── assets/               Animated README artwork (SVG, fonts embedded)
│   ├── demo/                 Walkthrough video (MP4 and GIF)
│   ├── screenshots/          Product screenshots
│   ├── architecture.md       Technical architecture
│   └── benchmark.md          Benchmark notes
├── submission/               Hackathon cover, logo, deck, and demo video (1.0)
├── action.yml                GitHub Action
├── .doctordev.json           Doctor Dev's config for scanning itself
├── AGENTS.md                 Engineering conventions
├── DOCTOR_DEV_STATUS.md      Phase tracking
└── README.md                 You are here
```

## 📚 Documentation

| | |
|---|---|
| [**User manual**](docs/USER_MANUAL.md) | First scan, reading findings, CI, adopting it on an old project |
| [**Architecture**](docs/architecture.md) | How the engine works |
| [**Render deployment**](docs/render-deployment.md) | Host your own copy |
| [**Privacy policy**](docs/PRIVACY_POLICY.md) | What is stored, where it goes and how to delete it |
| [**Terms and conditions**](docs/TERMS_AND_CONDITIONS.md) | The rules, in plain words |

## 🗺️ Roadmap

- [x] Repository profiling and technology detection
- [x] JavaScript/TypeScript structural analysis
- [x] Python, PHP, Ruby, Go, Java, Kotlin, and Rust adapters
- [x] Evidence-based test mapping
- [x] ConfigDoctor cross-file checks
- [x] Health scoring and priority findings
- [x] Public GitHub repository ingestion
- [x] Controlled local test execution
- [x] Markdown and JSON export
- [x] SARIF export, CI quality gates, and a GitHub Action
- [x] Pull-request annotations and job summaries
- [x] Baselines: new versus fixed findings
- [x] Change hotspots, bus factor, and change coupling
- [x] Dependency, lockfile, and GitHub Actions supply-chain checks
- [x] Known vulnerabilities via osv.dev
- [x] Python dependency checks (imports versus requirements)
- [x] Analysis history on your own computer
- [ ] C# and C++ adapters
- [ ] Composer and Bundler dependency checks
- [ ] A published npm package
- [ ] GitHub App with organization policies

## ⚠️ Current limitations

- JavaScript and TypeScript are read with a real syntax tree. The other languages are read with patterns, which can miss unusual formatting. C#, C++, and others are only profiled.
- Evidence-based coverage is heuristic unless a supported coverage artifact exists.
- Dynamic imports, generated routes, metaprogramming, and custom harnesses can reduce confidence.
- A hosted deployment keeps analyses in memory only, so its badge and SARIF links are temporary. Commit the CLI's `--badge` output instead. On your own computer the last 50 are saved.
- Dependency checks cover JavaScript, TypeScript, and Python.
- Rails and Laravel routes are read from the routes files. Routes that a package or an engine adds are not seen, and the form pages of a resource (`new`, `edit`, `create`) are left out.
- Change hotspots need git history: GitHub clones are shallow, so use a full local checkout (or `fetch-depth: 0` in CI) for them.
- Public GitHub repositories are supported; private authentication is not implemented.
- Local paths must be inside configured analysis roots.
- Generated tests are starter skeletons and need developer review.

These constraints are visible on purpose: trustworthy tooling distinguishes evidence from inference.

## 🤝 Contributing

Contributions are welcome. Keep changes aligned with [`AGENTS.md`](AGENTS.md):

1. Keep TypeScript strict and avoid `any`.
2. Add a regression test for analyzer behavior.
3. Preserve read-only repository analysis.
4. Never expose secret values.
5. Keep routes thin and logic in services or analyzers.
6. Run all verification commands before opening a pull request.

```bash
git checkout -b feature/your-improvement
npm test && npm run typecheck && npm run build
```

## 📄 License

Doctor Dev is released under the [MIT License](LICENSE).

<img src="docs/assets/divider.svg" width="100%" alt="">

<div align="center">

<img src="submission/doctor-dev-logo.png" alt="Doctor Dev logo" width="96">

### 🩺 Doctor Dev

**Find what will break before your users do.**

Built with care, repository evidence, and strict TypeScript.

Made by **Priyanshu Sharan**

<a href="https://www.linkedin.com/in/priyanshusharan/"><img src="submission/linkedin-logo.png" alt="Priyanshu Sharan on LinkedIn" width="28"></a>

<sub>[⬆ Back to top](#top)</sub>

</div>
