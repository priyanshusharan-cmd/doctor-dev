import path from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { repoGlob } from '../utils/repoFiles';
import { readFileSafe } from '../utils/security';

// Every way a Python project declares what it depends on: pyproject.toml (PEP 621, dependency
// groups, Poetry, uv, PDM, Hatch), requirements files, setup.py, setup.cfg, and Pipfile.

export interface PythonManifest {
  /** Folder whose code relies on it, '' for the repository root */
  dir: string;
  /** File to add a missing dependency to */
  file: string;
  files: string[];
  /** Installed with the project, extras included */
  runtime: Set<string>;
  dev: Set<string>;
  /** Names in an extra: declared, but only installed on request */
  extras: Set<string>;
  /** Names of the project itself */
  names: Set<string>;
  /** Requirements fixed to one exact version */
  pinned: number;
  /** Dependencies come from code this parser cannot follow */
  dynamic: boolean;
}

const IGNORE = ['**/node_modules/**', '**/.git/**', '**/.venv/**', '**/venv/**', '**/site-packages/**', '**/vendor/**', '**/{examples,example,fixtures,docs,doc,tests,test,templates}/**'];
const DEV_NAME_RE = /(?:^|[-_./])(?:dev(?:elop(?:ment)?)?|tests?|testing|lint\w*|docs?|ci|typing|mypy|style|format\w*|build|release|tools?|benchmarks?)(?:[-_./]|$)/i;

/** PEP 503: `Flask_SQLAlchemy` and `flask-sqlalchemy` are the same package. */
export const normalizeName = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

/** Package name of a requirement: `uvicorn[standard]>=0.30; python_version > "3.8"` → `uvicorn`. */
export function requirementName(line: string): string | null {
  const text = line.trim();
  if (/^(?:[-#]|\.{0,2}\/|https?:|git\+)/.test(text)) {
    const name = text.match(/#egg=([\w.-]+)/)?.[1] ?? text.match(/\/([\w.-]+?)(?:\.git)?(?:@[\w./-]+)?$/)?.[1];
    return name ? normalizeName(name) : null;
  }
  const name = text.match(/^([A-Za-z0-9][\w.-]*)/)?.[1];
  return name ? normalizeName(name) : null;
}

type Table = Record<string, unknown>;
const table = (value: unknown): Table => (value && typeof value === 'object' && !Array.isArray(value) ? value as Table : {});
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

function readPyproject(text: string, m: PythonManifest): void {
  let doc: Table;
  try {
    doc = parseToml(text) as Table;
  } catch {
    m.dynamic = true;
    return;
  }
  const add = (set: Set<string>, list: string[]): void => { for (const r of list) { const n = requirementName(r); if (n) set.add(n); if (r.includes('==')) m.pinned++; } };
  const project = table(doc.project);
  if (typeof project.name === 'string') m.names.add(normalizeName(project.name));
  add(m.runtime, strings(project.dependencies));
  for (const [name, list] of Object.entries(table(project['optional-dependencies']))) add(DEV_NAME_RE.test(name) ? m.dev : m.extras, strings(list));
  for (const list of Object.values(table(doc['dependency-groups']))) add(m.dev, strings(list));

  const tool = table(doc.tool);
  const poetry = table(tool.poetry);
  if (typeof poetry.name === 'string') m.names.add(normalizeName(poetry.name));
  for (const [name, spec] of Object.entries(table(poetry.dependencies))) (table(spec).optional === true ? m.extras : m.runtime).add(normalizeName(name));
  for (const name of Object.keys(table(poetry['dev-dependencies']))) m.dev.add(normalizeName(name));
  for (const [group, body] of Object.entries(table(poetry.group))) {
    // Poetry installs every group unless it is told not to, so only development-like ones are development
    for (const name of Object.keys(table(table(body).dependencies))) (DEV_NAME_RE.test(group) ? m.dev : m.runtime).add(normalizeName(name));
  }
  add(m.dev, strings(table(tool.uv)['dev-dependencies']));
  for (const list of Object.values(table(table(tool.pdm)['dev-dependencies']))) add(m.dev, strings(list));
  for (const env of Object.values(table(table(tool.hatch).envs))) add(m.dev, [...strings(table(env).dependencies), ...strings(table(env)['extra-dependencies'])]);
  m.runtime.delete('python');
  if (strings(project.dynamic).includes('dependencies') && m.runtime.size === 0) m.dynamic = true;
}

/** Lists in setup.py that are written out in full; anything computed marks the manifest dynamic. */
function readSetupPy(text: string, m: PythonManifest): void {
  const name = text.match(/\bname\s*=\s*['"]([\w.-]+)['"]/)?.[1];
  if (name) m.names.add(normalizeName(name));
  const list = (source: string): string[] => [...source.replace(/#.*$/gm, '').matchAll(/(['"])([A-Za-z0-9][^'"]*)\1/g)].map((x) => requirementName(x[2])).filter((n): n is string => n !== null);
  const requires = text.match(/\binstall_requires\s*=\s*(\[[\s\S]*?\]|\w[^\n]*)/)?.[1];
  if (requires?.startsWith('[')) for (const n of list(requires)) m.runtime.add(n);
  else if (requires) m.dynamic = true;
  const extras = text.match(/\bextras_require\s*=\s*\{([\s\S]*?)\n\s*\}/)?.[1] ?? '';
  for (const n of list(extras)) m.extras.add(n);
  // Names assigned to variables that the call uses: `testing_deps = ["pytest"]`
  for (const v of text.matchAll(/^(\w+)\s*=\s*\[([\s\S]*?)\]/gm)) for (const n of list(v[2])) (DEV_NAME_RE.test(v[1].replace(/_/g, '-')) ? m.dev : m.extras).add(n);
}

function readSetupCfg(text: string, m: PythonManifest): void {
  const section = (name: string): string => text.match(new RegExp(`^\\[${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]\\n([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm'))?.[1] ?? '';
  const values = (body: string, key: string): string[] => (body.match(new RegExp(`^${key}\\s*=\\s*([^\\n]*(?:\\n[ \\t]+[^\\n]*)*)`, 'm'))?.[1] ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  for (const r of values(section('options'), 'install_requires')) { const n = requirementName(r); if (n) m.runtime.add(n); }
  for (const line of section('options.extras_require').split('\n')) { const n = requirementName(line.replace(/^[\w-]+\s*=\s*/, '')); if (n) m.extras.add(n); }
}

/** A requirements file, following `-r other.txt`. */
function readRequirements(repoPath: string, file: string, into: Set<string>, seen = new Set<string>()): void {
  if (seen.has(file) || file.startsWith('..')) return;
  seen.add(file);
  for (const line of (readFileSafe(path.join(repoPath, file), 500_000) ?? '').split('\n')) {
    const include = line.match(/^\s*(?:-r|--requirement)[\s=]+(\S+)/)?.[1];
    if (include) { readRequirements(repoPath, path.posix.join(path.posix.dirname(file), include), into, seen); continue; }
    if (/^\s*(?:$|#|-(?!e\s))/.test(line)) continue;
    const name = requirementName(line);
    if (name) into.add(normalizeName(name));
  }
}

const isRequirements = (file: string): boolean => /(?:^|\/)(?:[\w.-]*requirements[\w.-]*\.(?:txt|in)|requirements\/[\w.-]+\.(?:txt|in))$/i.test(file);

/** Every Python manifest folder in the repository, deepest first. */
export async function readPythonManifests(repoPath: string): Promise<PythonManifest[]> {
  const files = (await repoGlob(['**/pyproject.toml', '**/setup.py', '**/setup.cfg', '**/Pipfile', '**/*requirements*.{txt,in}', '**/requirements/*.{txt,in}', '**/environment.{yml,yaml}'], { cwd: repoPath, deep: 5, ignore: IGNORE })).sort();
  const byDir = new Map<string, PythonManifest>();
  for (const file of files) {
    const folder = path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file);
    const dir = isRequirements(file) ? folder.replace(/(?:^|\/)(?:requirements|reqs|deps)$/, '') : folder;
    const m = byDir.get(dir) ?? { dir, file, files: [], runtime: new Set<string>(), dev: new Set<string>(), extras: new Set<string>(), names: new Set<string>(), pinned: 0, dynamic: false };
    byDir.set(dir, m);
    m.files.push(file);
    const text = readFileSafe(path.join(repoPath, file), 1_000_000) ?? '';
    const base = path.posix.basename(file);
    if (base === 'pyproject.toml') readPyproject(text, m);
    else if (base === 'setup.py') readSetupPy(text, m);
    else if (base === 'setup.cfg') readSetupCfg(text, m);
    else if (base === 'Pipfile') {
      try {
        const doc = parseToml(text) as Table;
        for (const n of Object.keys(table(doc.packages))) m.runtime.add(normalizeName(n));
        for (const n of Object.keys(table(doc['dev-packages']))) m.dev.add(normalizeName(n));
      } catch {
        m.dynamic = true;
      }
    } else if (/^environment\./.test(base)) {
      for (const x of text.matchAll(/^[ \t]*-\s*(?:[\w-]+::)?([A-Za-z][\w.-]*)/gm)) m.runtime.add(normalizeName(x[1]));
    } else {
      m.pinned += text.match(/^[\w.[\],-]+\s*==/gm)?.length ?? 0;
      readRequirements(repoPath, file, DEV_NAME_RE.test(file.slice(dir.length).replace(/requirements/i, '')) ? m.dev : m.runtime);
    }
  }
  // Where a maintainer would add a dependency: the file that already lists the runtime ones
  for (const m of byDir.values()) {
    m.file = m.files.find((f) => f.endsWith('pyproject.toml') && /^[ \t]*(?:dependencies\s*=|\[tool\.poetry\.dependencies\])/m.test(readFileSafe(path.join(repoPath, f)) ?? ''))
      ?? m.files.find((f) => /(?:^|\/)requirements(?:\/(?:base|common|main|production))?\.txt$/.test(f)) ?? m.files.find((f) => isRequirements(f) && !DEV_NAME_RE.test(f.slice(m.dir.length).replace(/requirements/i, ''))) ?? m.files.find((f) => /setup\.(?:py|cfg)$|Pipfile$/.test(f)) ?? m.files[0];
    for (const n of m.runtime) { m.dev.delete(n); m.extras.delete(n); }
  }
  return [...byDir.values()].filter((m) => m.runtime.size + m.dev.size + m.extras.size > 0 || m.names.size > 0).sort((a, b) => b.dir.length - a.dir.length);
}

/** Names in poetry.lock, uv.lock, and Pipfile.lock: everything installed, direct or not. */
export function lockedPackages(repoPath: string, dirs: string[]): { names: Set<string>; file?: string } {
  const names = new Set<string>();
  let file: string | undefined;
  for (const dir of new Set([...dirs, ''])) {
    for (const lock of ['uv.lock', 'poetry.lock', 'pdm.lock', 'Pipfile.lock']) {
      const text = readFileSafe(path.join(repoPath, dir, lock), 10_000_000);
      if (!text) continue;
      file ??= path.posix.join(dir, lock);
      const found = lock === 'Pipfile.lock' ? text.matchAll(/^\s{8}"([\w.-]+)": \{/gm) : text.matchAll(/^name = "([^"]+)"/gm);
      for (const m of found) names.add(normalizeName(m[1]));
    }
  }
  return { names, file };
}
