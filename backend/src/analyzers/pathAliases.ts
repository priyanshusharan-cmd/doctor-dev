import path from 'node:path';
import { parseJsonc } from '../utils/jsonc';
import { repoGlob } from '../utils/repoFiles';
import { parseJsonSafe, readFileSafe } from '../utils/security';

// Import aliases: tsconfig/jsconfig `paths` and `baseUrl`, and package.json `imports`.
// Each applies only to files under the config that declares it, so a monorepo's
// `mobile/tsconfig.json` can map `@web/*` without affecting the other packages.

interface CompilerConfig { extends?: string | string[]; compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } }

interface Alias {
  /** Folder whose files may use the alias ('' for the repository root) */
  dir: string;
  prefix: string;
  suffix: string;
  wildcard: boolean;
  targets: string[];
}

export interface PathAliases {
  /** Repo-relative paths an aliased specifier may point to; null when no alias matches. */
  match(fromFile: string, spec: string): string[] | null;
}

const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**'];
const dirOf = (file: string): string => (path.posix.dirname(file) === '.' ? '' : path.posix.dirname(file));
const within = (file: string, dir: string): boolean => dir === '' || file.startsWith(`${dir}/`);

/** `paths` of a config, following relative `extends`; each result keeps the folder its targets are relative to. */
function pathsOf(repoPath: string, file: string, depth = 0): { base: string; paths: Record<string, string[]> } | null {
  const config = parseJsonc<CompilerConfig>(readFileSafe(path.join(repoPath, file)) ?? '');
  if (!config || typeof config !== 'object') return null;
  const options = config.compilerOptions ?? {};
  const base = path.posix.join(dirOf(file), options.baseUrl ?? '.');
  if (options.paths && typeof options.paths === 'object') return { base, paths: options.paths };
  if (depth < 4) {
    for (const parent of [config.extends ?? []].flat()) {
      if (typeof parent !== 'string' || !parent.startsWith('.')) continue;
      const target = path.posix.join(dirOf(file), parent.endsWith('.json') ? parent : `${parent}.json`);
      const inherited = pathsOf(repoPath, target, depth + 1);
      if (inherited) return inherited;
    }
  }
  // baseUrl on its own makes every folder under it importable by bare name
  return options.baseUrl ? { base, paths: { '*': ['*'] } } : null;
}

/** Read every alias declared in the repository. */
export async function loadPathAliases(repoPath: string): Promise<PathAliases> {
  const aliases: Alias[] = [];
  const add = (dir: string, base: string, pattern: string, targets: string[]): void => {
    const star = pattern.indexOf('*');
    aliases.push({
      dir,
      prefix: star < 0 ? pattern : pattern.slice(0, star),
      suffix: star < 0 ? '' : pattern.slice(star + 1),
      wildcard: star >= 0,
      targets: targets.filter((t) => typeof t === 'string').map((t) => path.posix.join(base, t)),
    });
  };

  const configs = await repoGlob(['**/tsconfig*.json', '**/jsconfig.json'], { cwd: repoPath, ignore: IGNORE, deep: 5 });
  for (const file of configs.slice(0, 200)) {
    const found = pathsOf(repoPath, file);
    if (!found) continue;
    for (const [pattern, targets] of Object.entries(found.paths)) if (Array.isArray(targets)) add(dirOf(file), found.base, pattern, targets);
  }

  const packages = await repoGlob(['package.json', '**/package.json'], { cwd: repoPath, ignore: IGNORE, deep: 5 });
  for (const file of packages.slice(0, 200)) {
    const imports = parseJsonSafe<{ imports?: Record<string, unknown> }>(readFileSafe(path.join(repoPath, file)) ?? '')?.imports;
    if (!imports || typeof imports !== 'object') continue;
    for (const [pattern, target] of Object.entries(imports)) {
      const value = typeof target === 'string' ? target
        : target && typeof target === 'object' ? Object.values(target as Record<string, unknown>).find((v): v is string => typeof v === 'string') : undefined;
      if (value) add(dirOf(file), dirOf(file), pattern, [value]);
    }
  }
  // The closest config wins, then the most specific pattern, as TypeScript resolves them
  aliases.sort((a, b) => b.dir.length - a.dir.length || b.prefix.length - a.prefix.length);

  return {
    match(fromFile, spec) {
      for (const a of aliases) {
        if (!within(fromFile, a.dir)) continue;
        if (!a.wildcard) {
          if (spec === a.prefix) return a.targets;
          continue;
        }
        if (!spec.startsWith(a.prefix) || !spec.endsWith(a.suffix) || spec.length < a.prefix.length + a.suffix.length) continue;
        const rest = spec.slice(a.prefix.length, spec.length - a.suffix.length);
        return a.targets.map((t) => t.replace('*', rest));
      }
      return null;
    },
  };
}
