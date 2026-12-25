import path from 'node:path';
import { repoGlob } from '../utils/repoFiles';
import { parseJsonSafe, readFileSafe } from '../utils/security';
import { findInstructionDocs } from './instructionDocs';
import { issue } from './issue';
import type { ConfigIssue } from '../types';

// A renamed script breaks everything that still calls it by the old name: the README a new
// contributor follows, the CI job, the Docker build. Every `npm run x` and `make x` written
// down anywhere is checked against the scripts and targets that exist.

const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/vendor/**', '**/{fixtures,__fixtures__,examples,templates}/**'];
// A flag's value never starts with `-`; without that rule `-w -w -w …` has exponentially many readings
const VALUE_FLAG = '(?:--(?:workspace|filter|prefix|dir|cwd)|-[wFC])\\s+[^\\s-]\\S*';
const RUN_RE = new RegExp(`\\b(?:npm|pnpm|yarn|bun)\\s+(?:(?:${VALUE_FLAG}|--?[\\w-]+(?:=\\S+)?)\\s+)*run(?:-script)?\\s+(?:(?:${VALUE_FLAG}|--?[\\w-]+(?:=\\S+)?)\\s+)*([A-Za-z][\\w:.-]*)([^\\n\`]*)`, 'g');
const MAKE_RE = /(?:^|[\n`$;&|]|\brun:)[ \t]*make[ \t]+([a-z][\w-]*)(?=[\s`;&|]|$)/g;

/** Setting up a new project: the commands that follow belong to that project, not to this one. */
const SCAFFOLD_RE = /\b(?:npm\s+(?:init|create)\s+[\w@-]|(?:yarn|pnpm|bun)\s+create\s|npx\s+(?:\S+\s+)?\S*(?:create-|\binit\b|\bgenerate\b)|composer\s+create-project|rails\s+new\s|(?:fastify|nest|ng|vue)\s+(?:new|generate|create)\s)/;
/** Commands of packages that are named differently. */
const BIN_PACKAGES: Record<string, string[]> = { tsc: ['typescript'], playwright: ['@playwright/test', 'playwright'], biome: ['@biomejs/biome'], ng: ['@angular/cli'], nest: ['@nestjs/cli'] };

interface Call { kind: 'script' | 'target'; name: string; file: string; line: number; tool: string }

/** Only what a document presents as a command: fenced code and inline code. */
function commandText(markdown: string): string {
  let fenced = false;
  return markdown.split('\n').map((l) => {
    if (/^\s*(?:```|~~~)/.test(l)) { fenced = !fenced; return ''; }
    if (fenced) return l.replace(/^\s*#.*$/, '');
    return [...l.matchAll(/`([^`]+)`/g)].map((m) => `\`${m[1]}\``).join(' ');
  }).join('\n');
}

function callsIn(file: string, text: string): Call[] {
  const at = (index: number): number => text.slice(0, index).split('\n').length;
  const calls: Call[] = [];
  for (const m of text.matchAll(RUN_RE)) {
    // `--if-present` tolerates a missing script; `bun run file.ts` runs a file
    if (/--if-present/.test(`${m[0]}`) || /\.(?:[mc]?[jt]sx?|sh|py)$/.test(m[1]) || /^\s*\$\{?\{/.test(m[2])) continue;
    calls.push({ kind: 'script', name: m[1].replace(/[.:-]+$/, ''), file, line: at(m.index ?? 0), tool: m[0].match(/^\w+/)?.[0] ?? 'npm' });
  }
  for (const m of text.matchAll(MAKE_RE)) calls.push({ kind: 'target', name: m[1], file, line: at((m.index ?? 0) + (m[0].startsWith('\n') ? 1 : 0)), tool: 'make' });
  return calls;
}

/** Closest existing name, for "did you mean". */
function closest(name: string, known: Iterable<string>): string | undefined {
  const distance = (a: string, b: string): number => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  const head = name.split(':')[0];
  return [...known]
    .map((k) => ({ k, d: k === head || k.startsWith(`${head}:`) ? 1 : distance(name, k) }))
    .filter(({ d }) => d <= Math.max(2, Math.floor(name.length / 3)))
    .sort((a, b) => a.d - b.d || a.k.length - b.k.length)[0]?.k;
}

/** Find scripts and make targets that documentation, CI, and Docker call but nothing defines. */
export async function analyzeDocumentedCommands(repoPath: string, context: { isService?: boolean } = {}): Promise<ConfigIssue[]> {
  const read = (rel: string): string => readFileSafe(path.join(repoPath, rel), 1_000_000) ?? '';
  const [manifests, makefiles, guides, instructions, automation] = await Promise.all([
    repoGlob(['package.json', '**/package.json'], { cwd: repoPath, deep: 6, ignore: IGNORE.slice(0, 5) }),
    repoGlob(['Makefile', 'makefile', 'GNUmakefile', '**/Makefile', '**/*.mk'], { cwd: repoPath, deep: 5, ignore: IGNORE.slice(0, 5) }),
    repoGlob(['*.md', '.github/*.md', 'docs/*.md'], { cwd: repoPath, dot: true, ignore: IGNORE })
      .then((found) => found.filter((f) => f.startsWith('docs/') || /(?:^|\/)(?:readme|contributing|development|hacking|setup|install)[\w.-]*\.md$/i.test(f)).sort()),
    findInstructionDocs(repoPath),
    repoGlob(['.github/workflows/*.{yml,yaml}', '.gitlab-ci.yml', '**/Dockerfile*'], { cwd: repoPath, dot: true, deep: 4, ignore: IGNORE }),
  ]);

  const docs = [...new Set([...guides, ...instructions])];

  const scripts = new Set<string>();
  const packages = new Set<string>();
  for (const m of manifests) {
    const pkg = parseJsonSafe<{ scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>(read(m));
    for (const name of Object.keys(pkg?.scripts ?? {})) scripts.add(name);
    for (const name of Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies })) packages.add(name);
  }
  // `yarn run eslint` and `bun run eslint` start an installed package's command, not only scripts
  const isPackageCommand = (c: Call): boolean => (c.tool === 'yarn' || c.tool === 'bun') && [c.name, ...(BIN_PACKAGES[c.name] ?? [])].some((n) => packages.has(n));
  const targets = new Set<string>();
  let dynamicTargets = false;
  for (const f of makefiles) {
    const text = read(f);
    for (const m of text.matchAll(/^([\w][\w .-]*?)\s*::?(?!=)/gm)) for (const t of m[1].split(/\s+/)) targets.add(t);
    dynamicTargets ||= /^[^\t#\n]*[%$][^\n]*:(?!=)/m.test(text) || /^-?include\s/m.test(text);
  }

  const missing = (c: Call): boolean => (c.kind === 'script'
    ? scripts.size > 0 && !scripts.has(c.name) && !isPackageCommand(c)
    : targets.size > 0 && !dynamicTargets && !targets.has(c.name));
  const strip = (text: string): string => text.split('\n').map((l) => (/^\s*#/.test(l) ? '' : l)).join('\n');
  const inAutomation = automation.flatMap((f) => callsIn(f, strip(read(f)))).filter(missing);
  const inDocs = docs.flatMap((f) => {
    const text = commandText(read(f));
    const scaffold = text.search(SCAFFOLD_RE);
    return callsIn(f, scaffold < 0 ? text : text.slice(0, scaffold));
  }).filter(missing);

  const issues: ConfigIssue[] = [];
  const report = (calls: Call[], where: 'automation' | 'docs'): void => {
    const byName = new Map<string, Call[]>();
    for (const c of calls) byName.set(`${c.kind}|${c.name}`, [...(byName.get(`${c.kind}|${c.name}`) ?? []), c]);
    for (const uses of [...byName.values()].slice(0, 6)) {
      const [c] = uses;
      const command = c.kind === 'script' ? `${c.tool} run ${c.name}` : `make ${c.name}`;
      const suggestion = closest(c.name, c.kind === 'script' ? scripts : targets);
      const files = [...new Set(uses.map((u) => u.file))];
      const failing = where === 'automation';
      issues.push(issue(
        failing ? 'high' : context.isService === false ? 'low' : 'medium', failing ? 0.85 : context.isService === false ? 0.6 : 0.85, failing ? 'ci' : 'documentation',
        failing ? `${c.file} runs \`${command}\`, which does not exist` : `${c.file} documents \`${command}\`, which does not exist`,
        failing
          ? `No ${c.kind === 'script' ? 'package.json defines a script' : 'Makefile defines a target'} named \`${c.name}\`, so this step fails every time it runs.`
          : `No ${c.kind === 'script' ? 'package.json defines a script' : 'Makefile defines a target'} named \`${c.name}\`. Anyone who follows the instructions hits an error on this step.`,
        suggestion ? `Use \`${c.kind === 'script' ? `${c.tool} run` : 'make'} ${suggestion}\`, or add the missing ${c.kind === 'script' ? 'script' : 'target'}.` : `Add the ${c.kind === 'script' ? 'script to package.json' : 'target to the Makefile'}, or remove the command from ${files.join(', ')}.`,
        { filePath: c.file, line: c.line, affectedFiles: files, evidence: [...uses.slice(0, 4).map((u) => `${u.file}:${u.line} calls ${command}`),
          `Defined: ${[...(c.kind === 'script' ? scripts : targets)].slice(0, 12).join(', ')}`],
          whyUncertain: failing ? undefined : 'The command may be meant for a different project than this one.' },
      ));
    }
  };
  report(inAutomation, 'automation');
  report(inDocs, 'docs');
  return issues;
}
