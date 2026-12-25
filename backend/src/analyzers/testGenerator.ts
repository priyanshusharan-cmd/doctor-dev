import path from 'node:path';
import type { GeneratedTest, TestFramework, TestGap } from '../types';

// Starter tests for the top gaps. A skeleton must never look like coverage it is not: the
// only assertion it makes is that the real export exists, and every behaviour that still
// needs a test is a `todo` (or a skip) that the runner reports as unfinished.

/** Remove the final extension: "src/foo.service.ts" → "src/foo.service". */
const stripExtension = (filePath: string): string => filePath.replace(/\.[^./\\]+$/, '');
const JS_TEST_RE = /\.(test|spec)\.[mc]?[jt]sx?$/;
const pascal = (text: string): string => text.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
const snake = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 75);

type Layout = { style: 'adjacent' | 'folder' | 'mirror'; suffix: 'test' | 'spec'; root: string };

/** Where this repository keeps its JavaScript tests, judged from the ones closest to the target. */
function detectLayout(targetFile: string, testFiles: string[]): Layout {
  const top = targetFile.split('/')[0];
  const js = testFiles.filter((f) => JS_TEST_RE.test(f));
  const near = js.filter((f) => f.startsWith(`${top}/`));
  const pool = near.length > 0 ? near : js;
  const suffix = pool.filter((f) => f.includes('.spec.')).length > pool.length / 2 ? 'spec' : 'test';
  const votes = { adjacent: 0, folder: 0, mirror: 0 };
  let root = 'tests';
  for (const f of pool) {
    const mirrored = f.match(/^((?:.*\/)?(?:tests?|specs?|__tests__))\//);
    if (/(^|\/)src\/(?:.*\/)?__tests__\//.test(f)) votes.folder++;
    else if (mirrored) { votes.mirror++; root = mirrored[1]; }
    else votes.adjacent++;
  }
  if (pool.length === 0) return { style: 'adjacent', suffix, root };
  const style = (Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0]) as Layout['style'];
  return { style, suffix, root };
}

/** Path for a generated JavaScript test, following the repository's own convention. */
function jsTestPath(targetFile: string, testFiles: string[]): string {
  const { style, suffix, root } = detectLayout(targetFile, testFiles);
  const ext = path.posix.extname(targetFile);
  const base = `${path.posix.basename(stripExtension(targetFile))}.${suffix}${ext}`;
  const dir = path.posix.dirname(targetFile);
  if (style === 'folder') return path.posix.join(dir, '__tests__', base);
  if (style === 'mirror') {
    const owner = path.posix.dirname(root) === '.' ? '' : `${path.posix.dirname(root)}/`;
    const inside = dir.startsWith(owner) ? dir.slice(owner.length) : dir;
    return path.posix.join(root, inside.replace(/^src(?:\/|$)/, ''), base);
  }
  return path.posix.join(dir, base);
}

/** Import specifier from the generated test file to the file under test. */
function importPathFor(testFile: string, targetFile: string): string {
  const rel = path.posix.relative(path.posix.dirname(testFile), stripExtension(targetFile));
  const spec = rel.startsWith('.') ? rel : `./${rel}`;
  // Native ES modules need the extension; TypeScript and CommonJS resolve it
  return /\.mjs$/.test(targetFile) ? `${spec}.mjs` : spec;
}

/** The identifier to import for a symbol — `UserService.create` is imported as `UserService`. */
function importableName(symbolName: string | undefined): string | undefined {
  const head = symbolName?.split('.')[0];
  return head && /^[A-Za-z_$][\w$]*$/.test(head) ? head : undefined;
}

const namesIn = (gaps: TestGap[]): string[] => [...new Set(gaps.flatMap((g) => (g.symbolNames ?? [g.symbolName]).map(importableName)).filter((n): n is string => !!n))];
const titleOf = (gap: TestGap): string => gap.symbolName ?? gap.title.replace(/^[^:]+:\s*/, '');

function jsTest(targetFile: string, gaps: TestGap[], framework: TestFramework, testFiles: string[]): { filePath: string; content: string } {
  const filePath = jsTestPath(targetFile, testFiles);
  const names = namesIn(gaps);
  const usesAssert = framework === 'mocha' || framework === 'node-test';
  const header = framework === 'vitest' ? `import { describe, ${names.length > 0 ? 'expect, ' : ''}it } from 'vitest';`
    : framework === 'mocha' || framework === 'node-test'
      ? `import { describe, it } from '${framework === 'mocha' ? 'mocha' : 'node:test'}';${names.length > 0 ? "\nimport assert from 'node:assert/strict';" : ''}`
      : `import { describe, ${names.length > 0 ? 'expect, ' : ''}it } from '@jest/globals';`;
  // Mocha marks a test without a body as pending; the others have it.todo
  const todo = (t: string): string => (framework === 'mocha' ? `  it(${JSON.stringify(t)});` : `  it.todo(${JSON.stringify(t)});`);
  const blocks: string[] = [];
  if (names.length > 0) {
    const check = (n: string): string => (usesAssert ? `    assert.notEqual(${n}, undefined);` : `    expect(${n}).toBeDefined();`);
    blocks.push(`describe(${JSON.stringify(path.posix.basename(targetFile))}, () => {\n  it('exports what the application imports', () => {\n${names.map(check).join('\n')}\n  });\n});`);
  }
  for (const gap of gaps) blocks.push(`describe(${JSON.stringify(titleOf(gap))}, () => {\n${gap.recommendedTests.map(todo).join('\n')}\n});`);
  const importLine = names.length > 0
    ? `import { ${names.join(', ')} } from '${importPathFor(filePath, targetFile)}';`
    : `// Route handlers in ${targetFile} — exercise them through your HTTP test client (e.g. supertest).`;
  return { filePath, content: `${header}\n${importLine}\n\n${blocks.join('\n\n')}\n` };
}

function pythonTest(targetFile: string, gaps: TestGap[]): { filePath: string; content: string } {
  const dir = path.posix.dirname(targetFile);
  const module = stripExtension(targetFile).replace(/^src\//, '').replace(/\//g, '.');
  const names = namesIn(gaps);
  const cases = gaps.flatMap((g) => g.recommendedTests).map((t) => `@pytest.mark.skip(reason="TODO: ${t.replace(/"/g, "'")}")\ndef test_${snake(t)}():\n    ...`);
  const content = [
    'import pytest', '',
    names.length > 0 ? `from ${module} import ${names.join(', ')}` : `import ${module}`, '', '',
    ...(names.length > 0 ? [`def test_module_exposes_its_api():\n${names.map((n) => `    assert ${n} is not None`).join('\n')}`, '', ''] : []),
    [...new Set(cases)].join('\n\n\n'), '',
  ].join('\n');
  const sub = dir === '.' ? '' : `${dir.replace(/^src(?:\/|$)/, '')}/`;
  return { filePath: `tests/${sub}test_${path.posix.basename(stripExtension(targetFile))}.py`.replace(/\/\//g, '/'), content };
}

function goTest(targetFile: string, gaps: TestGap[]): { filePath: string; content: string } {
  const dir = path.posix.basename(path.posix.dirname(targetFile)).replace(/[^A-Za-z0-9_]/g, '');
  const funcs = gaps.map((g) => `func Test${pascal(titleOf(g)) || 'Behaviour'}(t *testing.T) {\n${g.recommendedTests
    .map((t) => `\tt.Run(${JSON.stringify(t)}, func(t *testing.T) { t.Skip("TODO") })`).join('\n')}\n}`);
  return { filePath: `${stripExtension(targetFile)}_test.go`, content: `package ${dir || 'main'}\n\nimport "testing"\n\n${[...new Set(funcs)].join('\n\n')}\n` };
}

function javaTest(targetFile: string, gaps: TestGap[]): { filePath: string; content: string } {
  const name = path.posix.basename(stripExtension(targetFile));
  const testFile = `${stripExtension(targetFile).replace(/(^|\/)src\/main\//, '$1src/test/')}Test.java`;
  const pkg = targetFile.match(/(?:^|\/)src\/main\/java\/(.+)\/[^/]+$/)?.[1].replace(/\//g, '.');
  const method = (t: string): string => { const p = pascal(t); return p[0].toLowerCase() + p.slice(1); };
  const cases = [...new Set(gaps.flatMap((g) => g.recommendedTests))].map((t) => `    @Test\n    @Disabled(${JSON.stringify(`TODO: ${t}`)})\n    void ${method(t)}() {\n    }`);
  return {
    filePath: testFile,
    content: `${pkg ? `package ${pkg};\n\n` : ''}import org.junit.jupiter.api.Disabled;\nimport org.junit.jupiter.api.Test;\n\nclass ${name}Test {\n${cases.join('\n\n')}\n}\n`,
  };
}

function rustTest(targetFile: string, gaps: TestGap[]): { filePath: string; content: string } {
  const cases = [...new Set(gaps.flatMap((g) => g.recommendedTests))].map((t) => `    #[test]\n    #[ignore = ${JSON.stringify(`TODO: ${t}`)}]\n    fn ${snake(t)}() {}`);
  return { filePath: targetFile, content: `// Append to ${targetFile}: Rust unit tests live next to the code they test.\n#[cfg(test)]\nmod tests {\n    #[allow(unused_imports)]\n    use super::*;\n\n${cases.join('\n\n')}\n}\n` };
}

/** A single-quoted PHP string: only the backslash and the quote are special in one. */
const phpString = (text: string): string => `'${text.replace(/[\\']/g, '\\$&')}'`;
const phpNamespace = (parts: string[]): string => parts.map(pascal).filter(Boolean).join('\\');

function phpTest(targetFile: string, gaps: TestGap[], framework: TestFramework): { filePath: string; content: string } {
  const name = path.posix.basename(stripExtension(targetFile));
  const folders = path.posix.dirname(targetFile).split('/').filter((d) => !/^(?:src|app|\.)$/.test(d));
  const filePath = path.posix.join('tests/Unit', ...folders, `${name}Test.php`);
  const cases = [...new Set(gaps.flatMap((g) => g.recommendedTests))];
  if (framework === 'pest') return { filePath, content: `<?php\n\n${cases.map((t) => `test(${phpString(t)})->todo();`).join('\n')}\n` };
  const methods = cases.map((t) => `    public function test_${snake(t)}(): void\n    {\n        $this->markTestIncomplete(${phpString(`TODO: ${t}`)});\n    }`);
  return { filePath, content: `<?php\n\nnamespace ${phpNamespace(['Tests', 'Unit', ...folders])};\n\nuse PHPUnit\\Framework\\TestCase;\n\nclass ${name}Test extends TestCase\n{\n${methods.join('\n\n')}\n}\n` };
}

function rubyTest(targetFile: string, gaps: TestGap[], framework: TestFramework): { filePath: string; content: string } {
  const inside = stripExtension(targetFile).replace(/^(?:app|lib)\//, '');
  const subject = importableName(gaps[0].symbolName?.replace(/::/g, '_')) ? gaps[0].symbolName!.split('.')[0] : pascal(path.posix.basename(inside));
  const cases = [...new Set(gaps.flatMap((g) => g.recommendedTests))];
  if (framework === 'minitest') {
    const tests = cases.map((t) => `  test ${JSON.stringify(t)} do\n    skip "TODO"\n  end`);
    return { filePath: `test/${inside}_test.rb`, content: `require "test_helper"\n\nclass ${subject}Test < ActiveSupport::TestCase\n${tests.join('\n\n')}\nend\n` };
  }
  // RSpec reports an example without a block as pending
  return { filePath: `spec/${inside}_spec.rb`, content: `require "spec_helper"\n\nRSpec.describe ${subject} do\n${cases.map((t) => `  it ${JSON.stringify(t)}`).join('\n')}\nend\n` };
}

/**
 * Generate one test skeleton file per target source file, covering every gap in it.
 * Never writes to disk and never overwrites existing tests.
 */
export function generateTestsForGaps(gaps: TestGap[], framework: TestFramework, testFiles: string[] = []): GeneratedTest[] {
  const byFile = new Map<string, TestGap[]>();
  for (const gap of gaps) byFile.set(gap.filePath, [...(byFile.get(gap.filePath) ?? []), gap]);

  const generated: GeneratedTest[] = [];
  for (const [targetFile, fileGaps] of byFile) {
    const ext = path.posix.extname(targetFile);
    const jsFramework: TestFramework = ['jest', 'vitest', 'mocha', 'node-test'].includes(framework) ? framework : 'vitest';
    const made = ext === '.py' ? { ...pythonTest(targetFile, fileGaps), framework: 'pytest' }
      : ext === '.go' ? { ...goTest(targetFile, fileGaps), framework: 'go-test' }
      : ext === '.java' ? { ...javaTest(targetFile, fileGaps), framework: 'junit' }
      : ext === '.rs' ? { ...rustTest(targetFile, fileGaps), framework: 'cargo-test' }
      : ext === '.php' ? { ...phpTest(targetFile, fileGaps, framework), framework: framework === 'pest' ? 'pest' : 'phpunit' }
      : ext === '.rb' ? { ...rubyTest(targetFile, fileGaps, framework), framework: framework === 'minitest' ? 'minitest' : 'rspec' }
      : /^\.[mc]?[jt]sx?$/.test(ext) ? { ...jsTest(targetFile, fileGaps, jsFramework, testFiles), framework: jsFramework }
      : null;
    if (!made) continue; // no template for this language
    generated.push({ gapId: fileGaps[0].id, targetFile, targetSymbol: fileGaps[0].symbolName, ...made });
  }
  return generated;
}

/** Generate a test file skeleton for a single gap. */
export function generateTestForGap(gap: TestGap, framework: TestFramework): GeneratedTest {
  return generateTestsForGaps([gap], framework)[0];
}
