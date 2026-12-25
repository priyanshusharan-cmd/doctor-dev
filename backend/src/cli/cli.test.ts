import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parseArgs } from './args';
import { evaluateGates } from './gates';
import { annotations } from './github';
import { createStyle, renderPretty } from './render';
import { main } from './index';
import { runAnalysisPipeline } from '../services/pipeline';
import { toSarif } from '../services/sarif';
import { toBadgeSvg, toShieldsEndpoint } from '../services/badge';
import { toMarkdown } from '../services/markdown';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';
import type { AnalysisResult } from '../types';

const DEMO_FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'demo-api', private: true, dependencies: { express: '^4' }, devDependencies: { vitest: '^3' }, scripts: { test: 'vitest run' } }),
  'src/auth.ts': "import express from 'express';\nimport jwt from 'jsonwebtoken';\nexport function login(user: string) { return jwt.sign({ user }, 'k'); }\n",
  'src/math.ts': 'export function add(a: number, b: number) { return a + b; }\n',
  'src/math.test.ts': "import { add } from './math';\nimport { it, expect } from 'vitest';\nit('adds', () => expect(add(1, 2)).toBe(3));\n",
  '.github/workflows/ci.yml': 'on: push\njobs:\n  t:\n    steps:\n      - run: echo "${{ github.event.head_commit.message }}"\n      - run: npm test\n',
};

let result: AnalysisResult;

beforeAll(async () => {
  result = await runAnalysisPipeline(fixtureRepo(DEMO_FILES, 'dd-cli-shared-'), { analysisId: 'test', generateTests: false });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('argument parsing', () => {
  it('reads the target, outputs, and gates', () => {
    expect(parseArgs(['repo', '--sarif', 'out.sarif', '--fail-under=80', '--fail-on', 'high', '--format', 'json', '--badge', 'b.svg'])).toMatchObject({
      target: 'repo', sarif: 'out.sarif', failUnder: 80, failOn: 'high', format: 'json', badge: 'b.svg',
    });
    expect(parseArgs([]).target).toBe('.');
  });

  it('rejects bad input with a clear message', () => {
    expect(() => parseArgs(['--fail-under', '120'])).toThrow('0 to 100');
    expect(() => parseArgs(['--fail-on', 'severe'])).toThrow('critical, high, medium, low');
    expect(() => parseArgs(['--sarif'])).toThrow('--sarif needs a value');
    expect(() => parseArgs(['--badge', 'b.png'])).toThrow('.svg or .json');
    expect(() => parseArgs(['--bogus'])).toThrow('Unknown option: --bogus');
    expect(() => parseArgs(['a', 'b'])).toThrow('Expected one repository');
    expect(() => parseArgs(['--new-only'])).toThrow('--new-only needs --baseline');
  });

  it('turns colour on only for terminals without NO_COLOR', () => {
    expect(parseArgs([], {}, true).color).toBe(true);
    expect(parseArgs([], { NO_COLOR: '1' }, true).color).toBe(false);
    expect(parseArgs([], {}, false).color).toBe(false);
  });
});

describe('analysis of a small service', () => {
  it('finds the undeclared import and the script injection', () => {
    const titles = result.configHealth.issues.map((i) => i.title);
    expect(titles).toContain('`jsonwebtoken` is imported but not declared in package.json');
    expect(titles.some((t) => t.startsWith('Script injection'))).toBe(true);
    expect(result.dependencyReport?.unlisted.map((p) => p.name)).toEqual(['jsonwebtoken']);
    expect(result.workflowReport?.workflows).toEqual(['.github/workflows/ci.yml']);
  });

  it('evaluates quality gates', () => {
    expect(evaluateGates(result, { failUnder: 0 }).passed).toBe(true);
    expect(evaluateGates(result, { failUnder: 100 })).toMatchObject({ passed: false });
    expect(evaluateGates(result, { failOn: 'high' }).failures[0]).toMatch(/finding\(s\) at or above --fail-on high/);
    expect(evaluateGates(result, {})).toEqual({ passed: true, failures: [], passes: [] });
  });

  it('writes valid SARIF 2.1.0 with locations and security severities', () => {
    const sarif = toSarif(result) as { version: string; runs: Array<{ tool: { driver: { rules: Array<{ id: string; properties: Record<string, unknown> }> } }; results: Array<{ ruleId: string; level: string; locations: unknown[] }> }> };
    expect(sarif.version).toBe('2.1.0');
    const run = sarif.runs[0];
    expect(run.results.length).toBe(result.configHealth.issues.length + result.testGaps.length);
    const injection = run.results.find((r) => r.ruleId === 'doctor-dev/security');
    expect(injection).toMatchObject({ level: 'error' });
    expect(injection?.locations).toHaveLength(1);
    expect(run.tool.driver.rules.find((r) => r.id === 'doctor-dev/security')?.properties['security-severity']).toBe('7.5');
    for (const r of run.results) expect(run.tool.driver.rules.some((rule) => rule.id === r.ruleId)).toBe(true);
  });

  it('renders badges, Markdown, terminal output, and GitHub annotations', () => {
    const score = { grade: 'B' as const, overall: 84 };
    expect(toShieldsEndpoint(score)).toMatchObject({ schemaVersion: 1, message: 'B · 84', color: 'green' });
    expect(toBadgeSvg(score)).toMatch(/^<svg[^>]+aria-label="doctor dev: B · 84"/);

    expect(toMarkdown(result)).toContain(`## 🩺 Doctor Dev — demo-api: **${result.healthScore.grade}**`);
    const plain = renderPretty(result, createStyle(false), { maxItems: 3 });
    expect(plain).toContain('Health');
    expect(plain).not.toContain('\x1b[');

    const lines = annotations(result);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => /^::(error|warning) /.test(l))).toBe(true);
    expect(lines.some((l) => l.includes('file=.github/workflows/ci.yml,line=5'))).toBe(true);
    // Newlines and commas in messages and properties are escaped, so one finding is one line
    expect(lines.every((l) => !l.includes('\n'))).toBe(true);
  });
});

describe('main', () => {
  afterEach(cleanupFixtures);

  it('scans a folder, writes the requested files, and exits 1 when a gate fails', async () => {
    const repo = fixtureRepo(DEMO_FILES, 'dd-cli-');
    const out = fixtureRepo({}, 'dd-cli-out-');
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    const code = await main([repo, '--format', 'json', '--quiet', '--sarif', path.join(out, 'r.sarif'), '--badge', path.join(out, 'b.json'), '--fail-under', '100'], {});

    expect(code).toBe(1);
    const printed = JSON.parse(stdout.mock.calls.map((c) => String(c[0])).join('')) as AnalysisResult;
    expect(printed.repositoryProfile.name).toBe('demo-api');
    expect(Array.isArray(printed.testProfile.coveredFiles)).toBe(true);
    expect(JSON.parse(readFileSync(path.join(out, 'r.sarif'), 'utf8')).version).toBe('2.1.0');
    expect(JSON.parse(readFileSync(path.join(out, 'b.json'), 'utf8')).schemaVersion).toBe(1);
  });

  it('writes the GitHub job summary and outputs inside Actions', async () => {
    const repo = fixtureRepo(DEMO_FILES, 'dd-cli-');
    const out = fixtureRepo({ 'summary.md': '', 'output.txt': '' }, 'dd-cli-gh-');
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    const code = await main([repo, '--quiet'], {
      GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: path.join(out, 'summary.md'), GITHUB_OUTPUT: path.join(out, 'output.txt'),
    });
    expect(code).toBe(0);
    expect(readFileSync(path.join(out, 'summary.md'), 'utf8')).toContain('## 🩺 Doctor Dev');
    expect(readFileSync(path.join(out, 'output.txt'), 'utf8')).toMatch(/^score=\d+\ngrade=[A-F]\n$/);
  });

  it('keeps stdout machine-readable inside Actions, and still annotates', async () => {
    const repo = fixtureRepo(DEMO_FILES, 'dd-cli-');
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const text = (spy: typeof stdout): string => spy.mock.calls.map((c) => String(c[0])).join('');
    for (const format of ['json', 'sarif']) {
      stdout.mockClear();
      stderr.mockClear();
      expect(await main([repo, '--quiet', '--format', format], { GITHUB_ACTIONS: 'true' })).toBe(0);
      expect(() => JSON.parse(text(stdout)) as unknown).not.toThrow();
      expect(text(stderr)).toMatch(/^::(?:error|warning|notice) /m);
    }
    stdout.mockClear();
    expect(await main([repo, '--quiet'], { GITHUB_ACTIONS: 'true' })).toBe(0);
    expect(text(stdout)).toMatch(/^::(?:error|warning|notice) /m);
  });

  it('compares with a baseline and gates on new findings only', async () => {
    const repo = fixtureRepo(DEMO_FILES, 'dd-cli-');
    const out = fixtureRepo({}, 'dd-cli-base-');
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    // A baseline identical to the current state: nothing is new, so --fail-on high passes with --new-only
    expect(await main([repo, '--quiet', '--format', 'json', '--json', path.join(out, 'base.json')], {})).toBe(0);
    stdout.mockClear();
    expect(await main([repo, '--quiet', '--format', 'json', '--baseline', path.join(out, 'base.json'), '--new-only', '--fail-on', 'high'], {})).toBe(0);
    const compared = JSON.parse(stdout.mock.calls.map((c) => String(c[0])).join('')) as AnalysisResult;
    expect(compared.comparison).toMatchObject({ newFindings: [], fixedFindings: [] });
    // Without --new-only the existing high findings still fail the gate
    expect(await main([repo, '--quiet', '--format', 'json', '--fail-on', 'high'], {})).toBe(1);
  });

  it('takes gate defaults from .doctordev.json, with flags winning', async () => {
    const repo = fixtureRepo({ ...DEMO_FILES, '.doctordev.json': '{"failUnder": 100}' }, 'dd-cli-cfg-');
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    expect(await main([repo, '--quiet'], {})).toBe(1);
    expect(await main([repo, '--quiet', '--fail-under', '0'], {})).toBe(0);
  });

  it('exits 2 for a missing folder and for bad arguments', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    expect(await main(['./definitely/not/here/x', '--quiet'], {})).toBe(2);
    expect(await main(['--fail-under', 'abc'], {})).toBe(2);
    expect(stderr.mock.calls.map((c) => String(c[0])).join('')).toContain('No such folder');
  });
});
