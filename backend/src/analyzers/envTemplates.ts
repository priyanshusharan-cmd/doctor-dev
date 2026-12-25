import path from 'node:path';
import execa from 'execa';
import { repoGlob } from '../utils/repoFiles';
import { fileExists, isSecretName, readFileSafe } from '../utils/security';
import { nativeManifestText } from './ecosystem';
import { issue } from './issue';
import type { ConfigIssue, EnvVarInfo, RepositoryProfile } from '../types';

// The other side of environment drift: variables a template still asks for although nothing
// reads them, and a real .env that the next `git add .` would publish.

const TEXT_GLOBS = ['**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,vue,svelte,astro,py,go,java,kt,rs,rb,php,ex,exs,cs,swift,dart,sh,yml,yaml,toml,prisma,tf,conf,properties,ini,gradle,json}', '**/{Dockerfile*,Makefile,Procfile,Justfile}'];
const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/vendor/**', '**/*-lock.*', '**/*.lock', '**/tsconfig*.json'];
/** Read by a framework or library by convention, never by name in application code. */
const CONVENTIONAL_RE = /^(?:NODE_ENV|PORT|HOST|TZ|DEBUG|LOG_LEVEL|NEXTAUTH_\w+|AUTH_\w+|NEXT_\w+|VITE_\w+|NUXT_\w+|REACT_APP_\w+|SENTRY_\w+|AWS_\w+|OTEL_\w+|POSTGRES_\w+|MYSQL_\w+|MONGO_\w+|REDIS_\w+|PG\w+|DJANGO_\w+|FLASK_\w+|RAILS_\w+|COMPOSE_\w+|DOCKER_\w+|GOOGLE_\w+|OPENAI_\w+|ANTHROPIC_\w+|DATABASE_URL|DIRECT_URL)$/;

/** Read by Laravel's own configuration files, which an application only publishes to change them. */
const LARAVEL_RE = /^(?:APP|BCRYPT|BROADCAST|CACHE|DB|FILESYSTEM|HASH|LOG|MAIL|MEMCACHED|MEILISEARCH|QUEUE|SCOUT|SESSION|PUSHER|REVERB|ABLY)_\w+$|^PHP_CLI_SERVER_WORKERS$/;

const flatten = (text: string): string => text.toLowerCase().replace(/[_.-]/g, '');

/** Variables in a template that nothing in the repository mentions. */
async function staleVariables(repoPath: string, profile: RepositoryProfile, envVars: EnvVarInfo[]): Promise<ConfigIssue[]> {
  const byFramework = (name: string): boolean => profile.framework === 'Laravel' && LARAVEL_RE.test(name);
  const candidates = envVars.filter((v) => v.definedIn.length > 0 && v.usedIn.length === 0 && !CONVENTIONAL_RE.test(v.name) && !byFramework(v.name));
  if (candidates.length === 0) return [];
  const left = new Map(candidates.map((v) => [v.name, v]));
  const files = await repoGlob(TEXT_GLOBS, { cwd: repoPath, dot: true, deep: 10, ignore: IGNORE });
  for (const f of files.slice(0, 5_000)) {
    if (left.size === 0) return [];
    const text = readFileSafe(path.join(repoPath, f), 1_000_000);
    if (!text) continue;
    // Settings classes bind CONTACT_HOURS to contact_hours, contactHours, or contact.hours
    const flat = flatten(text);
    for (const name of left.keys()) if (flat.includes(flatten(name))) left.delete(name);
  }
  const byTemplate = new Map<string, string[]>();
  for (const v of left.values()) byTemplate.set(v.definedIn[0], [...(byTemplate.get(v.definedIn[0]) ?? []), v.name]);
  return [...byTemplate].map(([file, names]) => issue(
    'low', 0.6, 'environment',
    `${file} asks for ${names.length} variable${names.length === 1 ? '' : 's'} nothing reads`,
    `${names.slice(0, 6).map((n) => `\`${n}\``).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''} ${names.length === 1 ? 'is' : 'are'} listed in \`${file}\`, but no code, script, or deploy file mentions ${names.length === 1 ? 'it' : 'them'}. New contributors go looking for values that have no effect${names.some(isSecretName) ? ', including credentials nobody needs' : ''}.`,
    `Remove ${names.length === 1 ? 'it' : 'them'} from \`${file}\`, or restore the code that should read ${names.length === 1 ? 'it' : 'them'}.`,
    { filePath: file, evidence: names.slice(0, 10).map((n) => `${n}: listed in ${file}, not found anywhere else`), whyUncertain: 'A library can read a variable by convention without its name appearing in the code.' },
  ));
}

/** Whether anything here loads a .env file. Variables set by a server or a secrets manager never touch one. */
function loadsDotenv(repoPath: string, profile: RepositoryProfile): boolean {
  const packages = Object.keys({ ...profile.dependencies, ...profile.devDependencies });
  if (packages.some((d) => /^(?:dotenv(?:-.*)?|@?dotenvx.*|env-cmd|next|nuxt|vite|astro|react-scripts|@nestjs\/config|@sveltejs\/kit)$/.test(d))) return true;
  if (Object.values(profile.scripts).some((s) => /--env-file|\.env\b/.test(s))) return true;
  if (/dotenv|environs?\b|decouple|pydantic-settings|laravel\/framework|symfony\/dotenv/.test(nativeManifestText(repoPath, profile.primaryEcosystem))) return true;
  return ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'].some((f) => /env_file|\.env\b/.test(readFileSafe(path.join(repoPath, f)) ?? ''));
}

/** Whether git would pick up a `.env` created next to a template. */
async function unprotectedEnv(repoPath: string, profile: RepositoryProfile, envVars: EnvVarInfo[]): Promise<ConfigIssue[]> {
  const secrets = envVars.filter((v) => v.isSecret && (v.usedIn.length > 0 || v.definedIn.length > 0));
  if (!profile.isGitRepo || secrets.length === 0) return [];
  const folders = [...new Set(envVars.flatMap((v) => v.definedIn).map((f) => path.posix.dirname(f)))];
  if (folders.length === 0 && !loadsDotenv(repoPath, profile)) return [];
  const targets = (folders.length > 0 ? folders : ['.']).map((d) => (d === '.' ? '.env' : `${d}/.env`)).filter((f) => !/(^|\/)(?:tests?|fixtures?|examples?|demo[\w-]*)\//.test(f));
  const open: string[] = [];
  for (const target of targets.slice(0, 10)) {
    try {
      const { exitCode } = await execa('git', ['-C', repoPath, 'check-ignore', '-q', '--no-index', '--', target], { timeout: 10_000, reject: false, env: { GIT_OPTIONAL_LOCKS: '0' } });
      if (exitCode === 1) open.push(target); // 0 = ignored, 1 = not ignored, anything else = git could not tell
    } catch {
      return [];
    }
  }
  if (open.length === 0) return [];
  const ignoreFile = fileExists(path.join(repoPath, '.gitignore')) ? '.gitignore' : undefined;
  return [issue(
    'medium', 0.85, 'security',
    `git does not ignore \`${open[0]}\``,
    `The project keeps secrets such as ${secrets.slice(0, 3).map((v) => `\`${v.name}\``).join(', ')} in environment variables, but no .gitignore rule covers \`${open.join('`, `')}\`. The next \`git add .\` on a machine that has the file commits real credentials.`,
    'Add `.env` to .gitignore and keep only `.env.example` in the repository.',
    { filePath: ignoreFile, evidence: open.map((f) => `git check-ignore ${f}: not ignored`), fix: { label: 'Add to .gitignore', language: 'text', path: '.gitignore', content: '.env\n.env.*\n!.env.example' } },
  )];
}

/** Checks on environment templates and the files made from them. */
export async function analyzeEnvTemplates(repoPath: string, profile: RepositoryProfile, envVars: EnvVarInfo[]): Promise<ConfigIssue[]> {
  const [stale, open] = await Promise.all([staleVariables(repoPath, profile, envVars), unprotectedEnv(repoPath, profile, envVars)]);
  return [...open, ...stale];
}
