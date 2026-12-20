import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findHotspots, parseGitLog, readGitHistory, riskyHotspots } from './gitHistory';
import { analyzeSecurity } from './securityScanner';
import { cleanupFixtures, commitAll, fixtureRepo, gitInit, writeFiles } from '../tests/fixtures';
import type { CodeSymbol, RepositoryProfile, TestMapping } from '../types';

afterEach(cleanupFixtures);

const R = '\x1e';
const F = '\x1f';

function mapping(sourceFile: string, coverageStatus: TestMapping['coverageStatus']): TestMapping {
  return { sourceFile, relatedTests: [], coverageStatus, confidence: 0.9, evidence: [] };
}

function symbol(filePath: string, importance: CodeSymbol['importance']): CodeSymbol {
  return {
    name: 'fn', kind: 'function', filePath, sourceType: 'production', lineStart: 1, lineEnd: 2,
    isExported: true, importance, importanceReasons: [], isAsync: false, paramCount: 0,
  };
}

describe('git history', () => {
  it('parses log records into per-file churn without keeping author names', () => {
    const log = [
      `${R}c3${F}Ada${F}2026-03-03T00:00:00Z\n\nsrc/a.ts\nsrc/b.ts\n`,
      `${R}c2${F}Grace${F}2026-02-02T00:00:00Z\n\nsrc/a.ts\n`,
      `${R}c1${F}Ada${F}2026-01-01T00:00:00Z\n\nsrc/a.ts\n`,
    ].join('');
    const { activity, churn } = parseGitLog(log);
    expect(activity).toMatchObject({ commitsAnalyzed: 3, firstCommitDate: '2026-01-01T00:00:00Z', lastCommitDate: '2026-03-03T00:00:00Z', truncated: false });
    expect(churn.get('src/a.ts')).toEqual({ commits: 3, authors: 2, lastChanged: '2026-03-03T00:00:00Z' });
    expect(JSON.stringify([...churn.entries()])).not.toMatch(/Ada|Grace/);
  });

  it('ranks busy, important, untested files first and ignores files changed once', () => {
    const history = {
      activity: { commitsAnalyzed: 20, truncated: false },
      churn: new Map([
        ['src/auth.ts', { commits: 10, authors: 3, lastChanged: '2026-01-01' }],
        ['src/tested.ts', { commits: 10, authors: 1, lastChanged: '2026-01-01' }],
        ['src/util.ts', { commits: 4, authors: 1, lastChanged: '2026-01-01' }],
        ['src/once.ts', { commits: 1, authors: 1, lastChanged: '2026-01-01' }],
      ]),
    };
    const hotspots = findHotspots(history, [
      mapping('src/auth.ts', 'NOT_TESTED'), mapping('src/tested.ts', 'DIRECTLY_TESTED'),
      mapping('src/util.ts', 'NOT_TESTED'), mapping('src/once.ts', 'NOT_TESTED'),
    ], [symbol('src/auth.ts', 'critical'), symbol('src/util.ts', 'low')]);
    expect(hotspots.map((h) => h.filePath)).toEqual(['src/auth.ts', 'src/util.ts', 'src/tested.ts']);
    // No complexity is known for these files, so the complexity factor is neutral (0.85)
    expect(hotspots[0].risk).toBe(0.85);
    expect(riskyHotspots(hotspots).map((h) => h.filePath)).toEqual(['src/auth.ts', 'src/util.ts']);
  });

  it('reads real history relative to a subfolder of a larger repository', async () => {
    const repo = fixtureRepo({ 'app/src/a.ts': 'v1', 'other/x.ts': 'v1' });
    await gitInit(repo);
    await commitAll(repo, 'first', 'Ada');
    writeFiles(repo, { 'app/src/a.ts': 'v2', 'other/x.ts': 'v2' });
    await commitAll(repo, 'second', 'Grace');

    const history = await readGitHistory(path.join(repo, 'app'));
    expect(history?.activity.commitsAnalyzed).toBe(2);
    expect(history?.churn.get('src/a.ts')).toMatchObject({ commits: 2, authors: 2 });
    expect([...(history?.churn.keys() ?? [])]).toEqual(['src/a.ts']);
    expect(await readGitHistory(fixtureRepo({ 'a.ts': '' }))).toBeNull();
  });
});

describe('committed .env detection', () => {
  const env = { '.env': 'JWT_SECRET=a8f5f167f44f4964e6c998dee827110c\n' };
  const profile = { sourceFiles: [], configFiles: [] } as unknown as RepositoryProfile;

  it('ignores .env files that git ignores, since they never reach the repository', async () => {
    const repo = fixtureRepo({ ...env, '.gitignore': '.env\n' });
    await gitInit(repo);
    expect((await analyzeSecurity(repo, profile)).map((i) => i.title)).toEqual([]);
  });

  it('still flags a .env file that is tracked or not ignored', async () => {
    const repo = fixtureRepo(env);
    await gitInit(repo);
    expect((await analyzeSecurity(repo, profile)).map((i) => i.title)).toEqual(['Secrets committed in .env']);
  });
});
