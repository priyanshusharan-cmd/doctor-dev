import { Project } from 'ts-morph';
import { afterEach, describe, expect, it } from 'vitest';
import { cyclomaticComplexity } from './complexity';
import { parseGitLog } from './gitHistory';
import { analyzeKnowledge, findCoupling } from './teamHistory';
import { analyzeTestHygiene } from './testHygiene';
import { cleanupFixtures } from '../tests/fixtures';

afterEach(cleanupFixtures);

const R = '\x1e';
const F = '\x1f';
const commit = (hash: string, author: string, date: string, files: string[]): string => `${R}${hash}${F}${author}${F}${date}\n\n${files.join('\n')}\n`;

describe('cyclomatic complexity', () => {
  const fn = (code: string) => new Project({ useInMemoryFileSystem: true }).createSourceFile('a.ts', code).getFunctions()[0];

  it('counts branches and short-circuit operators, starting from 1', () => {
    expect(cyclomaticComplexity(fn('function a() { return 1; }'))).toBe(1);
    expect(cyclomaticComplexity(fn(`function b(x: number, y?: string) {
      if (x > 1 && x < 9) return 1;          // if + &&
      for (const i of [1]) { if (i) break; }  // for-of + if
      switch (x) { case 1: case 2: break; default: }  // 2 cases
      try { y ?? 'z'; } catch { }             // ?? + catch
      return x ? 1 : 2;                       // ternary
    }`))).toBe(10);
  });

  it('does not charge a function for the callbacks inside it', () => {
    expect(cyclomaticComplexity(fn('function c(xs: number[]) { return xs.map((x) => (x > 1 ? x : 0)); }'))).toBe(1);
  });
});

describe('knowledge risk (bus factor)', () => {
  it('counts the authors who must leave before most files lose their main author', () => {
    const history = parseGitLog([
      commit('1', 'Ada', '2026-01-03', ['a.ts', 'b.ts', 'c.ts']),
      commit('2', 'Ada', '2026-01-02', ['a.ts', 'b.ts']),
      commit('3', 'Ada', '2026-01-02', ['a.ts']),
      commit('4', 'Grace', '2026-01-01', ['d.ts']),
      commit('5', 'Linus', '2026-01-01', ['e.ts']),
    ].join(''));
    const k = analyzeKnowledge(history, ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']);
    // Ada is the main author of 3 of 5 files: losing Ada alone orphans 60%
    expect(k).toMatchObject({ busFactor: 1, authors: 3, filesAnalyzed: 5 });
    expect(k?.soloHotFiles).toEqual([{ filePath: 'a.ts', commits: 3 }]);
    expect(JSON.stringify(k)).not.toMatch(/Ada|Grace|Linus/);
  });

  it('rises when knowledge is shared', () => {
    const history = parseGitLog([
      commit('1', 'Ada', '2026-01-02', ['a.ts', 'b.ts', 'c.ts', 'd.ts']),
      commit('2', 'Grace', '2026-01-01', ['a.ts', 'b.ts', 'c.ts', 'd.ts']),
    ].join(''));
    expect(analyzeKnowledge(history, ['a.ts', 'b.ts', 'c.ts', 'd.ts'])?.busFactor).toBe(2);
  });
});

describe('change coupling', () => {
  const history = parseGitLog([
    ...[1, 2, 3, 4].map((n) => commit(`c${n}`, 'Ada', `2026-01-0${n}`, ['src/api.ts', 'src/client.ts', 'README.md'])),
    commit('c5', 'Ada', '2026-01-05', ['src/api.ts']),
    commit('c6', 'Ada', '2026-01-06', Array.from({ length: 40 }, (_, i) => `src/bulk${i}.ts`).concat('src/api.ts', 'src/client.ts')),
  ].join(''));
  const files = new Set(['src/api.ts', 'src/client.ts']);

  it('finds files that change together and flags couplings no import explains', () => {
    const [pair] = findCoupling(history, files, () => false);
    // The 42-file bulk commit is skipped; 4 shared commits over an average of (6 + 5) / 2
    expect(pair).toMatchObject({ a: 'src/api.ts', b: 'src/client.ts', together: 4, hidden: true });
    expect(pair.degree).toBeCloseTo(0.73, 2);
  });

  it('marks a coupling explained by an import as visible, and drops weak ones', () => {
    expect(findCoupling(history, files, (from, to) => from === 'src/client.ts' && to === 'src/api.ts')[0].hidden).toBe(false);
    expect(findCoupling(history, files, () => false, { minTogether: 5 })).toEqual([]);
  });
});

describe('test hygiene', () => {
  const files: Record<string, string> = {
    'a.test.ts': "describe.only('suite', () => {\n  it('x', () => {});\n  it.skip('y', () => {});\n});\nxit('z', () => {});\n",
    'b.test.ts': "it('ok', () => {});\nconst fixture = \"it.only('in a string')\";\n// it.only('in a comment')\n",
    'test_c.py': '@pytest.mark.skip(reason="slow")\ndef test_slow():\n    pass\n\n@pytest.mark.skipif(True, reason="x")\ndef test_cond():\n    pass\n',
  };
  const { report, issues } = analyzeTestHygiene(Object.keys(files), (f) => files[f] ?? null);

  it('finds focused and skipped tests in code, not in strings, comments, or conditional skips', () => {
    expect(report.focused).toEqual([{ file: 'a.test.ts', line: 1 }]);
    expect(report.skipped).toBe(3);
    expect(report.skippedFiles).toEqual(['a.test.ts', 'test_c.py']);
  });

  it('reports a focused test as high severity in the tests category', () => {
    expect(issues.map((i) => [i.severity, i.category, i.title])).toEqual([
      ['high', 'tests', 'Focused test committed in a.test.ts'],
      ['low', 'tests', '3 skipped test(s) across 2 file(s)'],
    ]);
  });
});
