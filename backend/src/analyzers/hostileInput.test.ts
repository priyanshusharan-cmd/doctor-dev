import { afterEach, describe, expect, it } from 'vitest';
import { runAnalysisPipeline } from '../services/pipeline';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';

afterEach(cleanupFixtures);

// Doctor Dev reads repositories it has no reason to trust, on a server that runs one event
// loop. Each of these once took seconds to hours in a pattern that backtracked.
const fill = (unit: string, size = 120_000): string => unit.repeat(Math.floor(size / unit.length));
const PACKAGE = '{"scripts":{"a":"b"},"engines":{"node":">=20"}}';

describe('hostile files', () => {
  it.each([
    ['repeated option flags', { 'package.json': PACKAGE, 'README.md': `\`\`\`\nnpm ${'-w '.repeat(3_000)}\n\`\`\`` }],
    ['an import that never ends', { 'a.js': fill('import { a, ') }],
    ['unclosed Go declarations', { 'a.go': `${fill('type (\n')}${fill('func a(\n')}` }],
    ['unclosed Java signatures', { 'A.java': fill('a b(') }],
    ['a Rust impl without a body', { 'src/a.rs': `impl ${fill('a ')}` }],
    ['a pipe that never comes', { '.github/workflows/a.yml': `on: push\njobs:\n  a:\n    steps:\n      - run: ${fill('curl a ')}` }],
  ] as Array<[string, Record<string, string>]>)('finishes quickly on %s', async (_name, files) => {
    // Processor time, not the clock: a busy machine must not look like a slow pattern
    const started = process.cpuUsage();
    const result = await runAnalysisPipeline(fixtureRepo(files), { analysisId: 'x', generateTests: false });
    expect(result.healthScore.overall).toBeGreaterThanOrEqual(0);
    const { user, system } = process.cpuUsage(started);
    expect((user + system) / 1_000).toBeLessThan(6_000);
  });
});
