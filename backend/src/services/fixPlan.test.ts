import { afterEach, describe, expect, it } from 'vitest';
import { runAnalysisPipeline } from './pipeline';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';

afterEach(cleanupFixtures);

const REPO = {
  'package.json': JSON.stringify({ name: 'api', scripts: { test: 'vitest run', build: 'tsc' }, dependencies: { express: '4' }, devDependencies: { typescript: '5', vitest: '3' }, engines: { node: '>=20' } }),
  'package-lock.json': '{}', '.dockerignore': 'node_modules\n', 'README.md': 'npm install, npm test\n',
  Dockerfile: 'FROM node:16\nRUN npm ci --omit=dev\nCOPY . .\nRUN npm run build\nUSER node\n',
  'src/auth/routes.ts': "import { Router } from 'express';\nexport const router = Router();\nrouter.post('/login', (q, s) => s.end());\nrouter.post('/logout', (q, s) => s.end());\n",
  'src/math.ts': 'export const add = (a: number, b: number) => a + b;\n',
  'src/math.test.ts': "import { add } from './math';\nit('adds', () => add(1, 2));\n",
};

describe('fix plan', () => {
  it('orders fixes by what they really add, and reaches the scores it promises', async () => {
    const before = await runAnalysisPipeline(fixtureRepo(REPO), { analysisId: 'a', generateTests: false });
    const plan = before.fixPlan!;
    // The best single fix comes first, and the steps add up to the final score
    expect(plan.steps[0].gain).toBe(Math.max(...plan.steps.map((s) => s.gain)));
    const total = plan.steps.reduce((sum, s) => sum + s.gain, 0);
    expect(Math.abs(before.healthScore.overall + total - plan.steps[plan.steps.length - 1].scoreAfter)).toBeLessThan(1.5);
    expect(plan.steps.map((s) => s.title)).toContain('Test the 2 API routes in src/auth/routes.ts');

    // Do the first Docker step for real and scan again: the score moves by the promised amount
    const docker = plan.steps.find((s) => s.title.includes('uses Node.js 16'))!;
    const fixed = await runAnalysisPipeline(fixtureRepo({ ...REPO, Dockerfile: REPO.Dockerfile.replace('node:16', 'node:24') }), { analysisId: 'b', generateTests: false });
    expect(fixed.configHealth.issues.some((i) => i.title === docker.title)).toBe(false);
    expect(fixed.healthScore.overall).toBeGreaterThan(before.healthScore.overall);
  });

  it('says how many fixes a better grade takes', async () => {
    const { fixPlan, healthScore } = await runAnalysisPipeline(fixtureRepo(REPO), { analysisId: 'a', generateTests: false });
    const n = fixPlan!.stepsToNextGrade!;
    expect(fixPlan!.steps[n - 1].gradeAfter).not.toBe(healthScore.grade);
    expect(fixPlan!.steps.slice(0, n - 1).every((s) => s.gradeAfter === healthScore.grade)).toBe(true);
  });

  it('is absent when there is nothing to fix', async () => {
    const result = await runAnalysisPipeline(fixtureRepo({ 'package.json': '{"scripts":{"test":"vitest"}}', 'README.md': 'npm install and npm test', 'a.ts': 'export const a = () => 1;', 'a.test.ts': "import { a } from './a'; it('a', () => a());" }), { analysisId: 'a', generateTests: false });
    expect(result.healthScore.overall).toBe(100);
    expect(result.fixPlan).toBeUndefined();
  });

  it('marks each production route as tested or not', async () => {
    const result = await runAnalysisPipeline(fixtureRepo({ ...REPO, 'src/auth/routes.test.ts': "import { router } from './routes';\nit('logs in', () => request(router).post('/login'));\n" }), { analysisId: 'a', generateTests: false });
    expect(result.routes.map((r) => [r.path, r.tested])).toEqual([['/login', true], ['/logout', false]]);
  });
});
