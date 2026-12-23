import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import execa from 'execa';
import fg, { type Options } from 'fast-glob';

// A local checkout holds far more than the repository: installed pods, build output,
// virtualenvs, downloaded data. Git already knows which files belong to the project, so
// during a scan every glob is limited to files git tracks or would add.

interface ScanScope {
  root: string;
  visible: ReadonlySet<string>;
}

const scope = new AsyncLocalStorage<ScanScope>();

/** Files git tracks plus untracked files it does not ignore. Null when git cannot answer. */
export async function gitVisibleFiles(repoPath: string): Promise<Set<string> | null> {
  try {
    const { stdout } = await execa('git', ['-C', repoPath, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], {
      timeout: 30_000, maxBuffer: 256 * 1024 * 1024, env: { GIT_OPTIONAL_LOCKS: '0' },
    });
    const files = stdout.split('\0').filter(Boolean);
    // A folder that a parent repository ignores lists nothing; scan it as a plain folder instead.
    return files.length > 0 ? new Set(files) : null;
  } catch {
    return null;
  }
}

/** Run `fn` with every `repoGlob` call inside it limited to files git considers part of the project. */
export async function withGitVisibility<T>(repoPath: string, fn: () => Promise<T>): Promise<T> {
  const visible = await gitVisibleFiles(repoPath);
  return visible ? scope.run({ root: path.resolve(repoPath), visible }, fn) : fn();
}

/** `fast-glob` with git-ignored files left out during a scan. Always returns repo-relative paths. */
export async function repoGlob(patterns: string | string[], options: Options & { cwd: string }): Promise<string[]> {
  const found = await fg(patterns, { followSymbolicLinks: false, suppressErrors: true, ...options });
  const current = scope.getStore();
  if (!current || path.resolve(options.cwd) !== current.root) return found;
  return found.filter((f) => current.visible.has(f));
}
