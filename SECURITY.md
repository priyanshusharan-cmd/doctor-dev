# Security policy

## Reporting a vulnerability

Please report it privately through **[GitHub security advisories](https://github.com/priyanshusharan-cmd/doctor-dev/security/advisories/new)**, not in a public issue. Include the version, what you did, and what happened. A small repository that triggers the problem helps most.

You can expect a first answer within a week. Fixes are released for the latest version.

## What counts

Doctor Dev reads code it does not trust, so these matter most:

- a scanned repository that makes Doctor Dev run code, or read or write files outside its folder
- a secret value that appears in a report, log, or API response
- a repository path or URL that gets past the checks in `backend/src/utils/security.ts`
- a file that makes a scan hang or use unbounded memory
- output from a scanned repository that is executed in the dashboard or in GitHub Actions

`demo-repository/` is insecure on purpose. Problems in it are not vulnerabilities.
