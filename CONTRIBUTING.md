# Contributing

Thank you for helping. The rules for the code are in [`AGENTS.md`](AGENTS.md); this page covers how to work on it.

## Set up

You need Node.js 22 or newer.

```bash
npm run install:all
npm run dev        # dashboard on http://localhost:5173, API on http://localhost:3001
```

## Before you open a pull request

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Report a wrong result

A finding that is not true is the most useful bug report. Use the **Wrong result** issue form with the finding and the code it points to. If the repository is public, a link is enough.

## Add or change a check

A finding must be true on real repositories, not only on a fixture:

1. Write the check in `backend/src/analyzers/`, with a test next to it that covers a case it reports **and** a case it must leave alone.
2. Clone several projects that use the technology, including some that are well maintained.
3. Compare the results from before and after your change:

   ```bash
   npm run eval --prefix backend -- /path/to/project-a /path/to/project-b --details
   ```

4. Read the findings against the code. Every one that is wrong is a bug in the check, so fix the cause and add it as a test.
5. Say in the pull request which projects you used.

When a check cannot be sure, it should say so in `whyUncertain`, lower its confidence, or stay silent.

## Add a language

An adapter in `backend/src/analyzers/languages/` extracts symbols and routes, and links files that do not import each other by path. `go.ts` is the shortest complete example. Register it in `index.ts`, and add its test file patterns to `repositoryAnalyzer.ts`.
