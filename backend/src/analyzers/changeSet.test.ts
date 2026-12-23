import execa from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { parseChangedLines, readChangeSet } from './changeSet';
import { evaluateGates } from '../cli/gates';
import { annotations } from '../cli/github';
import { runAnalysisPipeline } from '../services/pipeline';
import { cleanupFixtures, commitAll, fixtureRepo, gitInit, writeFiles } from '../tests/fixtures';

afterEach(cleanupFixtures);

const BASE = {
  'package.json': JSON.stringify({ name: 'shop', scripts: { test: 'vitest run' } }),
  'src/old.ts': 'export function legacyPayment() {\n  return 1;\n}\n',
  'src/cart.ts': 'export function total() {\n  return 1;\n}\n\nexport function untouched() {\n  return 2;\n}\n',
  'src/other.ts': 'export const other = () => 1;\n',
  'src/other.test.ts': "import { other } from './other';\nit('x', () => other());\n",
};

async function branch(): Promise<string> {
  const repo = fixtureRepo(BASE);
  await gitInit(repo);
  await commitAll(repo, 'base');
  await execa('git', ['-C', repo, 'checkout', '-q', '-b', 'feature']);
  writeFiles(repo, { 'src/cart.ts': BASE['src/cart.ts'].replace('return 1', 'return 10') });
  await commitAll(repo, 'change cart');
  return repo;
}

describe('review of changes', () => {
  it('reads added line ranges and ignores deleted files', () => {
    const diff = '--- a.ts\n+++ a.ts\n@@ -1 +1,2 @@\n+x\n+y\n@@ -9,2 +10,0 @@\n-z\n--- b.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n';
    expect(parseChangedLines(diff)).toEqual(new Map([['a.ts', [[1, 2]]]]));
  });

  it('covers commits, uncommitted edits, and new files, but not what landed on the base branch', async () => {
    const repo = await branch();
    await execa('git', ['-C', repo, 'checkout', '-q', 'main']);
    writeFiles(repo, { 'src/landed.ts': 'export const landed = () => 1;\n' });
    await commitAll(repo, 'lands on main');
    await execa('git', ['-C', repo, 'checkout', '-q', 'feature']);
    writeFiles(repo, { 'src/fresh.ts': 'export const fresh = () => 1;\n', 'package.json': `${BASE['package.json']}\n` });
    expect([...(await readChangeSet(repo, 'main')).files.keys()].sort()).toEqual(['package.json', 'src/cart.ts', 'src/fresh.ts']);
  });

  it('names only the functions that changed, and gates only on the changed files', async () => {
    const repo = await branch();
    const result = await runAnalysisPipeline(repo, { analysisId: 'x', generateTests: false, since: 'main' });
    expect(result.changes).toMatchObject({ base: 'main', filesChanged: 1, productionFiles: 1, untested: [{ filePath: 'src/cart.ts', symbols: ['total'] }] });
    // src/old.ts is a worse gap, but this branch did not touch it
    expect(result.testGaps[0].filePath).toBe('src/old.ts');
    expect(evaluateGates(result, { failOn: 'high' }).passed).toBe(true);
    expect(evaluateGates(result, { failOn: 'medium' }).failures).toEqual(['1 finding(s) in changed files at or above --fail-on medium']);
    expect(annotations(result).join('\n')).not.toContain('src/old.ts');
    expect(evaluateGates({ ...result, changes: undefined }, { failOn: 'high' }).passed).toBe(false);
  });

  it('explains an unknown revision and refuses one that looks like an option', async () => {
    const repo = await branch();
    await expect(readChangeSet(repo, 'nope')).rejects.toThrow('fetch-depth: 0');
    await expect(readChangeSet(repo, '--output=x')).rejects.toThrow('Not a git revision');
  });
});
