# Doctor Dev

Find what will break before your developers do. Doctor Dev reads a repository, without changing it, and reports:

- **Untested code that matters**: files and API routes no test reaches, traced through imports and requests
- **Configuration that disagrees with itself**: environment variables, Docker, CI, documented commands, runtime versions
- **Dependency and CI risks**: undeclared packages, conflicting lockfiles, script injection, unpinned actions

It covers JavaScript, TypeScript, Python, PHP, Ruby, Go, Java, Kotlin, and Rust.

```bash
npm install -g @priyanshusharan-cmd/doctor-dev

doctor-dev .                             # this folder
doctor-dev expressjs/express             # any public GitHub repository
doctor-dev . --since main --fail-on high # only what this branch changed
doctor-dev . --sarif doctor-dev.sarif    # for GitHub code scanning
doctor-dev mcp                           # serve scans to a coding agent over MCP
```

Scans run on your machine. Nothing is sent anywhere unless you scan a GitHub repository or pass `--vulns`.

Every finding shows its evidence, how sure the tool is, and why it might be wrong. Full documentation, the dashboard, and the GitHub Action are in the [repository](https://github.com/priyanshusharan-cmd/doctor-dev).
