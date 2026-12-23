import path from 'node:path';
import { repoGlob } from '../utils/repoFiles';
import { parseJsonSafe, readFileSafe } from '../utils/security';
import { issue } from './issue';
import type { ConfigIssue } from '../types';

// Lockfile checks: installs that cannot be reproduced, and install commands that are
// guaranteed to fail because the lockfile they require is not in the repository.

const LOCKFILES: Record<string, 'npm' | 'yarn' | 'pnpm' | 'bun'> = {
  'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'yarn.lock': 'yarn',
  'pnpm-lock.yaml': 'pnpm', 'bun.lockb': 'bun', 'bun.lock': 'bun',
};
const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/vendor/**',
  '**/{fixtures,__fixtures__,examples,test,tests,__tests__}/**'];

/** Commands (in Dockerfiles and CI) that fail outright without a lockfile of their manager. */
const STRICT_INSTALLS: Array<{ manager: 'npm' | 'yarn' | 'pnpm'; re: RegExp; label: string }> = [
  { manager: 'npm', re: /\bnpm\s+ci\b/, label: '`npm ci`' },
  { manager: 'npm', re: /\bcache:\s*['"]?npm\b/, label: '`actions/setup-node` with `cache: npm`' },
  { manager: 'yarn', re: /\byarn\s+install\s+[^\n]*--(?:frozen-lockfile|immutable)\b/, label: '`yarn install --frozen-lockfile`' },
  { manager: 'yarn', re: /\bcache:\s*['"]?yarn\b/, label: '`actions/setup-node` with `cache: yarn`' },
  { manager: 'pnpm', re: /\bpnpm\s+install\s+[^\n]*--frozen-lockfile\b/, label: '`pnpm install --frozen-lockfile`' },
  { manager: 'pnpm', re: /\bcache:\s*['"]?pnpm\b/, label: '`actions/setup-node` with `cache: pnpm`' },
];

const LOCK_COMMAND: Record<'npm' | 'yarn' | 'pnpm', string> = {
  npm: 'npm install --package-lock-only && git add package-lock.json',
  yarn: 'yarn install --mode=update-lockfile && git add yarn.lock',
  pnpm: 'pnpm install --lockfile-only && git add pnpm-lock.yaml',
};

const dirOf = (rel: string): string => (path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel));
const within = (dir: string, ancestor: string): boolean => ancestor === '' || dir === ancestor || dir.startsWith(`${ancestor}/`);

/** Lockfile problems across every package.json in the repository. */
export async function analyzeLockfiles(repoPath: string): Promise<{ lockfiles: string[]; issues: ConfigIssue[] }> {
  const issues: ConfigIssue[] = [];
  const [lockfiles, manifests, installFiles] = await Promise.all([
    repoGlob(Object.keys(LOCKFILES).map((n) => `**/${n}`), { cwd: repoPath, ignore: IGNORE, deep: 5, suppressErrors: true }),
    repoGlob('**/package.json', { cwd: repoPath, ignore: IGNORE, deep: 5, suppressErrors: true }),
    repoGlob(['**/Dockerfile*', '**/*.dockerfile', '.github/workflows/*.{yml,yaml}', '.gitlab-ci.yml', '.circleci/config.yml'],
      { cwd: repoPath, ignore: IGNORE, deep: 5, dot: true, suppressErrors: true }),
  ]);
  lockfiles.sort();

  // ── Two package managers' lockfiles side by side ─────────────────────────
  const byDir = new Map<string, string[]>();
  for (const f of lockfiles) byDir.set(dirOf(f), [...(byDir.get(dirOf(f)) ?? []), f]);
  for (const [dir, files] of byDir) {
    const managers = [...new Set(files.map((f) => LOCKFILES[path.posix.basename(f)]))];
    if (managers.length < 2) continue;
    issues.push(issue(
      'medium', 0.8, 'dependencies',
      `Conflicting lockfiles in ${dir || 'the repository root'}`,
      `${files.map((f) => `\`${path.posix.basename(f)}\``).join(' and ')} are both committed. Contributors and CI install different dependency trees depending on which package manager they run.`,
      `Pick one package manager (set \`packageManager\` in package.json) and delete the other lockfiles.`,
      { filePath: files[0], affectedFiles: files, evidence: files.map((f) => `Lockfile: ${f}`) },
    ));
  }

  // ── Install commands that require a missing lockfile ─────────────────────
  const managersWithLock = new Set(lockfiles.map((f) => LOCKFILES[path.posix.basename(f)]));
  const reported = new Set<string>();
  for (const file of installFiles) {
    const content = (readFileSafe(path.join(repoPath, file)) ?? '').split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');
    for (const rule of STRICT_INSTALLS) {
      if (managersWithLock.has(rule.manager) || !rule.re.test(content) || reported.has(`${file}|${rule.manager}`)) continue;
      // `cache-dependency-path: package.json` lets setup-node cache without a lockfile
      if (rule.label.includes('setup-node') && /cache-dependency-path:/.test(content)) continue;
      reported.add(`${file}|${rule.manager}`);
      const line = content.split('\n').findIndex((l) => rule.re.test(l)) + 1;
      issues.push(issue(
        'high', 0.85, 'dependencies',
        `${rule.label} in ${file} will fail: no ${rule.manager} lockfile is committed`,
        `${rule.label} requires a ${rule.manager} lockfile, but the repository has none, so this ${/workflows|gitlab|circleci/.test(file) ? 'CI job' : 'image build'} fails before it starts.`,
        `Commit the ${rule.manager} lockfile, or switch the command to a plain install.`,
        { filePath: file, line: line > 0 ? line : undefined, evidence: [`${file}${line > 0 ? `:${line}` : ''} uses ${rule.label}`, `Lockfiles found: ${lockfiles.join(', ') || 'none'}`],
          fix: { label: 'Generate and commit the lockfile', language: 'bash', content: LOCK_COMMAND[rule.manager] } },
      ));
    }
  }

  // ── Applications without a lockfile ──────────────────────────────────────
  const lockDirs = [...byDir.keys()];
  for (const manifest of manifests) {
    const pkg = parseJsonSafe<Record<string, unknown>>(readFileSafe(path.join(repoPath, manifest)) ?? '');
    if (!pkg) continue;
    const depCount = ['dependencies', 'devDependencies'].reduce((n, k) => n + Object.keys((pkg[k] as object | undefined) ?? {}).length, 0);
    const scripts = (pkg.scripts ?? {}) as Record<string, unknown>;
    const dir = dirOf(manifest);
    const isApp = pkg.private === true || typeof scripts.start === 'string'
      || installFiles.some((f) => /dockerfile/i.test(f) && dirOf(f) === dir);
    // A failing strict install (reported above) already covers this manifest
    if (depCount === 0 || !isApp || lockDirs.some((d) => within(dir, d)) || reported.size > 0) continue;
    issues.push(issue(
      'medium', 0.7, 'dependencies',
      `No lockfile for ${manifest}`,
      `${manifest} declares ${depCount} dependencies but no lockfile is committed for it, so every install can resolve different versions — "works on my machine" bugs and surprise breakages on deploy.`,
      'Commit the lockfile your package manager generates (package-lock.json, yarn.lock, pnpm-lock.yaml, or bun.lock).',
      { filePath: manifest, evidence: [`${depCount} declared dependencies`, 'No lockfile in this folder or any parent'],
        fix: { label: 'Generate and commit the lockfile', language: 'bash', content: dir ? `cd ${dir} && ${LOCK_COMMAND.npm}` : LOCK_COMMAND.npm },
        whyUncertain: 'Libraries sometimes omit lockfiles on purpose; this is only flagged for applications.' },
    ));
  }

  return { lockfiles, issues };
}
