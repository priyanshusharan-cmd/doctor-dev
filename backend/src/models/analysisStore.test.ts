import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openArchive } from './analysisArchive';
import { clearStore, createAnalysis, getAnalysis, listAnalyses, previousAnalysis, setResult, useArchive } from './analysisStore';
import { dataDirectory } from './dataDirectory';
import { runAnalysisPipeline } from '../services/pipeline';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';

afterEach(() => { useArchive(null); clearStore(); cleanupFixtures(); });

async function finished(repositoryPath: string): Promise<string> {
  const { id } = createAnalysis(repositoryPath);
  setResult(id, await runAnalysisPipeline(fixtureRepo({ 'package.json': '{}', 'a.ts': 'export const a = () => 1;', 'a.test.ts': "import { a } from './a'; it('a', a);" }), { analysisId: id, generateTests: false }));
  return id;
}

describe('where history is kept', () => {
  it('saves on your own computer, and never on a deployment that did not ask for it', () => {
    expect(dataDirectory({}, '/app')).toBe(path.join('/app', '.doctor-dev'));
    expect(dataDirectory({ NODE_ENV: 'production' }, '/app')).toBeNull();
    expect(dataDirectory({ NODE_ENV: 'production', DOCTOR_DEV_DATA_DIR: '/disk/history' }, '/app')).toBe('/disk/history');
    expect(dataDirectory({ DOCTOR_DEV_DATA_DIR: 'off' }, '/app')).toBeNull();
    expect(dataDirectory({ NODE_ENV: 'production', DOCTOR_DEV_DATA_DIR: ' ' }, '/app')).toBeNull();
  });
});

describe('analysis history', () => {
  it('survives a restart, with scores listed and results loaded on demand', async () => {
    const dir = path.join(fixtureRepo({}), 'data');
    useArchive(openArchive(dir));
    const id = await finished('/repo');
    clearStore();
    expect(getAnalysis(id)).toBeUndefined();

    useArchive(openArchive(dir));
    expect(listAnalyses()).toMatchObject([{ id, status: 'complete', repositoryPath: '/repo', scores: { overall: expect.any(Number), grade: expect.any(String) } }]);
    expect(listAnalyses()[0]).not.toHaveProperty('result');
    const restored = getAnalysis(id);
    expect(restored?.result?.testProfile.coveredFiles).toEqual(new Set(['a.ts']));
    expect(restored).not.toHaveProperty('summary');
  });

  it('keeps reports readable by their owner only', async () => {
    const dir = path.join(fixtureRepo({}), 'data');
    useArchive(openArchive(dir));
    await finished('/repo');
    expect(fs.statSync(dir).mode & 0o077).toBe(0);
    for (const f of fs.readdirSync(dir)) expect(fs.statSync(path.join(dir, f)).mode & 0o077).toBe(0);
  });

  it('ignores damaged and foreign files, and forgets results deleted from disk', async () => {
    const dir = path.join(fixtureRepo({}), 'data');
    useArchive(openArchive(dir));
    const id = await finished('/repo');
    fs.writeFileSync(path.join(dir, 'x.summary.json'), '{"id":"../../etc/passwd","repositoryPath":"/","createdAt":""}');
    fs.writeFileSync(path.join(dir, 'y.summary.json'), '{oops');
    expect(openArchive(dir).summaries().map((s) => s.id)).toEqual([id]);
    expect(openArchive(dir).load('../../package')).toBeNull();
    fs.rmSync(path.join(dir, `${id}.result.json`));
    expect(getAnalysis(id)).toBeUndefined();
  });

  it('finds the previous scan of the same repository', async () => {
    useArchive(openArchive(path.join(fixtureRepo({}), 'data')));
    const first = await finished('/repo');
    await finished('/other');
    const second = createAnalysis('/repo').id;
    expect(previousAnalysis(second)?.id).toBe(first);
    expect(previousAnalysis(second)?.result).toBeDefined();
  });
});
