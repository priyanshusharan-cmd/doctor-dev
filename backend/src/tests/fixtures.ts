import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import execa from 'execa';

/** Temporary repositories for tests; call cleanupFixtures() in afterEach. */
const created: string[] = [];

export function fixtureRepo(files: Record<string, string>, prefix = 'dd-fixture-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  created.push(dir);
  writeFiles(dir, files);
  return dir;
}

export function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
}

/** Commit everything in `dir` with a fixed identity, so tests never depend on global git config. */
export async function commitAll(dir: string, message: string, author = 'Test Author'): Promise<void> {
  const env = {
    GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: author, GIT_COMMITTER_EMAIL: 'test@example.com',
  };
  await execa('git', ['-C', dir, 'add', '-A'], { env });
  await execa('git', ['-C', dir, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message], { env });
}

export async function gitInit(dir: string): Promise<void> {
  await execa('git', ['-C', dir, 'init', '-q', '-b', 'main']);
}

export function cleanupFixtures(): void {
  while (created.length) rmSync(created.pop()!, { recursive: true, force: true });
}
