import path from 'node:path';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import { ts } from 'ts-morph';
import { repoGlob } from '../utils/repoFiles';
import { parseJsonSafe, readFileSafe } from '../utils/security';
import { getSourceType } from './codeAnalyzer';
import { issue } from './issue';
import { isCodeAt } from '../utils/code';
import { loadPathAliases } from './pathAliases';
import type { ConfigIssue, DependencyProblem, DependencyReport, PackageManager, QuickFix, RepositoryProfile } from '../types';

// Compares the packages code imports with the package.json that has to provide them,
// in the spirit of knip and depcheck. Three problems are reported:
//   - unlisted: imported but declared nowhere, so it only works through hoisting
//   - dev-only: runtime code of an unbundled package imports a devDependency, which is
//     missing after `npm ci --omit=dev` / `NODE_ENV=production npm install`
//   - unused: a runtime dependency nothing references (low severity; a candidate list)

const BUILTINS = new Set(builtinModules.flatMap((m) => [m, m.split('/')[0]]));
/** Modules the host runtime provides; they are never installed from npm. */
const HOST_PROVIDED = new Set(['pnpapi', 'electron', 'vscode', 'obsidian', 'k6', 'bun', 'deno', 'cloudflare', 'react-native']);
/** Seeing any of these means the package is bundled, so devDependencies ship inside the bundle. */
const BUNDLERS = ['vite', 'webpack', 'rollup', 'esbuild', 'tsup', 'parcel', 'next', 'nuxt', '@sveltejs/kit', 'astro',
  'react-scripts', '@remix-run/dev', 'gatsby', '@angular/cli', '@angular-devkit/build-angular', '@vercel/ncc',
  'unbuild', 'microbundle', 'expo', 'electron-builder', 'electron-vite', '@rspack/cli', 'tsdown', 'pkgroll', 'bunchee'];
const BUNDLE_SCRIPT_RE = /\b(?:vite\s+build|webpack|rollup|esbuild|tsup|ncc\s+build|bun\s+build|parcel\s+build|next\s+build|tsdown)\b/;
/** Runtime dependencies used without an import (CSS, ORM drivers loaded by name, polyfills, runtime helpers). */
const IMPLICIT_RUNTIME = /^(?:@types\/.*|react-dom|tslib|@babel\/runtime.*|core-js|regenerator-runtime|pg|pg-hstore|mysql2?|sqlite3|better-sqlite3|tedious|oracledb|mariadb|@prisma\/client|prisma|sass|node-sass|less|stylus|postcss|autoprefixer|tailwindcss|@tailwindcss\/.*|@fontsource\/.*|bufferutil|utf-8-validate|encoding|sharp|source-map-support|typescript)$/;

/** Native modules that Expo and React Native link into the app because they are installed, imported or not. */
const AUTOLINKED = /^(?:expo-.*|@expo\/.*|react-native-.*|@react-native.*|react-native)$/;

const IMPORT_RE = /^[ \t]*(import|export)[ \t]+(type[ \t]+)?(?:[\w*{}\s,$]{1,3000}?[ \t\n]from[ \t]*)?['"]([^'"\n]+)['"]/gm;
const CALL_RE = /\b(?:require|import|require\.resolve|(?:jest|vi)\.(?:mock|requireActual|importActual))\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g;
const PACKAGE_NAME_RE = /^(@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*$/i;
const EXTRA_FILE_GLOBS = ['**/*.{vue,svelte,astro,mdx}', '**/*.{css,scss,sass,less}'];
/** Files read only as text for "is this package referenced" — never for imports (MDX holds example code). */
const TEXT_ONLY_RE = /\.(?:mdx|css|scss|sass|less)$/i;
const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/coverage/**', '**/vendor/**'];

interface Manifest {
  dir: string;
  file: string;
  name?: string;
  isPrivate: boolean;
  runtime: Set<string>;
  dev: Set<string>;
  /** Installed only where they fit the platform, and loaded by whatever needs them */
  optional: Set<string>;
  bundled: boolean;
  /** package.json text without the dependency lists, for config-by-name references */
  configText: string;
  scriptsText: string;
}

interface ImportUse { name: string; typeOnly: boolean; spec: string }

/** Bare package names a file imports, and whether each import is type-only. */
export function extractPackageImports(content: string): ImportUse[] {
  const code = content.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/^[ \t]*\/\/.*$/gm, '');
  const out: ImportUse[] = [];
  const push = (spec: string, typeOnly: boolean): void => {
    const name = packageName(spec);
    if (name) out.push({ name, typeOnly, spec });
  };
  for (const m of code.matchAll(IMPORT_RE)) push(m[3], Boolean(m[2]));
  for (const m of code.matchAll(CALL_RE)) {
    // `"const x = require('pkg')"` is code inside a string (fixtures, generators), and
    // `// see require('pkg')` is a trailing comment: neither is an import.
    const lineStart = code.lastIndexOf('\n', m.index ?? 0) + 1;
    if (isCodeAt(code.slice(lineStart, m.index))) push(m[1], false);
  }
  return out;
}


/** `lodash/fp` → `lodash`, `@scope/pkg/sub` → `@scope/pkg`; null for relative, builtin, alias, or URL specifiers. */
export function packageName(spec: string): string | null {
  if (/^[./#~$]|^@\/|:/.test(spec)) return null;
  const parts = spec.split('/');
  const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  if (!PACKAGE_NAME_RE.test(name) || BUILTINS.has(name) || HOST_PROVIDED.has(name)) return null;
  return name;
}

function readManifest(repoPath: string, file: string): Manifest | null {
  const pkg = parseJsonSafe<Record<string, unknown>>(readFileSafe(path.join(repoPath, file)) ?? '');
  if (!pkg) return null;
  const keys = (v: unknown): string[] => (v && typeof v === 'object' ? Object.keys(v as object) : []);
  const runtime = new Set([...keys(pkg.dependencies), ...keys(pkg.peerDependencies), ...keys(pkg.optionalDependencies)]);
  const dev = new Set(keys(pkg.devDependencies));
  const scripts = (pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}) as Record<string, string>;
  const scriptsText = Object.values(scripts).filter((s) => typeof s === 'string').join('\n');
  const rest = { ...pkg };
  for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'name', 'description', 'keywords']) delete rest[k];
  const all = [...runtime, ...dev];
  return {
    dir: path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file),
    file,
    name: typeof pkg.name === 'string' ? pkg.name : undefined,
    isPrivate: pkg.private === true,
    runtime,
    dev,
    optional: new Set(keys(pkg.optionalDependencies)),
    bundled: all.some((d) => BUNDLERS.includes(d)) || BUNDLE_SCRIPT_RE.test(scriptsText),
    configText: JSON.stringify(rest),
    scriptsText,
  };
}

const inDir = (file: string, dir: string): boolean => dir === '' || file === dir || file.startsWith(`${dir}/`);

/** Whether a bare-looking specifier is really a local folder (baseUrl imports such as `components/Button`). */
function isLocalPath(repoPath: string, dir: string, name: string, cache: Map<string, boolean>): boolean {
  const key = `${dir}|${name}`;
  if (!cache.has(key)) {
    const candidates = [name, `src/${name}`, `app/${name}`].map((p) => path.join(repoPath, dir, p));
    cache.set(key, candidates.some((p) => fs.existsSync(p) || ['.ts', '.tsx', '.js', '.jsx'].some((e) => fs.existsSync(p + e))));
  }
  return cache.get(key)!;
}

/** Referenced by name in text: a quoted string, a `node_modules/<name>/` path, or a `~name` Sass import. */
function quotedIn(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:['"\`~]|node_modules/)${escaped}(?:['"\`/]|$)`, 'm').test(text);
}

/** Script commands run a package by its binary, usually its unscoped name. */
function usedInScripts(scripts: string, name: string): boolean {
  const bin = name.replace(/^@[^/]+\//, '').replace(/-cli$/, '');
  return [name, bin].some((n) => new RegExp(`(^|[\\s/'"=(&|;])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s'"@/:)&|;])`, 'm').test(scripts));
}

/**
 * A project generator holds whole source files in template strings, whose lines look like
 * imports. A syntax tree tells the two apart; it is only built for suspects.
 */
function isRealImport(file: string, content: string, spec: string): boolean {
  if (!content.includes('`') || !/\.[mc]?[jt]sx?$/.test(file)) return true;
  const names = (node: ts.Node): boolean => {
    const literal = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
      : ts.isCallExpression(node) ? node.arguments[0] : undefined;
    return (literal !== undefined && ts.isStringLiteralLike(literal) && literal.text === spec) || (ts.forEachChild(node, names) ?? false);
  };
  return names(ts.createSourceFile(file, content, ts.ScriptTarget.Latest, false));
}

/** A package name standing on its own in configuration: quoted, or a command-line argument. */
function namedIn(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[\\s'"\`=~(\\[]|node_modules/)${escaped}(?:['"\`/\\s,)\\]]|$)`, 'm').test(text);
}

const LAST_LOOK_GLOBS = ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts,vue,svelte,astro,json,jsonc,json5,yml,yaml,toml,html,php,rb,erb,py}', '**/.*rc'];

/**
 * Before a dependency is called unused, look for its name in every file: generated code,
 * tool configuration, and build scripts are not part of the import scan.
 */
async function mentionedAnywhere(repoPath: string, dir: string, names: string[]): Promise<Set<string>> {
  const left = new Set(names);
  const found = new Set<string>();
  const files = await repoGlob(LAST_LOOK_GLOBS, { cwd: repoPath, dot: true, deep: 10, ignore: [...IGNORE, '**/package.json', '**/*lock*.{json,yaml,yml}', '**/composer.lock'] });
  for (const f of files.filter((file) => inDir(file, dir)).slice(0, 8_000)) {
    if (left.size === 0) break;
    const text = readFileSafe(path.join(repoPath, f), 512_000);
    if (!text) continue;
    for (const name of left) if (text.includes(name) && namedIn(text, name)) { left.delete(name); found.add(name); }
  }
  return found;
}

export interface DependencyAnalysis {
  report: DependencyReport;
  issues: ConfigIssue[];
}

/** Check that every imported package is declared where the importing code can rely on it. */
export async function analyzeDependencies(
  repoPath: string,
  profile: RepositoryProfile,
  read: (rel: string) => string | null = (rel) => readFileSafe(path.join(repoPath, rel), 512_000),
): Promise<DependencyAnalysis> {
  const manifestFiles = (await repoGlob('**/package.json', { cwd: repoPath, ignore: IGNORE, deep: 6, suppressErrors: true }))
    .filter((f) => !/(^|\/)(fixtures?|__fixtures__|examples?|test|tests|__tests__)\//.test(f) && getSourceType(f) !== 'examples')
    .sort((a, b) => b.length - a.length);
  const manifests = manifestFiles.map((f) => readManifest(repoPath, f)).filter((m): m is Manifest => m !== null);
  const report: DependencyReport = { manifests: manifests.map((m) => m.file).reverse(), declared: 0, unlisted: [], devOnlyInProduction: [], unused: [], lockfiles: [] };
  if (manifests.length === 0) return { report, issues: [] };
  report.declared = new Set(manifests.flatMap((m) => [...m.runtime, ...m.dev])).size;

  const workspaceNames = new Set(manifests.map((m) => m.name).filter((n): n is string => Boolean(n)));
  const nearest = (file: string): Manifest | undefined => manifests.find((m) => inDir(file, m.dir));
  const ancestors = (m: Manifest): Manifest[] => manifests.filter((a) => a !== m && inDir(m.dir, a.dir));

  const extraFiles = await repoGlob(EXTRA_FILE_GLOBS, { cwd: repoPath, ignore: IGNORE, deep: 8, suppressErrors: true });
  const files = [...new Set([
    ...profile.sourceFiles, ...profile.testFiles, ...(profile.helperFiles ?? []), ...(profile.fixtureFiles ?? []),
    ...(profile.benchmarkFiles ?? []), ...extraFiles,
  ])].filter((f) => !/\.(?:py|rb|php|go|rs|java|kt|cs)$/.test(f) && getSourceType(f) !== 'examples').slice(0, 6_000);

  const unlisted = new Map<string, DependencyProblem>();
  const devOnly = new Map<string, DependencyProblem>();
  const used = new Map<Manifest, Set<string>>();
  const corpus = new Map<Manifest, string[]>();
  const localCache = new Map<string, boolean>();
  const aliases = await loadPathAliases(repoPath);
  /** `@web/lib` mapped by a tsconfig to a folder in this repository is not a package. */
  const isAliased = (file: string, spec: string): boolean => (aliases.match(file, spec) ?? [])
    .some((t) => ['', '.ts', '.tsx', '.js', '.jsx', '.d.ts', '.vue', '.json'].some((ext) => fs.existsSync(path.join(repoPath, t + ext))));

  const record = (map: Map<string, DependencyProblem>, name: string, m: Manifest, file: string, inProduction: boolean): void => {
    const key = `${m.file}|${name}`;
    const p = map.get(key) ?? { name, manifest: m.file, files: [], inProduction: false };
    if (p.files.length < 5) p.files.push(file);
    p.inProduction ||= inProduction;
    map.set(key, p);
  };

  for (const file of files) {
    const m = nearest(file);
    if (!m) continue;
    const content = read(file);
    if (!content) continue;
    if (!corpus.has(m)) corpus.set(m, []);
    corpus.get(m)!.push(content);
    const uses = TEXT_ONLY_RE.test(file) ? [] : extractPackageImports(content);
    if (uses.length === 0) continue;
    const ups = ancestors(m);
    const sourceType = getSourceType(file);
    const isProduction = sourceType === 'production' && !/\.(?:stories|story)\.[jt]sx?$/.test(file);
    for (const { name, typeOnly, spec } of uses) {
      if (isAliased(file, spec)) continue;
      if (!used.has(m)) used.set(m, new Set());
      used.get(m)!.add(name);
      for (const a of ups) { if (!used.has(a)) used.set(a, new Set()); used.get(a)!.add(name); }
      if (name === m.name || workspaceNames.has(name)) continue;
      const runtimeVisible = m.runtime.has(name) || ups.some((a) => a.runtime.has(name));
      const devVisible = m.dev.has(name) || ups.some((a) => a.dev.has(name));
      if (!runtimeVisible && !devVisible) {
        if (!typeOnly && !isLocalPath(repoPath, m.dir, name, localCache) && sourceType !== 'fixtures' && isRealImport(file, content, spec)) record(unlisted, name, m, file, isProduction);
      } else if (!runtimeVisible && isProduction && !typeOnly && !m.bundled && !ups.some((a) => a.bundled)) {
        record(devOnly, name, m, file, true);
      }
    }
  }

  for (const m of manifests) {
    const usedHere = used.get(m) ?? new Set<string>();
    const text = [...(corpus.get(m) ?? []), m.configText].join('\n');
    if (!corpus.has(m)) continue; // no code of its own: a tooling-only or meta package
    const declared = [...m.runtime, ...m.dev];
    const isNativeApp = m.runtime.has('expo') || m.runtime.has('react-native');
    for (const name of m.runtime) {
      if ((isNativeApp && AUTOLINKED.test(name)) || m.optional.has(name)) continue;
      if (usedHere.has(name) || IMPLICIT_RUNTIME.test(name) || usedInScripts(m.scriptsText, name) || quotedIn(text, name)) continue;
      // A peer of a declared plugin: `@langchain/langgraph` for `@langchain/langgraph-checkpoint-mongodb`
      if (declared.some((d) => d !== name && d.startsWith(`${name}-`))) continue;
      report.unused.push({ name, manifest: m.file });
    }
    const suspects = report.unused.filter((u) => u.manifest === m.file).map((u) => u.name);
    if (suspects.length === 0) continue;
    const mentioned = await mentionedAnywhere(repoPath, m.dir, suspects);
    report.unused = report.unused.filter((u) => u.manifest !== m.file || !mentioned.has(u.name));
  }

  report.unlisted = [...unlisted.values()].sort((a, b) => Number(b.inProduction) - Number(a.inProduction) || b.files.length - a.files.length);
  report.devOnlyInProduction = [...devOnly.values()].sort((a, b) => b.files.length - a.files.length);
  return { report, issues: dependencyIssues(report, profile.packageManager) };
}

const MAX_ISSUES_PER_KIND = 6;

type PmAction = 'add' | 'addDev' | 'toProd' | 'remove';
const PM_COMMANDS: Record<'npm' | 'yarn' | 'pnpm' | 'bun', Record<PmAction, string>> = {
  npm:  { add: 'npm install', addDev: 'npm install -D', toProd: 'npm install --save-prod', remove: 'npm uninstall' },
  yarn: { add: 'yarn add', addDev: 'yarn add -D', toProd: 'yarn add', remove: 'yarn remove' },
  pnpm: { add: 'pnpm add', addDev: 'pnpm add -D', toProd: 'pnpm add --save-prod', remove: 'pnpm remove' },
  bun:  { add: 'bun add', addDev: 'bun add -d', toProd: 'bun add', remove: 'bun remove' },
};

/** The install command for a manifest, run from its own folder. */
function pmFix(pm: PackageManager, action: PmAction, manifest: string, names: string[], label: string): QuickFix {
  const tool = pm === 'yarn' || pm === 'pnpm' || pm === 'bun' ? pm : 'npm';
  const dir = path.posix.dirname(manifest);
  const cmd = `${PM_COMMANDS[tool][action]} ${names.join(' ')}`;
  const moveFirst = action === 'toProd' && (tool === 'yarn' || tool === 'bun') ? `${PM_COMMANDS[tool].remove} ${names.join(' ')} && ` : '';
  return { label, language: 'bash', content: dir === '.' ? `${moveFirst}${cmd}` : `cd ${dir} && ${moveFirst}${cmd}` };
}

function dependencyIssues(report: DependencyReport, pm: PackageManager = 'npm'): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  for (const p of report.unlisted.slice(0, MAX_ISSUES_PER_KIND)) {
    issues.push(issue(
      p.inProduction ? 'high' : 'medium', p.inProduction ? 0.8 : 0.7, 'dependencies',
      `\`${p.name}\` is imported but not declared in ${p.manifest}`,
      `${p.files.length} file(s) import \`${p.name}\`, but no package.json they can rely on lists it. It only resolves because another package happens to install it, and breaks under pnpm, a clean install, or when that package drops it.`,
      `Add \`${p.name}\` to ${p.inProduction ? '`dependencies`' : '`devDependencies`'} in ${p.manifest}.`,
      { filePath: p.files[0], affectedFiles: p.files, evidence: p.files.map((f) => `Imported in ${f}`),
        fix: pmFix(pm, p.inProduction ? 'add' : 'addDev', p.manifest, [p.name], 'Declare it'),
        whyDoctorDevBelievesThis: 'The import was matched against every package.json from the file up to the repository root, and workspace package names.' },
    ));
  }
  if (report.unlisted.length > MAX_ISSUES_PER_KIND) {
    const rest = report.unlisted.slice(MAX_ISSUES_PER_KIND);
    issues.push(issue('medium', 0.6, 'dependencies', `${rest.length} more undeclared package(s) are imported`,
      `Also imported without being declared: ${rest.slice(0, 10).map((p) => `\`${p.name}\``).join(', ')}.`,
      'Declare each package in the package.json closest to the code that imports it.',
      { evidence: rest.slice(0, 10).map((p) => `${p.name} — ${p.files[0]}`) }));
  }
  for (const p of report.devOnlyInProduction.slice(0, MAX_ISSUES_PER_KIND)) {
    issues.push(issue(
      'high', 0.7, 'dependencies',
      `Runtime code imports \`${p.name}\`, which is only a devDependency`,
      `${p.files.length} production file(s) import \`${p.name}\`, but ${p.manifest} lists it under \`devDependencies\`. A production install (\`npm ci --omit=dev\`, \`NODE_ENV=production\`) leaves it out and the app crashes on startup.`,
      `Move \`${p.name}\` from \`devDependencies\` to \`dependencies\` in ${p.manifest}.`,
      { filePath: p.files[0], affectedFiles: p.files, evidence: p.files.map((f) => `Imported in ${f}`),
        fix: pmFix(pm, 'toProd', p.manifest, [p.name], 'Move it to dependencies'),
        whyUncertain: 'Safe if production installs include devDependencies, or if a bundler not detected here inlines the package.' },
    ));
  }
  const byManifest = new Map<string, string[]>();
  for (const u of report.unused) byManifest.set(u.manifest, [...(byManifest.get(u.manifest) ?? []), u.name]);
  for (const [manifest, names] of byManifest) {
    issues.push(issue(
      'low', 0.5, 'dependencies',
      `${names.length} runtime dependenc${names.length === 1 ? 'y' : 'ies'} in ${manifest} appear${names.length === 1 ? 's' : ''} unused`,
      `Nothing imports or references ${names.slice(0, 8).map((n) => `\`${n}\``).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}. Unused dependencies slow installs, widen the attack surface, and draw needless security alerts.`,
      `Confirm each is unused, then remove it with \`npm uninstall <name>\` in the folder of ${manifest}.`,
      { filePath: manifest, evidence: names.slice(0, 12).map((n) => `${n}: not imported, not in scripts or config`),
        fix: pmFix(pm, 'remove', manifest, names, 'Remove after confirming'),
        whyUncertain: 'Packages loaded by name at runtime (plugins, drivers, CLI tools) can look unused to static analysis.' },
    ));
  }
  return issues;
}
