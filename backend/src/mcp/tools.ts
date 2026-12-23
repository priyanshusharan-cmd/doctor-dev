import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { generateTestsForGaps } from '../analyzers/testGenerator';
import { findingKey } from '../services/compare';
import { runAnalysisPipeline } from '../services/pipeline';
import type { ToolHost, ToolResult } from './protocol';
import type { AnalysisResult, ConfigIssue, FindingRef, IssueSeverity, TestGap } from '../types';

// What a coding agent can ask Doctor Dev. Answers are short text a model can act on;
// finding ids stay the same between scans, so an agent can fix one and check that it is gone.

const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
const RANK: Record<IssueSeverity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
/** How long `explain_finding` and `suggest_tests` may reuse the last scan of a folder. */
const REUSE_MS = 5 * 60_000;

const scanArgs = z.object({
  path: z.string().max(1_000).optional(),
  min_severity: z.enum(SEVERITIES).optional().default('low'),
  file: z.string().max(1_000).optional(),
  limit: z.number().int().min(1).max(200).optional().default(25),
}).strict();
const reviewArgs = z.object({ path: z.string().max(1_000).optional(), since: z.string().min(1).max(200).optional().default('HEAD') }).strict();
const explainArgs = z.object({ id: z.string().min(4).max(64), path: z.string().max(1_000).optional() }).strict();
const suggestArgs = z.object({ file: z.string().min(1).max(1_000), path: z.string().max(1_000).optional() }).strict();

const PATH_PROPERTY = { type: 'string', description: 'Folder to analyze. Defaults to the folder the server was started in.' };

/** Short id of a finding, stable across scans. */
export const findingId = (key: string): string => createHash('sha256').update(key).digest('hex').slice(0, 8);
const issueId = (i: ConfigIssue): string => findingId(findingKey('issue', i.category, i.title, i.filePath));
const gapId = (g: TestGap): string => findingId(findingKey('gap', g.category, g.title, g.filePath));
const at = (file?: string, line?: number): string => (file ? ` — ${file}${line ? `:${line}` : ''}` : '');

interface Listed { id: string; severity: IssueSeverity; title: string; file?: string; line?: number }

function allFindings(r: AnalysisResult): Listed[] {
  return [
    ...r.configHealth.issues.filter((i) => i.severity !== 'info').map((i) => ({ id: issueId(i), severity: i.severity, title: i.title, file: i.filePath, line: i.line })),
    ...r.testGaps.map((g) => ({ id: gapId(g), severity: g.severity as IssueSeverity, title: g.title, file: g.filePath, line: g.lineStart })),
  ].sort((a, b) => RANK[b.severity] - RANK[a.severity]);
}
const fromRef = (f: FindingRef): Listed => ({ id: findingId(f.key), severity: f.severity, title: f.title, file: f.filePath, line: f.line });
const row = (f: Listed): string => `- [${f.id}] ${f.severity.toUpperCase()} ${f.title}${at(f.file, f.line)}`;

function parse<T>(schema: z.ZodType<T>, args: unknown): T {
  const parsed = schema.safeParse(args);
  if (!parsed.success) throw new Error(`Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; ')}`);
  return parsed.data;
}

function describeIssue(i: ConfigIssue): string {
  return [
    `${i.severity.toUpperCase()} ${i.title}${at(i.filePath, i.line)}`, '', i.description, '', `Fix: ${i.recommendedFix}`,
    ...(i.fix ? ['', `${i.fix.label}${i.fix.path ? ` (${i.fix.path})` : ''}:`, '```' + i.fix.language, i.fix.content, '```'] : []),
    ...(i.evidence.length > 0 ? ['', 'Evidence:', ...i.evidence.map((e) => `- ${e}`)] : []),
    ...(i.whyUncertain ? ['', `Could be wrong because: ${i.whyUncertain}`] : []),
  ].join('\n');
}

function describeGap(g: TestGap): string {
  return [
    `${g.severity.toUpperCase()} ${g.title}${at(g.filePath, g.lineStart)}`, '', g.description, `Why it matters: ${g.reason}`, '',
    'Tests to write:', ...g.recommendedTests.map((t) => `- ${t}`), '', 'Evidence:', ...g.evidence.map((e) => `- ${e}`),
    ...(g.whyUncertain ? ['', `Could be wrong because: ${g.whyUncertain}`] : []),
  ].join('\n');
}

/** The Doctor Dev tools, resolving relative paths against `cwd`. */
export function createToolHost(cwd: string): ToolHost {
  const recent = new Map<string, { at: number; result: AnalysisResult }>();

  const resolve = (input: string | undefined): string => {
    const dir = path.resolve(cwd, input ?? '.');
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Not a folder: ${input ?? dir}`);
    return fs.realpathSync(dir);
  };
  const scan = async (dir: string, since?: string): Promise<AnalysisResult> => {
    const result = await runAnalysisPipeline(dir, { analysisId: randomUUID(), generateTests: false, since });
    recent.set(dir, { at: Date.now(), result });
    return result;
  };
  const latest = async (dir: string): Promise<AnalysisResult> => {
    const known = recent.get(dir);
    return known && Date.now() - known.at < REUSE_MS ? known.result : scan(dir);
  };

  const handlers: Record<string, (args: unknown) => Promise<ToolResult>> = {
    async scan_repository(input) {
      const args = parse(scanArgs, input);
      const r = await scan(resolve(args.path));
      const s = r.healthScore;
      const matching = allFindings(r).filter((f) => RANK[f.severity] >= RANK[args.min_severity] && (!args.file || f.file === args.file.replace(/^\.\//, '')));
      const shown = matching.slice(0, args.limit);
      const testing = s.notScored?.includes('testing') ? 'n/a' : s.testing;
      return {
        text: [
          `${r.repositoryProfile.name}: grade ${s.grade}, ${s.overall}/100 (testing ${testing}, configuration ${s.configuration}, security ${s.security})`,
          ...(args.file ? [] : ['', 'Fix first:', ...r.priorityFindings.slice(0, 5).map((f) => `- ${f.title}. ${f.recommendation}`)]),
          '', `Findings${args.file ? ` in ${args.file}` : ''} (${shown.length} of ${matching.length}):`, ...(shown.length > 0 ? shown.map(row) : ['- none']),
          ...(r.warnings ?? []).map((w) => `Warning: ${w}`),
        ].join('\n'),
        structured: { score: s.overall, grade: s.grade, testing: s.notScored?.includes('testing') ? null : s.testing, configuration: s.configuration, security: s.security, total: matching.length, findings: shown },
      };
    },

    async review_changes(input) {
      const args = parse(reviewArgs, input);
      const r = await scan(resolve(args.path), args.since);
      const c = r.changes!;
      const findings = c.findings.map(fromRef).sort((a, b) => RANK[b.severity] - RANK[a.severity]);
      const text = c.filesChanged === 0 ? `Nothing changed since ${args.since}.` : [
        `${c.filesChanged} file(s) changed since ${args.since}, ${c.productionFiles} of them production code.`, '',
        c.untested.length === 0 ? 'Every changed production file is loaded by a test.' : `Changed without any test (${c.untested.length}):`,
        ...c.untested.map((f) => `- ${f.filePath}${f.symbols.length > 0 ? ` (changed: ${f.symbols.join(', ')})` : ''}`), '',
        findings.length === 0 ? 'No findings in the changed files.' : `Findings in the changed files (${findings.length}):`, ...findings.slice(0, 40).map(row),
      ].join('\n');
      return { text, structured: { since: args.since, filesChanged: c.filesChanged, untested: c.untested.map((f) => ({ file: f.filePath, changed: f.symbols })), findings } };
    },

    async explain_finding(input) {
      const args = parse(explainArgs, input);
      const r = await latest(resolve(args.path));
      const found = r.configHealth.issues.find((i) => issueId(i) === args.id);
      const gap = found ? undefined : r.testGaps.find((g) => gapId(g) === args.id);
      if (!found && !gap) throw new Error(`No finding with id ${args.id}. It may have been fixed; run scan_repository for the current list.`);
      return { text: found ? describeIssue(found) : describeGap(gap!) };
    },

    async suggest_tests(input) {
      const args = parse(suggestArgs, input);
      const r = await latest(resolve(args.path));
      const file = args.file.replace(/^\.\//, '');
      const mapping = r.testMappings.find((m) => m.sourceFile === file);
      if (!mapping) throw new Error(`${file} is not a production source file in this repository. Give its path relative to the repository root.`);
      const gaps = r.testGaps.filter((g) => g.filePath === file);
      const framework = r.repositoryProfile.testFrameworks[0] ?? 'unknown';
      const [test] = generateTestsForGaps(gaps, framework, r.repositoryProfile.testFiles);
      return {
        text: [
          `${file}: ${mapping.coverageStatus.replace(/_/g, ' ').toLowerCase()}. ${mapping.evidence[0]}.`,
          ...(mapping.relatedTests.length > 0 ? [`Existing tests: ${mapping.relatedTests.slice(0, 5).join(', ')}`] : []),
          ...(gaps.length === 0 ? ['No testing gaps found in this file.'] : ['', 'Cases to cover:', ...[...new Set(gaps.flatMap((g) => g.recommendedTests))].map((t) => `- ${t}`)]),
          ...(test ? ['', `Starting point for ${test.filePath}. Replace every todo with a real assertion:`, '```', test.content.trimEnd(), '```'] : []),
        ].join('\n'),
      };
    },
  };

  return {
    instructions: 'Doctor Dev finds what will break in a repository: code no test loads, API routes no test calls, and code, Docker, CI, and docs that contradict each other. '
      + 'Call review_changes before finishing a task to see whether the files you edited have tests. Call scan_repository for the whole picture, and explain_finding with an id for the evidence and the fix. Analysis is static and read-only.',
    tools: [
      {
        name: 'scan_repository', title: 'Scan a repository',
        description: 'Health score and prioritized findings for a repository: untested code and API routes, environment, Docker, CI, and dependency contradictions, and workflow security. Each finding has an id for explain_finding.',
        inputSchema: { type: 'object', additionalProperties: false, properties: {
          path: PATH_PROPERTY,
          min_severity: { type: 'string', enum: [...SEVERITIES], description: 'Leave out less severe findings. Default: low.' },
          file: { type: 'string', description: 'Only findings in this file, relative to the repository root.' },
          limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Most findings to list. Default: 25.' },
        } },
      },
      {
        name: 'review_changes', title: 'Review changed files',
        description: 'Which files changed since a git revision, including uncommitted and untracked ones, have no test evidence, and which findings are in them. Use it after editing code and before opening a pull request.',
        inputSchema: { type: 'object', additionalProperties: false, properties: { path: PATH_PROPERTY, since: { type: 'string', description: 'Branch, tag, or commit to compare with. Default: HEAD, which reviews uncommitted work. Use the base branch, such as main, to review a whole branch.' } } },
      },
      {
        name: 'explain_finding', title: 'Explain a finding',
        description: 'The evidence behind one finding, why it could be wrong, and how to fix it, with a ready-made snippet or command when there is one.',
        inputSchema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'string', description: 'Finding id from scan_repository or review_changes.' }, path: PATH_PROPERTY } },
      },
      {
        name: 'suggest_tests', title: 'Suggest tests for a file',
        description: 'Test evidence for one source file, the cases worth covering, and a test skeleton in the framework and folder this repository already uses. Writes nothing.',
        inputSchema: { type: 'object', additionalProperties: false, required: ['file'], properties: { file: { type: 'string', description: 'Source file, relative to the repository root.' }, path: PATH_PROPERTY } },
      },
    ],
    async call(name, args) {
      return handlers[name](args);
    },
  };
}
