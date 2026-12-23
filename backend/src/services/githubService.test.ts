import path from 'node:path';
import { pathToFileURL } from 'node:url';
import execa from 'execa';
import { afterEach, describe, expect, it } from 'vitest';
import { cloneArguments } from './githubService';
import { readGitHistory } from '../analyzers/gitHistory';
import { cleanupFixtures, commitAll, fixtureRepo, gitInit, writeFiles } from '../tests/fixtures';

afterEach(cleanupFixtures);

describe('cloning', () => {
  it('brings commit history without the contents of old revisions', async () => {
    const origin = fixtureRepo({ 'a.ts': 'first version' });
    await gitInit(origin);
    await commitAll(origin, 'one', 'Ada');
    writeFiles(origin, { 'a.ts': 'second version' });
    await commitAll(origin, 'two', 'Lin');
    // GitHub allows partial clones; a plain local repository has to be told to
    await execa('git', ['-C', origin, 'config', 'uploadpack.allowFilter', 'true']);

    const target = path.join(fixtureRepo({}), 'clone');
    await execa('git', cloneArguments(pathToFileURL(origin).href, target));

    const history = await readGitHistory(target);
    expect(history?.activity.commitsAnalyzed).toBe(2);
    expect(history?.churn.get('a.ts')).toMatchObject({ commits: 2, authors: 2 });
    const { stdout } = await execa('git', ['-C', target, 'rev-list', '--objects', '--all', '--missing=print']);
    expect(stdout.split('\n').filter((l) => l.startsWith('?'))).toHaveLength(1); // the first version of a.ts was never fetched
  });

  it('never lets a URL be read as a git option', () => {
    const args = cloneArguments('--upload-pack=evil', '/tmp/x');
    expect(args.indexOf('--')).toBeLessThan(args.indexOf('--upload-pack=evil'));
  });
});
