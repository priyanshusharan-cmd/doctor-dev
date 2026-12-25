<div align="center">

<img src="assets/hero.svg" alt="Doctor Dev" width="100%"/>

# Doctor Dev user manual

From your first scan to a quality gate on every pull request.

[Open Doctor Dev](https://priyanshusharan-cmd.github.io/doctor-dev/) · [Back to the README](../README.md) · [Architecture](architecture.md) · [Privacy](PRIVACY_POLICY.md) · [Terms](TERMS_AND_CONDITIONS.md)

</div>

## Contents

1. [What Doctor Dev does](#1-what-doctor-dev-does)
2. [Ways to use it](#2-ways-to-use-it)
3. [Your first scan](#3-your-first-scan)
4. [Scan options](#4-scan-options)
5. [Overview](#5-overview)
6. [Testing](#6-testing)
7. [Configuration](#7-configuration)
8. [Validation](#8-validation)
9. [Report](#9-report)
10. [Reading a finding](#10-reading-a-finding)
11. [What to fix first](#11-what-to-fix-first)
12. [Understanding the score](#12-understanding-the-score)
13. [Install it yourself](#13-install-it-yourself)
14. [Scan from the terminal](#14-scan-from-the-terminal)
15. [Run it on every pull request](#15-run-it-on-every-pull-request)
16. [Adopt it on an old project](#16-adopt-it-on-an-old-project)
17. [The settings file](#17-the-settings-file)
18. [Wrong or noisy findings](#18-wrong-or-noisy-findings)
19. [Working safely with unknown code](#19-working-safely-with-unknown-code)
20. [Hosting](#20-hosting)
21. [Troubleshooting](#21-troubleshooting)
22. [Glossary](#22-glossary)
23. [Questions and answers](#23-questions-and-answers)

---

## 1. What Doctor Dev does

It reads a repository the way a careful new colleague would, and tells you where the parts disagree:
code that no test loads, settings the README never mentions, a Docker port that doesn't match the app, a
workflow that an outsider could abuse.

Every finding comes with evidence. No AI model writes the results. The same code gives the same report.

| It checks | It doesn't |
|---|---|
| Which files your tests really load | Judge whether a test is well written |
| Whether code, config, CI and docs agree | Run your app |
| Known risks in GitHub Actions | Replace a security audit |
| Declared, missing and vulnerable packages | Change anything in your repository |

It goes deepest on **JavaScript and TypeScript**, then **Python**, **PHP**, **Ruby**, **Go**, **Java**, **Kotlin** and
**Rust**. For other languages it still reads the project's metadata, containers, workflows and documentation.

## 2. Ways to use it

| Way | Best for | Needs |
|---|---|---|
| [The website](https://priyanshusharan-cmd.github.io/doctor-dev/) | A quick look at a public repository | Nothing |
| On your computer | Private code, running tests | Node.js 22, npm 10, Git |
| GitHub Action or terminal | Checking every change | A workflow file |
| Coding agent | Letting an agent check its own work | A local copy and [this setup](../README.md#-give-it-to-your-coding-agent) |

**Private repositories:** scan them on your own computer. The website can only fetch public ones, and
everyone who uses it shares one history of recent scans.

## 3. Your first scan

1. Open the website. The page opens at once; its scan server may need up to a minute to wake up.
2. Paste a public address such as `https://github.com/expressjs/express`, or just `expressjs/express`.
3. Start the check. The page shows each stage as it runs.
4. Read the grade, then the list of fixes that raise it most.
5. Open one finding and look at its evidence.

To see a repository with plenty wrong, choose the demo. It is broken on purpose.

## 4. Scan options

| Option | What it does | When to use it |
|---|---|---|
| Generate tests | Writes starter tests for the biggest gaps | You plan to add tests |
| Run tests | Runs the project's own test command. **Local only.** | You trust the code |
| Check vulnerabilities | Compares exact package versions with osv.dev | You have a lockfile and don't mind sending package names |

## 5. Overview

| Part | Read it as |
|---|---|
| Grade and score | One number from testing, configuration and security |
| Since the last scan | What got better or worse. Appears from the second scan of the same repository. |
| Critical and high risks | How much needs attention soon |
| Score over time | Your trend. Appears from the third scan, once the score has moved. |
| **Fixes to the next grade** | The few fixes that add the most points, in order |
| **Biggest risks** | What could go wrong, most serious first |
| Profile | Language, framework, package manager, test runner, Node version, monorepo or not |
| **Why this score** | Every deduction, with its size |

## 6. Testing

Called *TestPilot* in the app.

**Test evidence** follows imports from every test to the code it loads. It isn't line coverage. If your
repository contains a coverage report (LCOV or `coverage-summary.json`), Doctor Dev uses that as well and
labels it *Actual Coverage*.

| Panel | Tells you |
|---|---|
| Gaps | Files, routes and login or payment code without enough tests |
| **API routes** | Every route at its full address, and whether a test calls it with that method |
| **Change hotspots** | Files that change often, are complicated and have no tests. Bugs like it there. |
| **Bus factor** | How many people could leave before most files have nobody who knows them |
| Busy files only one person has touched | Good candidates for a review or pairing |
| **Change coupling** | Files that keep changing together although neither imports the other |
| Focused with `.only`, Skipped | Tests that look present but don't run |

A bus factor of 1 is normal for a personal project. In a team it's a warning.

History needs Git history. A shallow clone shows little, so use `fetch-depth: 0` in CI.

## 7. Configuration

Called *ConfigDoctor* in the app.

| Area | Examples |
|---|---|
| Environment variables | Used in code but missing from `.env.example`. Ones the code can do without are grouped in a single low finding |
| Docker and Compose | Builds that can't succeed, ports that disagree, running as root, no `.dockerignore` |
| Versions | Node.js or Python versions that disagree, or no longer get security fixes |
| CI | Tests that never run, a Node version that conflicts with `package.json` |
| Documentation | Commands in the README that don't exist, and paths in `AGENTS.md` or `CONTRIBUTING.md` that moved |
| Dependencies | JavaScript and Python packages used but not declared, or only installed because another package needs them; development packages needed in production |
| **GitHub Actions** | Script injection, untrusted pull request code, actions that aren't pinned, wide permissions |
| Secrets | Committed `.env` files and hardcoded keys. Values are never shown. |

Filter by category or severity. **If a real key shows up here, revoke it first**, then remove it. Deleting
the file isn't enough, because Git keeps the old version.

## 8. Validation

- **Test skeletons.** Starter tests with correct imports. They are a beginning: fill in what should happen.
- **Test run.** Results of the project's own tests, if you turned that on.

## 9. Report

| Export | For |
|---|---|
| Markdown | A pull request, an issue or a document |
| JSON | Scripts, and as a baseline for later scans |
| SARIF | GitHub's code scanning page |
| Badge | Your README |
| Workflow | A ready GitHub Actions file to copy |

Every view has its own address. On the website, results live in the server's memory, so a link stops working
when the server restarts. Download the report to keep it. On your own computer, the last 50 are saved.

## 10. Reading a finding

| Part | Ask |
|---|---|
| **Severity** | How bad is it if this is true? |
| **Confidence** | How sure is Doctor Dev? |
| **Evidence** | Which file and line? Check it yourself. |
| **Recommendation** | What would solve it? |
| **Quick fix** | A command, snippet or file you can copy |

Read a quick fix before you use it. It's written for the usual case.

## 11. What to fix first

1. Leaked keys. Today.
2. Workflows an outsider can abuse.
3. Undeclared packages. They break the next clean install.
4. Login and payment code without tests.
5. The top three hotspots.
6. Settings missing from the documentation.
7. The rest, when you touch those files anyway.

Aim for a steady trend, not for 100.

## 12. Understanding the score

| Part | Weight | Goes down because of |
|---|:-:|---|
| Testing | 45% | Important files and routes without tests, `.only`, skipped tests |
| Configuration | 30% | Disagreements between code, config, CI, docs and packages |
| Security | 25% | Secrets, unsafe workflows, root containers, known vulnerabilities, untested login code |

| Grade | Score |
|:-:|---|
| A | 90 and up |
| B | 80 to 89 |
| C | 70 to 79 |
| D | 60 to 69 |
| F | below 60 |

Each new problem removes a share of what is left, so many small issues can't drive a score to zero. A
finding with low confidence costs less.

Compare a repository with its own past, not with others. A small library and a large service start from
different places.

## 13. Install it yourself

```bash
git clone https://github.com/priyanshusharan-cmd/doctor-dev.git
cd doctor-dev
npm run install:all
cp backend/.env.example backend/.env
npm run dev
```

Open <http://localhost:5173>.

| Setting in `backend/.env` | Meaning |
|---|---|
| `PORT` | The API's port, 3001 by default |
| `FRONTEND_URL` | Address of a dashboard hosted elsewhere, allowed to call the API |
| `DOCTOR_DEV_ALLOWED_ROOTS` | Folders you allow it to scan, separated by commas |
| `DOCTOR_DEV_MAX_CONCURRENT` | Scans at the same time, 3 by default |
| `DOCTOR_DEV_DATA_DIR` | Where past scans are saved, `.doctor-dev/` by default. `off` saves nothing. |
| `HOST` | Who can reach it: only this computer by default |

**To scan your own folders**, add their parent, for example `DOCTOR_DEV_ALLOWED_ROOTS=/Users/you/code`.
Everything outside is refused on purpose.

## 14. Scan from the terminal

```bash
npm run scan -- .
npm run scan -- expressjs/express
npm run scan -- /path/to/project --fail-under 75 --markdown summary.md
npm run scan -- . --since main --fail-on high
```

| Option | Effect |
|---|---|
| `--fail-under <score>` | Fails below this score |
| `--fail-on <severity>` | Fails on any finding this bad or worse |
| `--since <branch>` | Reviews only the files changed since then, uncommitted work included |
| `--baseline <file>` | Compares with an earlier `--json` result |
| `--new-only` | Fails only because of new findings |
| `--vulns` | Checks packages against osv.dev |
| `--json`, `--markdown`, `--sarif`, `--badge` | Writes that file |
| `--format` | What to print |

| Exit code | Meaning |
|:-:|---|
| 0 | Passed |
| 1 | A limit you set was crossed |
| 2 | The scan couldn't run |

## 15. Run it on every pull request

Save this as `.github/workflows/doctor-dev.yml`:

```yaml
name: Doctor Dev
on: [push, pull_request]
permissions:
  contents: read
  security-events: write
jobs:
  health:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: priyanshusharan-cmd/doctor-dev@main
        with:
          fail-on: high
          changed-only: true
          sarif: doctor-dev.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: doctor-dev.sarif
```

With `changed-only`, a pull request answers only for the files it changes. Findings appear on those files, with
a summary on the job page. Replace `@main` with a commit SHA once
you rely on it, so that an update can't surprise you.

## 16. Adopt it on an old project

An old project may start with a D. Don't block everyone on day one. The simplest way is `changed-only` from
[section 15](#15-run-it-on-every-pull-request). To track every finding instead, use a baseline:

1. Scan once and keep the result: `npm run scan -- . --json baseline.json`
2. Commit `baseline.json`.
3. In CI, run the terminal command from [section 14](#14-scan-from-the-terminal) with
   `--baseline baseline.json --new-only --fail-on high`. Only new problems fail the build. The ready-made
   GitHub Action has no baseline option yet.
4. Fix a few old ones each week, and save a new baseline.
5. When the score is steady, switch to `--fail-under`.

## 17. The settings file

Put `.doctordev.json` in the root of the repository you scan:

```json
{
  "ignore": ["examples/**", "src/generated/**"],
  "disable": ["supply_chain"],
  "failUnder": 75,
  "failOn": "high",
  "vulnerabilities": true
}
```

| Key | Meaning |
|---|---|
| `ignore` | Paths to leave out |
| `disable` | Categories to switch off, such as `docker`, `dependencies`, `supply_chain`, `tests` or `testing` |
| `failUnder`, `failOn` | Defaults for the terminal and CI |
| `vulnerabilities` | Always check osv.dev |

Options on the command line win. A broken file gives a warning and is ignored.

## 18. Wrong or noisy findings

1. Read the evidence. Often it is right for a reason you didn't expect.
2. Generated code or examples? Add them to `ignore`.
3. A whole category doesn't apply? Add it to `disable`, and write down why.
4. Otherwise [open an issue](https://github.com/priyanshusharan-cmd/doctor-dev/issues) with the finding and, if you can, a small example.

Common causes: tests that start your app in a separate process, packages loaded by a computed name, and
settings that only your host provides.

## 19. Working safely with unknown code

Scanning only reads files. Clones are shallow, limited in time and deleted afterwards.

**Running tests is different.** It executes the repository's code with your user's rights. Turn it on only
for code you trust.

The vulnerability check sends package names and versions to osv.dev. Leave it off if those are confidential.

## 20. Hosting

The original runs its dashboard on GitHub Pages and its API on Render. One Node service can also serve both:

```bash
npm run build
NODE_ENV=production npm start
```

`render.yaml` sets it up on Render. See [render-deployment.md](render-deployment.md). There are no accounts, so
a public copy shows its recent scans to everyone. Keep a copy for private code inside your network.

## 21. Troubleshooting

| You see | Do this |
|---|---|
| "Waking up the server" | The free server was asleep. It takes up to a minute. |
| "Too many" or status 429 | Three scans are already running. Try again shortly. |
| The repository can't be fetched | Check the spelling and that it's public |
| The path isn't allowed | Add its parent to `DOCTOR_DEV_ALLOWED_ROOTS` and restart |
| A very large repository times out | Clone it yourself and scan the folder |
| No hotspots or bus factor | The clone has no history |
| Everything counts as untested | Tests may start the app from outside. Add a coverage report. |
| An old link shows nothing | The website restarted. Scan again. |
| `npm run dev` fails | Check `node --version`. It needs 22 or newer. |

## 22. Glossary

| Term | Meaning |
|---|---|
| **Baseline** | An earlier result to compare with |
| **Hotspot** | A file that changes often and is risky |
| **Lockfile** | The exact versions that get installed |
| **Pinning** | Using an exact commit instead of a moving name |
| **Quality gate** | A limit that fails the build |
| **SARIF** | A standard file format for findings |
| **Script injection** | Text from outside that ends up as a command |
| **Supply chain** | Everything your project pulls in from others |

## 23. Questions and answers

**Does it upload my code?** On your computer, no. On the website, the server clones the public repository you name.

**Does it store author names?** No. They are hashed while reading and dropped. Reports hold counts and dates.

**Why does it say "test evidence" and not "coverage"?** Because loading a file isn't the same as running every line.

**Can it fix things for me?** It suggests, you decide. It never writes to your repository.

**Is it free?** Yes, under the MIT license.
