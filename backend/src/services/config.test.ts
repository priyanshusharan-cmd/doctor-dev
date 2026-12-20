import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { compareScans, findingRefs } from './compare';
import { runAnalysisPipeline } from './pipeline';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';
import type { AnalysisResult } from '../types';

afterEach(cleanupFixtures);

const APP: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'app', dependencies: { express: '^4' } }),
  'src/index.ts': "import express from 'express';\nimport morgan from 'morgan';\nexport const app = express();\n",
  'demo/server.ts': "import chalk from 'chalk';\nexport const x = chalk;\n",
  '.github/workflows/ci.yml': 'on: push\njobs:\n  t:\n    steps:\n      - uses: some/action@v1\n',
};

describe('.doctordev.json', () => {
  it('validates the file and explains what is wrong', () => {
    expect(loadConfig(fixtureRepo({}))).toBeNull();
    expect(loadConfig(fixtureRepo({ '.doctordev.json': '{"ignore":["demo/**"],"failUnder":70}' }))?.config).toEqual({ ignore: ['demo/**'], failUnder: 70 });
    expect(() => loadConfig(fixtureRepo({ '.doctordev.json': '{ nope' }))).toThrow('.doctordev.json is not valid JSON');
    expect(() => loadConfig(fixtureRepo({ '.doctordev.json': '{"failUnder":500}' }))).toThrow(/failUnder/);
    expect(() => loadConfig(fixtureRepo({ '.doctordev.json': '{"typo":true}' }))).toThrow(/Unrecognized key/);
  });

  it('ignores folders and disables categories across the whole analysis', async () => {
    const without = await runAnalysisPipeline(fixtureRepo(APP), { analysisId: 'a', generateTests: false });
    const titles = without.configHealth.issues.map((i) => i.title);
    expect(titles).toEqual(expect.arrayContaining(['`chalk` is imported but not declared in package.json']));
    expect(without.configHealth.issues.some((i) => i.category === 'supply_chain')).toBe(true);

    const withConfig = await runAnalysisPipeline(
      fixtureRepo({ ...APP, '.doctordev.json': JSON.stringify({ ignore: ['demo/**'], disable: ['supply_chain'] }) }),
      { analysisId: 'b', generateTests: false },
    );
    const kept = withConfig.configHealth.issues.map((i) => i.title);
    expect(kept).toContain('`morgan` is imported but not declared in package.json');
    expect(kept.some((t) => t.includes('chalk'))).toBe(false);
    expect(withConfig.configHealth.issues.some((i) => i.category === 'supply_chain')).toBe(false);
    expect(withConfig.repositoryProfile.sourceFiles).not.toContain('demo/server.ts');
    expect(withConfig.config).toMatchObject({ file: '.doctordev.json', ignore: ['demo/**'], disable: ['supply_chain'] });
    expect(withConfig.config?.suppressed).toBeGreaterThan(0);
  });

  it('turns an invalid config into a warning instead of failing the scan', async () => {
    const result = await runAnalysisPipeline(fixtureRepo({ ...APP, '.doctordev.json': '{"ignore":"demo"}' }), { analysisId: 'c', generateTests: false });
    expect(result.warnings?.[0]).toMatch(/^Config was ignored: \.doctordev\.json: ignore/);
    expect(result.config).toBeUndefined();
  });
});

describe('scan comparison', () => {
  const scan = (score: number, issues: Array<[string, string]>, at = '2026-12-01T00:00:00Z'): AnalysisResult => ({
    scannedAt: at,
    healthScore: { overall: score, grade: score >= 90 ? 'A' : 'C', testing: 0, configuration: 0, security: 0, state: 'healthy', factors: [] },
    configHealth: { issues: issues.map(([title, file], i) => ({ id: String(i), severity: 'high', confidence: 1, category: 'ci', title, description: '', evidence: [], recommendedFix: '', filePath: file })) },
    testGaps: [],
  } as unknown as AnalysisResult);

  it('reports new, fixed, and unchanged findings and ignores counts that changed in titles', () => {
    const before = scan(70, [['2 workflow(s) lack permissions', 'ci.yml'], ['Tests are not run in CI', ''], ['Old problem', 'a.ts']]);
    const after = scan(92, [['3 workflow(s) lack permissions', 'ci.yml'], ['Tests are not run in CI', ''], ['New problem', 'b.ts']], '2026-12-20T00:00:00Z');
    const diff = compareScans(before, after);
    expect(diff).toMatchObject({ scoreBefore: 70, scoreAfter: 92, gradeBefore: 'C', gradeAfter: 'A', unchanged: 2, previousScannedAt: '2026-12-01T00:00:00Z' });
    expect(diff.newFindings.map((f) => f.title)).toEqual(['New problem']);
    expect(diff.fixedFindings.map((f) => f.title)).toEqual(['Old problem']);
  });

  it('leaves info-level notes out of the comparison', () => {
    const s = scan(80, [['x', 'a']]);
    (s.configHealth.issues[0] as { severity: string }).severity = 'info';
    expect(findingRefs(s)).toEqual([]);
  });
});
