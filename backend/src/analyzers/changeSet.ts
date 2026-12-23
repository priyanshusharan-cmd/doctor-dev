import execa from 'execa';
import { findingKey } from '../services/compare';
import type { ChangedFile, ChangeReview, CodeSymbol, ConfigIssue, CoverageStatus, FindingRef, TestGap, TestMapping } from '../types';

// Review mode: judge a branch by what it touches. Legacy findings stay in the full report;
// a pull request only has to answer for the files it changed.

/** Git revisions a user may name. Never starts with `-`, so it cannot be read as an option. */
const REF_RE = /^[A-Za-z0-9_@][\w./@{}^~:+-]*$/;

type LineRange = [from: number, to: number];

/** Added line ranges per file from `git diff -U0` output. */
export function parseChangedLines(diff: string): Map<string, LineRange[]> {
  const files = new Map<string, LineRange[]>();
  let current: LineRange[] | null = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const name = line.slice(4).replace(/\t$/, '');
      current = name === '/dev/null' ? null : files.get(name) ?? [];
      if (current) files.set(name, current);
      continue;
    }
    const hunk = line.match(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/);
    if (!hunk || !current) continue;
    const from = parseInt(hunk[1], 10);
    const count = hunk[2] === undefined ? 1 : parseInt(hunk[2], 10);
    if (count > 0) current.push([from, from + count - 1]);
  }
  return files;
}

export interface ChangeSet {
  base: string;
  files: Map<string, LineRange[]>;
}

/**
 * Files changed since `ref`: commits on this branch, staged and unstaged edits, and new
 * files git does not track yet. Compared from the merge base, so work that landed on the
 * base branch in the meantime does not count. Throws a readable error for an unknown ref.
 */
export async function readChangeSet(repoPath: string, ref: string): Promise<ChangeSet> {
  if (!REF_RE.test(ref)) throw new Error(`Not a git revision: ${ref}`);
  const git = async (...args: string[]): Promise<string> => (await execa('git', ['-C', repoPath, ...args], {
    timeout: 30_000, maxBuffer: 256 * 1024 * 1024, env: { GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
  })).stdout;

  try {
    await git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  } catch {
    throw new Error(`Cannot compare with "${ref}": git does not know that revision here. In CI, check out with fetch-depth: 0.`);
  }
  const base = (await git('merge-base', ref, 'HEAD').catch(() => ref)).trim();
  const [diff, untracked] = await Promise.all([
    git('-c', 'core.quotepath=off', 'diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', '--diff-filter=d', '--no-prefix', '--relative', base, '--', '.'),
    git('ls-files', '-z', '--others', '--exclude-standard', '--', '.'),
  ]);
  const files = parseChangedLines(diff);
  for (const f of untracked.split('\0').filter(Boolean)) files.set(f, [[1, Number.MAX_SAFE_INTEGER]]);
  return { base: ref, files };
}

const UNTESTED: ReadonlySet<CoverageStatus> = new Set<CoverageStatus>(['NOT_TESTED', 'NOT_ENOUGH_EVIDENCE']);

/** Judge a change set against the finished analysis of the same working tree. */
export function reviewChanges(
  set: ChangeSet,
  input: { mappings: TestMapping[]; symbols: CodeSymbol[]; issues: ConfigIssue[]; gaps: TestGap[] },
): ChangeReview {
  const status = new Map(input.mappings.map((m) => [m.sourceFile, m.coverageStatus]));
  const files: ChangedFile[] = [...set.files].map(([filePath, ranges]) => ({
    filePath,
    coverageStatus: status.get(filePath),
    // Methods and functions the changed lines fall into; a class is reported through its methods
    symbols: input.symbols
      .filter((s) => s.filePath === filePath && s.kind !== 'class' && ranges.some(([from, to]) => from <= s.lineEnd && to >= s.lineStart))
      .map((s) => s.name).slice(0, 20),
  }));
  const touches = (paths: Array<string | undefined>): boolean => paths.some((p) => p !== undefined && set.files.has(p));
  const findings: FindingRef[] = [
    ...input.issues.filter((i) => i.severity !== 'info' && touches([i.filePath, ...(i.affectedFiles ?? [])]))
      .map((i): FindingRef => ({ key: findingKey('issue', i.category, i.title, i.filePath), kind: 'issue', title: i.title, severity: i.severity, filePath: i.filePath, line: i.line })),
    ...input.gaps.filter((g) => touches([g.filePath]))
      .map((g): FindingRef => ({ key: findingKey('gap', g.category, g.title, g.filePath), kind: 'gap', title: g.title, severity: g.severity, filePath: g.filePath, line: g.lineStart })),
  ];
  const production = files.filter((f) => f.coverageStatus !== undefined);
  return {
    base: set.base,
    filesChanged: files.length,
    productionFiles: production.length,
    untested: production.filter((f) => UNTESTED.has(f.coverageStatus!)),
    files: files.sort((a, b) => Number(b.coverageStatus !== undefined) - Number(a.coverageStatus !== undefined) || a.filePath.localeCompare(b.filePath)).slice(0, 300),
    findings,
  };
}
