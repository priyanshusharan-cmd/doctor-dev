import path from 'node:path';
import { repoGlob } from '../utils/repoFiles';
import { isSecretName, readFileSafe } from '../utils/security';
import { categorizeEnvVar } from './configAnalyzer';
import { envReads, type EnvNeed } from './envUsage';
import { issue } from './issue';
import type { ConfigIssue, EnvVarInfo } from '../types';

// Compares the environment variables code reads with the places that tell people about them:
// .env templates, documentation, and deploy configuration.

/** `.env.example`, `.env.production.sample`, and the same names with the dot elsewhere. */
export const ENV_TEMPLATE_RE = /(?:^|\/)(?:\.env(?:\.[\w-]+)*\.(?:example|sample|template|defaults|dist)|(?:example|sample|template)\.env|env\.(?:example|sample|template))$/i;
const ENV_TEMPLATE_GLOBS = ['**/.env*.{example,sample,template,defaults,dist}', '**/{example,sample,template}.env', '**/env.{example,sample,template}'];
const ENV_GLOB_IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/vendor/**'];
/** Files that set variables for the app at deploy time. */
const DEPLOY_CONFIG_GLOBS = ['**/docker-compose*.{yml,yaml}', '**/compose*.{yml,yaml}', '**/Dockerfile*', '.github/workflows/*.{yml,yaml}', '**/*.{tf,toml}', 'render.yaml', 'fly.toml', 'app.json', '**/k8s/**/*.{yml,yaml}', '**/helm/**/*.{yml,yaml}'];
const ENV_DEFINE_NAME_RE = /^(?:export\s+)?([A-Z_][A-Z0-9_]*)(?:\s*=.*)?$/;
const MAX_FILES = 6_000;
/** Variables listed one by one; a settings file with 60 of them is one problem, not 60. */
const MAX_LISTED = 6;

/** Names in a template. Commented-out lines (`# KEY=`) document a variable without requiring it. */
export function parseEnvNames(content: string, options: { commented?: boolean } = {}): string[] {
  return content
    .split('\n')
    .map((l) => (options.commented === false ? l.trim() : l.trim().replace(/^#\s*(?=[A-Z_][A-Z0-9_]*\s*=)/, '')))
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => ENV_DEFINE_NAME_RE.exec(l)?.[1] ?? null)
    .filter((n): n is string => n !== null);
}

export interface EnvAnalysisOptions {
  /** Libraries document configuration in prose, so missing templates matter less. */
  isService?: boolean;
  /** Lower-cased documentation text; a variable named there counts as documented. */
  docsText?: string;
}

const NEED_RANK: Record<EnvNeed, number> = { required: 0, optional: 1, default: 2 };
/** Only these need documenting: OS, runtime, CI, test, and tooling variables come from the environment. */
const DOCUMENTED_CATEGORIES = new Set(['APPLICATION', 'DATABASE', 'SERVICE']);

/** Compare environment variables read by code with templates, docs, and deploy config. */
export async function analyzeEnvVars(
  repoPath: string,
  sourceFiles: string[],
  options: EnvAnalysisOptions = {},
): Promise<{ envVars: EnvVarInfo[]; issues: ConfigIssue[] }> {
  const isService = options.isService ?? true;
  const docsText = options.docsText ?? '';
  const defined = new Map<string, Set<string>>();
  const used = new Map<string, Set<string>>();
  /** The most forgiving read wins: one `|| fallback` shows the variable has a default. */
  const need = new Map<string, EnvNeed>();
  const defaults = new Set<string>();

  // Templates may live next to each package in a monorepo (e.g. backend/.env.example).
  const envFiles = await repoGlob(ENV_TEMPLATE_GLOBS, { cwd: repoPath, dot: true, ignore: ENV_GLOB_IGNORE, deep: 4 });
  for (const relPath of envFiles) {
    const content = readFileSafe(path.join(repoPath, relPath));
    if (!content) continue;
    const lines = content.split('\n').map((l) => l.trim().replace(/^export\s+/, ''));
    for (const name of parseEnvNames(content)) {
      defined.set(name, (defined.get(name) ?? new Set()).add(relPath));
      if (lines.find((l) => l.startsWith(`${name}=`))?.split('=').slice(1).join('=').trim()) defaults.add(name);
    }
  }

  for (const relPath of sourceFiles.slice(0, MAX_FILES)) {
    const content = readFileSafe(path.join(repoPath, relPath));
    if (!content) continue;
    for (const read of envReads(relPath, content)) {
      used.set(read.name, (used.get(read.name) ?? new Set()).add(relPath));
      const known = need.get(read.name);
      if (known === undefined || NEED_RANK[read.need] > NEED_RANK[known]) need.set(read.name, read.need);
      if (read.need === 'default') defaults.add(read.name);
    }
  }

  // Deploy configuration that sets the variable also documents it.
  const deployFiles = await repoGlob(DEPLOY_CONFIG_GLOBS, { cwd: repoPath, dot: true, ignore: ENV_GLOB_IGNORE, deep: 5 });
  const deployText = deployFiles.slice(0, 60).map((f) => readFileSafe(path.join(repoPath, f), 300_000) ?? '').join('\n');

  const envVars: EnvVarInfo[] = [];
  const undocumented: EnvVarInfo[] = [];
  for (const name of new Set([...defined.keys(), ...used.keys()])) {
    const info: EnvVarInfo = {
      name, category: categorizeEnvVar(name), definedIn: [...(defined.get(name) ?? [])], usedIn: [...(used.get(name) ?? [])],
      hasDefault: defaults.has(name), isSecret: isSecretName(name),
      ...(need.get(name) === 'optional' && !defaults.has(name) ? { optional: true } : {}),
    };
    envVars.push(info);
    if (info.usedIn.length === 0 || info.definedIn.length > 0 || info.hasDefault || !DOCUMENTED_CATEGORIES.has(info.category ?? '')) continue;
    if (new RegExp(`\\b${name.toLowerCase()}\\b`).test(docsText) || new RegExp(`\\b${name}\\b`).test(deployText)) continue;
    info.undocumented = true;
    undocumented.push(info);
  }

  const issues = undocumentedIssues(undocumented, isService, docsText.length > 0);
  return { envVars: envVars.sort((a, b) => a.name.localeCompare(b.name)), issues };
}

const templateLines = (vars: EnvVarInfo[]): string => vars.map((v) => `# Read by ${v.usedIn[0]}\n${v.name}=${v.isSecret ? '' : '<value>'}`).join('\n');

function undocumentedIssues(vars: EnvVarInfo[], isService: boolean, hasDocs: boolean): ConfigIssue[] {
  const searched = `Searched .env templates, docker/CI/deploy files, and ${hasDocs ? 'the documentation' : 'the README'}`;
  const required = vars.filter((v) => !v.optional).sort((a, b) => Number(b.isSecret) - Number(a.isSecret));
  const optional = vars.filter((v) => v.optional);

  const issues = required.slice(0, MAX_LISTED).map((v) => issue(
    isService ? (v.isSecret ? 'high' : 'medium') : 'low', isService ? 0.85 : 0.6, 'environment',
    `Undocumented application environment variable: ${v.name}`,
    `\`${v.name}\` is read by ${v.usedIn.slice(0, 2).join(', ')} but is not in any .env template, deploy configuration, or documentation.`,
    isService ? `Add \`${v.name}=${v.isSecret ? '<secret>' : '<value>'}\` to .env.example.` : `Document \`${v.name}\` in the README.`,
    {
      evidence: [`Used in: ${v.usedIn.slice(0, 3).join(', ')}`],
      whyDoctorDevBelievesThis: `${searched} for "${v.name}".`,
      fix: isService ? { label: 'Add to the template', language: 'dotenv', path: '.env.example', content: templateLines([v]) } : undefined,
    },
  ));

  const group = (list: EnvVarInfo[], severity: 'medium' | 'low', title: string, description: string, whyUncertain?: string): void => {
    if (list.length === 0) return;
    issues.push(issue(severity, 0.6, 'environment', title, description,
      isService ? 'Add them to .env.example, with a comment on what each one does.' : 'List them in the README.',
      {
        evidence: list.slice(0, 12).map((v) => `${v.name}: read by ${v.usedIn[0]}`), affectedFiles: [...new Set(list.flatMap((v) => v.usedIn))].slice(0, 10),
        whyDoctorDevBelievesThis: `${searched} for each name.`, whyUncertain,
        fix: isService ? { label: 'Add to the template', language: 'dotenv', path: '.env.example', content: templateLines(list.slice(0, 20)) } : undefined,
      }));
  };
  const names = (list: EnvVarInfo[]): string => `${list.slice(0, 5).map((v) => `\`${v.name}\``).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;
  const rest = required.slice(MAX_LISTED);
  group(rest, isService ? 'medium' : 'low', `${rest.length} more environment variable${rest.length === 1 ? ' is' : 's are'} not documented`,
    `Code also reads ${names(rest)}, which no template, deploy file, or document mentions.`);
  group(optional, 'low', `${optional.length} optional environment variable${optional.length === 1 ? ' is' : 's are'} not documented`,
    `The code runs without ${names(optional)}, so nothing breaks. But nobody can find out from the documentation that ${optional.length === 1 ? 'this setting exists' : 'these settings exist'}.`,
    'The variable may be internal on purpose.');
  return issues;
}
