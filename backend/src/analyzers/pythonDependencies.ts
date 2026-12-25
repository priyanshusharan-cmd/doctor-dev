import path from 'node:path';
import { repoGlob } from '../utils/repoFiles';
import { fileExists, readFileSafe } from '../utils/security';
import { getSourceType } from './codeAnalyzer';
import { issue } from './issue';
import { blankScript } from './languages/shared';
import { lockedPackages, normalizeName, readPythonManifests, type PythonManifest } from './pythonManifests';
import { IMPORT_TO_DISTRIBUTIONS, NOT_IMPORTED_RE, PYTHON_STDLIB } from './pythonPackages';
import type { DependencyAnalysis } from './dependencyAnalyzer';
import type { ConfigIssue, DependencyProblem, DependencyReport, QuickFix, RepositoryProfile } from '../types';

// The Python side of the dependency check, after deptry: what the code imports against what
// pyproject.toml, requirements files, or setup.py install. The hard part is that an import
// name says little about the package it comes from, so an import is only reported when the
// lockfile proves where it comes from, or when no declared package is left to explain it.

const MAX_FILES = 6_000;
const MAX_LISTED = 6;

interface Import { module: string; full: string; line: number }

/** Top-level modules a file needs in order to load. Optional, typing-only, and function-level imports are left out. */
export function requiredImports(text: string): Import[] {
  const lines = blankScript(text).split('\n');
  const out: Import[] = [];
  /** Indentation of the `try:` or `if TYPE_CHECKING:` block being skipped */
  let skip = -1;
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const indent = line.length - line.trimStart().length;
    if (skip >= 0 && indent <= skip && !/^\s*(?:except|else|finally|elif)\b/.test(line)) skip = -1;
    if (skip < 0 && /^\s*(?:try\s*:|if\s+(?:[\w.]*TYPE_CHECKING|sys\.(?:version_info|platform)|platform\.|os\.name|importlib)\b)/.test(line)) skip = indent;
    if (skip >= 0 || indent > 0) return;
    const from = line.match(/^\s*from\s+([A-Za-z_][\w.]*)\s+import\b/)?.[1];
    const plain = line.match(/^\s*import\s+([^;]+)/)?.[1];
    for (const full of from ? [from] : plain?.split(',').map((p) => p.trim().split(/\s+/)[0]) ?? []) {
      if (/^[A-Za-z_][\w.]*$/.test(full)) out.push({ module: full.split('.')[0], full, line: i + 1 });
    }
  });
  return out;
}

/** Whether a declared package can be where an import comes from. */
function provides(distribution: string, imp: Import): boolean {
  if (/^types-|-stubs$/.test(distribution)) return false; // type information only
  const name = normalizeName(imp.module);
  if (distribution === name || (IMPORT_TO_DISTRIBUTIONS[imp.module] ?? []).includes(distribution)) return true;
  // python-slugify → slugify, django-guardian → guardian, pymongo → mongo, discord.py → discord
  if (distribution.replace(/^(?:python|django|flask|py|lib)-?|-?(?:python|py|python3|sdk|client)$/g, '') === name) return true;
  // Namespace packages (google-cloud-storage has google.cloud.storage) and forks (acme-litellm has litellm)
  return distribution.startsWith(`${name}-`) || (name.length > 4 && distribution.endsWith(`-${name}`));
}

/**
 * Runtime packages of a project, with the ones that come along with other packages of this
 * repository: in a workspace, depending on `core` installs everything `core` depends on.
 */
function runtimeClosure(start: PythonManifest[], all: PythonManifest[]): string[] {
  const seen = new Set(start);
  for (const m of seen) for (const d of [...m.runtime, ...m.extras]) for (const other of all) if (other.names.has(d)) seen.add(other);
  return [...new Set([...seen].flatMap((m) => [...m.runtime, ...m.extras]))];
}

/** Folders whose code runs while developing, whatever their files are called. */
const DEVELOPMENT_PATH_RE = /(?:^|\/)(?:dev|devel[\w-]*|scripts?|tools?|docs?(?:_src)?|ci|\.github|benchmarks?|hooks|evals?|templates?|[\w-]*(?:tests?|testing|examples?))\/|(?:^|\/)(?:setup|hatch_build|noxfile|fabfile|conftest|tasks)\.py$/;
/** A script beside the manifest is a maintainer's tool, unless it is named like the application. */
const isRootScript = (file: string, dir: string): boolean => !file.slice(dir ? dir.length + 1 : 0).includes('/') && !/(?:^|\/)(?:main|app|application|server|wsgi|asgi|run|manage|bot|cli|index|__init__|__main__)\.py$/.test(file);

function installFix(repoPath: string, manifest: PythonManifest, names: string[]): QuickFix {
  const cd = manifest.dir ? `cd ${manifest.dir} && ` : '';
  const has = (f: string): boolean => fileExists(path.join(repoPath, manifest.dir, f)) || fileExists(path.join(repoPath, f));
  const command = (tool: string): QuickFix => ({ label: names.length === 1 ? 'Declare it' : 'Declare them', language: 'bash', content: `${cd}${tool} ${names.join(' ')}` });
  if (has('uv.lock')) return command('uv add');
  if (has('poetry.lock')) return command('poetry add');
  if (manifest.file.endsWith('Pipfile')) return command('pipenv install');
  return { label: `Add to ${manifest.file}`, language: 'text', path: manifest.file, content: manifest.file.endsWith('.toml') ? `dependencies = [\n${names.map((n) => `  "${n}",`).join('\n')}\n]` : names.join('\n') };
}

const inDir = (file: string, dir: string): boolean => dir === '' || file.startsWith(`${dir}/`);

/** Compare imports with the declared dependencies of each Python project in the repository. */
export async function analyzePythonDependencies(repoPath: string, profile: RepositoryProfile, read: (rel: string) => string | null): Promise<DependencyAnalysis | null> {
  const python = [...profile.sourceFiles, ...profile.testFiles, ...(profile.helperFiles ?? [])].filter((f) => f.endsWith('.py'));
  if (python.length === 0) return null;
  const manifests = await readPythonManifests(repoPath);
  if (manifests.length === 0) return null;
  const locked = lockedPackages(repoPath, manifests.map((m) => m.dir));
  const report: DependencyReport = { manifests: manifests.map((m) => m.file).reverse(), declared: new Set(manifests.flatMap((m) => [...m.runtime, ...m.dev, ...m.extras])).size, unlisted: [], devOnlyInProduction: [], unused: [], lockfiles: locked.file ? [locked.file] : [] };

  // Any folder or file in the repository can be importable, depending on how the project is started
  const local = new Set<string>();
  for (const f of await repoGlob('**/*.{py,pyi,so,pyx}', { cwd: repoPath, deep: 12, ignore: ['**/node_modules/**', '**/.git/**', '**/site-packages/**', '**/.venv/**', '**/venv/**'] })) {
    f.split('/').forEach((part, i, all) => local.add(i === all.length - 1 ? part.replace(/\..*$/, '') : part));
  }
  const ownNames = new Set(manifests.flatMap((m) => [...m.names]));

  interface Use { imp: Import; files: Set<string>; production: boolean }
  const uses = new Map<PythonManifest, Map<string, Use>>();
  for (const file of python.slice(0, MAX_FILES)) {
    const own = manifests.find((m) => inDir(file, m.dir));
    const text = own && read(file);
    if (!own || !text) continue;
    const production = ['production', 'configuration'].includes(getSourceType(file)) && !DEVELOPMENT_PATH_RE.test(file);
    for (const imp of requiredImports(text)) {
      if (PYTHON_STDLIB.has(imp.module) || local.has(imp.module) || ownNames.has(normalizeName(imp.module))) continue;
      const map = uses.get(own) ?? new Map<string, Use>();
      const use = map.get(imp.module) ?? { imp, files: new Set<string>(), production: false };
      if (production) { use.files.add(file); use.production = true; }
      map.set(imp.module, use);
      uses.set(own, map);
    }
  }

  const transitive = new Set<string>();
  for (const [m, map] of uses) {
    const chain = manifests.filter((a) => a === m || inDir(m.dir || '.', a.dir) || a.dir === '');
    if (chain.some((c) => c.dynamic)) continue;
    const runtime = runtimeClosure(chain, manifests);
    const dev = chain.flatMap((c) => [...c.dev]);
    if (runtime.length === 0) continue; // nothing says what production installs
    const unexplained = [...runtime, ...dev].filter((d) => !NOT_IMPORTED_RE.test(d) && ![...map.values()].some((u) => provides(d, u.imp)));
    for (const { imp, files, production } of map.values()) {
      if (!production || runtime.some((d) => provides(d, imp))) continue;
      const listed = dev.find((d) => provides(d, imp));
      const problem: DependencyProblem = { name: listed ?? imp.module, manifest: m.file, files: [...files].slice(0, 5), inProduction: true };
      if (listed) {
        const shipped = problem.files.filter((f) => !isRootScript(f, m.dir));
        if (shipped.length > 0) report.devOnlyInProduction.push({ ...problem, files: shipped });
        continue;
      }
      const known = IMPORT_TO_DISTRIBUTIONS[imp.module]?.[0] ?? normalizeName(imp.module);
      if (locked.names.has(known)) transitive.add(known);
      // Without a lockfile, a package nobody can place might be the one this import comes from
      else if (locked.file ? !IMPORT_TO_DISTRIBUTIONS[imp.module] : unexplained.length > 0 && !IMPORT_TO_DISTRIBUTIONS[imp.module]) continue;
      report.unlisted.push({ ...problem, name: known });
    }
  }

  await findUnused(repoPath, manifests, uses, report);
  report.unlisted.sort((a, b) => b.files.length - a.files.length);
  return { report, issues: dependencyIssues(repoPath, report, manifests, transitive, locked.file) };
}

/** Runtime packages that no import, setting, or command mentions. */
async function findUnused(repoPath: string, manifests: PythonManifest[], uses: Map<PythonManifest, Map<string, { imp: Import }>>, report: DependencyReport): Promise<void> {
  const imports = [...uses.values()].flatMap((map) => [...map.values()].map((u) => u.imp));
  // `pip freeze` output lists every indirect package, so an unused name in it means nothing
  const frozen = (m: PythonManifest): boolean => m.pinned > 25 && m.pinned > m.runtime.size * 0.6;
  const related = (d: string, imp: Import): boolean => provides(d, imp) || (imp.module.length > 4 && d.startsWith(normalizeName(imp.module)));
  const suspects = manifests.filter((m) => uses.has(m) && !m.dynamic && !frozen(m))
    .flatMap((m) => [...m.runtime].filter((d) => !NOT_IMPORTED_RE.test(d) && !manifests.some((o) => o.names.has(d)) && !imports.some((imp) => related(d, imp))).map((name) => ({ name, manifest: m.file })));
  if (suspects.length === 0) return;
  // Django apps, Celery backends, and command-line tools are named in settings, scripts, and CI. Guarded imports count too.
  const files = await repoGlob(['**/*.{py,pyi,toml,cfg,ini,yml,yaml,sh,html,json,ipynb}', '**/{Dockerfile*,Procfile,Makefile,justfile}'], {
    cwd: repoPath, dot: true, deep: 10, ignore: ['**/node_modules/**', '**/.git/**', '**/*lock*', '**/package*.json'] });
  const left = new Map(suspects.map((s) => {
    const words = [...new Set([s.name, s.name.replace(/-/g, '_'), s.name.replace(/^(?:python|django|flask|py)-?/, '').replace(/-/g, '_'), ...Object.entries(IMPORT_TO_DISTRIBUTIONS).filter(([, d]) => d.includes(s.name)).map(([k]) => k)])].filter((w) => w.length > 2);
    return [s, new RegExp(`(?<![\\w-])(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`, 'i')] as const;
  }));
  for (const f of files.slice(0, 8_000)) {
    if (left.size === 0) return;
    const isManifest = /(?:^|\/)(?:pyproject\.toml|setup\.(?:py|cfg)|environment\.ya?ml)$/.test(f);
    let text = readFileSafe(path.join(repoPath, f), 512_000) ?? '';
    // A manifest mentions every dependency once; only its tool configuration says anything about use
    if (isManifest) text = text.split('\n').filter((l) => /^\s*\[/.test(l) || !/^\s*["']?[\w.[\],-]+["']?\s*(?:[<>=~!@;,]|$)/.test(l)).join('\n');
    for (const [s, re] of left) if (re.test(text)) left.delete(s);
  }
  report.unused.push(...left.keys());
}

function dependencyIssues(repoPath: string, report: DependencyReport, manifests: PythonManifest[], transitive: Set<string>, lockfile: string | undefined): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const manifestOf = (file: string): PythonManifest => manifests.find((m) => m.file === file)!;
  const whyBelieved = 'The imports were compared with pyproject.toml, requirements files, and setup.py, from their folder up to the repository root. Imports inside `try`, `TYPE_CHECKING`, and functions are left out.';
  const missing = report.unlisted.filter((p) => !transitive.has(p.name));
  for (const p of missing.slice(0, MAX_LISTED)) {
    issues.push(issue(
      'high', 0.7, 'dependencies',
      `\`${p.name}\` is imported but not declared in ${p.manifest}`,
      `${p.files.length} file(s) import it, but no dependency list they rely on names it. After a clean install the import raises \`ModuleNotFoundError\`, unless another package happens to bring it along.`,
      `Add \`${p.name}\` to ${p.manifest}.`,
      { filePath: p.files[0], affectedFiles: p.files, evidence: p.files.map((f) => `Imported in ${f}`), fix: installFix(repoPath, manifestOf(p.manifest), [p.name]), whyDoctorDevBelievesThis: whyBelieved,
        whyUncertain: 'The package may be published under a name that has nothing to do with its import name.' },
    ));
  }
  if (missing.length > MAX_LISTED) {
    const rest = missing.slice(MAX_LISTED);
    issues.push(issue('medium', 0.6, 'dependencies', `${rest.length} more undeclared Python package(s) are imported`, `Also imported without being declared: ${rest.slice(0, 10).map((p) => `\`${p.name}\``).join(', ')}.`,
      'Declare each package next to the code that imports it.', { evidence: rest.slice(0, 10).map((p) => `${p.name} — ${p.files[0]}`) }));
  }
  // Working only by grace of another package is one habit with one fix, so it is one finding per project
  for (const manifest of new Set(report.unlisted.filter((p) => transitive.has(p.name)).map((p) => p.manifest))) {
    const list = report.unlisted.filter((p) => p.manifest === manifest && transitive.has(p.name));
    const one = list.length === 1;
    issues.push(issue(
      'medium', 0.85, 'dependencies',
      one ? `\`${list[0].name}\` is imported, but only installed because another package needs it` : `${list.length} imported packages are only installed because other packages need them`,
      `${list.slice(0, 8).map((p) => `\`${p.name}\``).join(', ')}${list.length > 8 ? ` and ${list.length - 8} more` : ''} ${one ? 'is' : 'are'} in ${lockfile} as ${one ? 'an indirect dependency' : 'indirect dependencies'}, but not in ${manifest}. The day the package in between drops ${one ? 'it' : 'one of them'} or moves to a new major version, this code breaks without any change here.`,
      `Add ${one ? 'it' : 'them'} to ${manifest}, so the version is this project's own decision.`,
      { filePath: list[0].files[0], affectedFiles: [...new Set(list.flatMap((p) => p.files))].slice(0, 10), evidence: list.slice(0, 12).map((p) => `${p.name} — imported in ${p.files[0]}`),
        fix: installFix(repoPath, manifestOf(manifest), list.map((p) => p.name)), whyDoctorDevBelievesThis: whyBelieved },
    ));
  }
  for (const p of report.devOnlyInProduction.slice(0, MAX_LISTED)) {
    issues.push(issue(
      'high', 0.7, 'dependencies',
      `Runtime code imports \`${p.name}\`, which is only a development dependency`,
      `${p.files.length} production file(s) import \`${p.name}\`, but ${p.manifest} lists it for development only. A production install leaves it out, and the import fails at startup.`,
      `Move \`${p.name}\` to the runtime dependencies in ${p.manifest}.`,
      { filePath: p.files[0], affectedFiles: p.files, evidence: p.files.map((f) => `Imported in ${f}`), whyUncertain: 'Safe if that file only ever runs during development.' },
    ));
  }
  const byManifest = new Map<string, string[]>();
  for (const u of report.unused) byManifest.set(u.manifest, [...(byManifest.get(u.manifest) ?? []), u.name]);
  for (const [manifest, names] of byManifest) {
    issues.push(issue(
      'low', 0.5, 'dependencies',
      `${names.length} runtime dependenc${names.length === 1 ? 'y' : 'ies'} in ${manifest} appear${names.length === 1 ? 's' : ''} unused`,
      `Nothing imports or mentions ${names.slice(0, 8).map((n) => `\`${n}\``).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}. Unused dependencies slow installs, widen the attack surface, and draw needless security alerts.`,
      `Confirm each is unused, then remove it from ${manifest}.`,
      { filePath: manifest, evidence: names.slice(0, 12).map((n) => `${n}: not imported, not in settings, scripts, or CI`),
        whyUncertain: 'Plugins and drivers can be loaded by an entry point, without their name appearing anywhere. A pinned indirect dependency looks unused too.' },
    ));
  }
  return issues;
}
