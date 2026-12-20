import { isCodeAt, lineBefore, lineNumberAt } from '../utils/code';
import { issue } from './issue';
import type { ConfigIssue } from '../types';

// Tests that are present but do not run: a committed `.only` silently disables the rest of
// the suite (Mocha) or file (Jest/Vitest), and skipped tests quietly rot. After
// eslint-plugin-no-only-tests and Mocha's --forbid-only.

const FOCUSED_RE = /\b(?:describe|it|test|context|suite|specify|fixture)\.only\s*\(|(?:^|[\s;(])(?:fdescribe|fit)\s*\(/g;
const SKIPPED_RE = /\b(?:describe|it|test|context|suite|specify)\.skip\s*\(|(?:^|[\s;(])(?:xdescribe|xit|xtest|xcontext)\s*\(|@pytest\.mark\.skip\b(?!if)|@unittest\.skip\s*\(/g;

export interface TestHygieneReport {
  focused: Array<{ file: string; line: number }>;
  skipped: number;
  skippedFiles: string[];
}

/** Find focused (`.only`) and skipped tests in real code, ignoring strings and comments. */
export function analyzeTestHygiene(testFiles: string[], read: (rel: string) => string | null): { report: TestHygieneReport; issues: ConfigIssue[] } {
  const report: TestHygieneReport = { focused: [], skipped: 0, skippedFiles: [] };
  for (const file of testFiles) {
    const text = read(file);
    if (!text || (!text.includes('only') && !text.includes('skip') && !/\b[fx](?:it|describe|test)\b/.test(text))) continue;
    let skippedHere = 0;
    for (const m of text.matchAll(FOCUSED_RE)) {
      const at = m.index ?? 0;
      if (isCodeAt(lineBefore(text, at))) report.focused.push({ file, line: lineNumberAt(text, at) });
    }
    for (const m of text.matchAll(SKIPPED_RE)) {
      if (isCodeAt(lineBefore(text, m.index ?? 0))) skippedHere++;
    }
    if (skippedHere > 0) {
      report.skipped += skippedHere;
      report.skippedFiles.push(file);
    }
  }

  const issues: ConfigIssue[] = [];
  const byFile = new Map<string, number[]>();
  for (const f of report.focused) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f.line]);
  for (const [file, lines] of [...byFile].slice(0, 5)) {
    issues.push(issue(
      'high', 0.9, 'tests',
      `Focused test committed in ${file}`,
      `\`${file}\` marks ${lines.length} test(s) with \`.only\`. Every other test in the file is skipped (in Mocha, every other test in the run), so CI can pass while most of the suite never ran. Vitest also refuses to run \`.only\` in CI.`,
      'Remove `.only` before committing, and turn on `forbidOnly` (Mocha), `allowOnly: false` (Vitest), or the `jest/no-focused-tests` lint rule to stop it recurring.',
      { filePath: file, line: lines[0], evidence: lines.map((l) => `${file}:${l} uses .only`) },
    ));
  }
  if (report.skipped > 0) {
    issues.push(issue(
      'low', 0.7, 'tests',
      `${report.skipped} skipped test(s) across ${report.skippedFiles.length} file(s)`,
      'Skipped tests look like coverage in the file list but check nothing, and the code they cover drifts until they can no longer be turned back on.',
      'Fix and re-enable each skipped test, or delete it and track the gap in an issue.',
      { filePath: report.skippedFiles[0], affectedFiles: report.skippedFiles.slice(0, 10), evidence: report.skippedFiles.slice(0, 8).map((f) => `${f} skips tests`),
        whyUncertain: 'Some skips are deliberate (platform-specific or slow tests run elsewhere).' },
    ));
  }
  return { report, issues };
}
