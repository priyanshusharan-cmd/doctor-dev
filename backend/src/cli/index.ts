#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runAnalysisPipeline } from '../services/pipeline';
import { cleanupClone, cloneGitHubRepo, isGitHubUrl } from '../services/githubService';
import { toSarif } from '../services/sarif';
import { toBadgeSvg, toShieldsEndpoint } from '../services/badge';
import { toMarkdown } from '../services/markdown';
import { serializeResult } from '../services/serialize';
import { compareScans } from '../services/compare';
import { loadConfig } from '../services/config';
import { serveMcp } from '../mcp/server';
import { VERSION } from '../version';
import { USAGE, parseArgs, type CliOptions } from './args';
import { evaluateGates } from './gates';
import { annotations } from './github';
import { createStyle, renderPretty } from './render';
import type { AnalysisResult } from '../types';

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, content);
}

/** Resolve the target to a local folder, cloning GitHub repositories into a temp dir. */
async function resolveTarget(target: string, cwd: string, progress: (msg: string) => void): Promise<{ dir: string; clone?: string }> {
  const local = path.resolve(cwd, target);
  if (fs.existsSync(local)) {
    if (!fs.statSync(local).isDirectory()) throw new Error(`Not a directory: ${target}`);
    return { dir: fs.realpathSync(local) };
  }
  if (isGitHubUrl(target)) {
    progress(`Cloning ${target}…`);
    const clone = await cloneGitHubRepo(target);
    return { dir: clone, clone };
  }
  throw new Error(`No such folder, and not a GitHub repository: ${target}`);
}

/** A previous `--json` result, validated just enough to compare against. */
function readBaseline(file: string): AnalysisResult {
  if (!fs.existsSync(file)) throw new Error(`Baseline not found: ${file}`);
  let data: unknown;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(`Baseline is not valid JSON: ${file}`); }
  const r = data as Partial<AnalysisResult>;
  if (!r?.healthScore || !r.configHealth || !Array.isArray(r.testGaps)) throw new Error(`Baseline is not a Doctor Dev --json result: ${file}`);
  return r as AnalysisResult;
}

/** Write every requested output; returns what to print on stdout. */
function emit(result: AnalysisResult, opts: CliOptions, rendered: () => string): string {
  if (opts.json) write(opts.json, `${JSON.stringify(serializeResult(result), null, 2)}\n`);
  if (opts.sarif) write(opts.sarif, `${JSON.stringify(toSarif(result), null, 2)}\n`);
  if (opts.markdown) write(opts.markdown, toMarkdown(result));
  if (opts.badge) {
    write(opts.badge, opts.badge.toLowerCase().endsWith('.svg')
      ? toBadgeSvg(result.healthScore)
      : `${JSON.stringify(toShieldsEndpoint(result.healthScore), null, 2)}\n`);
  }
  switch (opts.format) {
    case 'json': return `${JSON.stringify(serializeResult(result), null, 2)}\n`;
    case 'sarif': return `${JSON.stringify(toSarif(result), null, 2)}\n`;
    case 'markdown': return toMarkdown(result);
    case 'pretty': return `${rendered()}\n`;
  }
}

/** Run the CLI. Returns the process exit code. */
export async function main(argv: string[], env: NodeJS.ProcessEnv = process.env): Promise<number> {
  // `./mcp` still scans a folder of that name
  if (argv[0] === 'mcp' && argv.length === 1) {
    await serveMcp(env.INIT_CWD ?? process.cwd());
    return 0;
  }
  let opts: CliOptions;
  try {
    opts = parseArgs(argv, env, Boolean(process.stdout.isTTY));
  } catch (err: unknown) {
    process.stderr.write(`doctor-dev: ${err instanceof Error ? err.message : String(err)}\n\n${USAGE}\n`);
    return 2;
  }
  if (opts.help) { process.stdout.write(`${USAGE}\n`); return 0; }
  if (opts.version) { process.stdout.write(`${VERSION}\n`); return 0; }

  const st = createStyle(opts.color);
  const interactive = Boolean(process.stderr.isTTY) && !opts.quiet;
  const progress = (msg: string): void => {
    if (interactive) process.stderr.write(`\r\x1b[2K${st.cyan('●')} ${msg}`);
  };

  const started = Date.now();
  let clone: string | undefined;
  try {
    // `npm run scan` runs inside backend/; INIT_CWD is where the user typed the command.
    const target = await resolveTarget(opts.target, env.INIT_CWD ?? process.cwd(), progress);
    clone = target.clone;
    // .doctordev.json supplies defaults; flags on the command line win
    let config: ReturnType<typeof loadConfig> = null;
    try { config = loadConfig(target.dir); } catch { /* the pipeline reports an invalid config as a warning */ }
    opts.failUnder ??= config?.config.failUnder;
    opts.failOn ??= config?.config.failOn;
    const baseline = opts.baseline ? readBaseline(path.resolve(env.INIT_CWD ?? process.cwd(), opts.baseline)) : undefined;

    const result = await runAnalysisPipeline(target.dir, {
      analysisId: randomUUID(),
      generateTests: opts.generateTests,
      checkVulnerabilities: opts.vulns || undefined,
      isRemote: Boolean(clone),
      since: opts.since,
      onStatus: (_status, label) => progress(`${label}…`),
    });
    if (baseline) result.comparison = compareScans(baseline, result);
    if (interactive) process.stderr.write('\r\x1b[2K');
    // A clone's temp folder name is not useful in reports
    if (clone) result.repositoryProfile.name = opts.target.replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/\.git$/, '');

    const gates = evaluateGates(result, opts);
    const stdout = emit(result, opts, () => renderPretty(result, st, { maxItems: opts.maxItems, gates, elapsedMs: Date.now() - started }));
    process.stdout.write(stdout);

    if (env.GITHUB_ACTIONS === 'true') {
      // The runner reads annotations from both streams; `--format json` must leave only JSON on stdout
      const stream = opts.format === 'pretty' ? process.stdout : process.stderr;
      for (const line of annotations(result)) stream.write(`${line}\n`);
      if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${toMarkdown(result)}\n`);
      if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `score=${result.healthScore.overall}\ngrade=${result.healthScore.grade}\n`);
    }
    if (opts.format !== 'pretty') for (const f of gates.failures) process.stderr.write(`doctor-dev: ${f}\n`);
    return gates.passed ? 0 : 1;
  } catch (err: unknown) {
    if (interactive) process.stderr.write('\r\x1b[2K');
    process.stderr.write(`${st.red('doctor-dev:')} ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  } finally {
    if (clone) cleanupClone(clone);
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
