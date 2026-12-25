import { splitCallArgs, stringLiteral } from '../utils/code';
import type { ModuleResolver } from './importGraph';
import type { RouteInfo } from '../types';

// A router file defines `POST /login`; the application serves `POST /api/auth/login`.
// This module finds where routers are mounted (Express, Koa, Hono, Fastify, NestJS,
// FastAPI, Flask) and rewrites each route to the path clients and tests really call.

interface Mount {
  fromFile: string;
  /** Router variable the mount was made on; undefined when unknown */
  fromRouter?: string;
  prefix: string;
  toFile: string;
  /** Set when the mounted router is a variable of the same file */
  toRouter?: string;
}

const join = (a: string, b: string): string => {
  const joined = `${a.replace(/\/+$/, '')}/${b.replace(/^\/+/, '')}`.replace(/\/{2,}/g, '/');
  return joined.length > 1 ? joined.replace(/\/$/, '') : '/';
};

/** Local name → module specifier (and exported name) for a JavaScript file's imports. */
function jsImports(text: string): Map<string, { spec: string; name: string }> {
  const out = new Map<string, { spec: string; name: string }>();
  const named = (list: string, spec: string, sep: RegExp): void => {
    for (const part of list.split(',')) {
      const [name, alias] = part.trim().replace(/^type\s+/, '').split(sep).map((s) => s.trim());
      if (name) out.set(alias || name, { spec, name });
    }
  };
  for (const m of text.matchAll(/import\s+(?:(\w+)\s*,?\s*)?(?:\{([^{}]{0,5000})\}|\*\s+as\s+(\w+))?\s*from\s*['"]([^'"]+)['"]/g)) {
    if (m[1]) out.set(m[1], { spec: m[4], name: 'default' });
    if (m[2]) named(m[2], m[4], /\s+as\s+/);
    if (m[3]) out.set(m[3], { spec: m[4], name: '*' });
  }
  for (const m of text.matchAll(/(?:const|let|var)\s+(?:(\w+)|\{([^{}]{0,5000})\})\s*(?::[^=]{1,200})?=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (m[1]) out.set(m[1], { spec: m[3], name: 'default' });
    if (m[2]) named(m[2], m[3], /\s*:\s*/);
  }
  return out;
}

/** Local name → dotted module for a Python file's imports, trying `from a import b` as module `a.b`. */
function pyImports(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(?:\(([^()]{0,5000})\)|([^\n#]+))/gm)) {
    for (const part of (m[2] ?? m[3]).split(',')) {
      const [name, alias] = part.trim().split(/\s+as\s+/);
      if (name) out.set((alias ?? name).trim(), [m[1].endsWith('.') ? `${m[1]}${name}` : `${m[1]}.${name}`, m[1]]);
    }
  }
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([\w.]+)(?:[ \t]+as[ \t]+(\w+))?/gm)) out.set(m[2] ?? m[1], [m[1]]);
  return out;
}

/** Follow a name through barrel files (`export { default as x } from './x'`) to the file defining it. */
function followExport(file: string, name: string, read: (f: string) => string | null, resolver: ModuleResolver, depth = 0): string {
  const text = depth < 4 ? read(file) ?? '' : '';
  for (const m of text.matchAll(/export\s*\{([^{}]{0,5000})\}\s*from\s*['"]([^'"]+)['"]/g)) {
    const hit = m[1].split(',').map((p) => p.trim().split(/\s+as\s+/)).find(([n, alias]) => (alias ?? n) === name);
    const target = hit && resolver.resolve(file, m[2]);
    if (hit && target) return followExport(target, hit[0], read, resolver, depth + 1);
  }
  const imported = new RegExp(`export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*;?(?!\\s*from)|module\\.exports\\s*=\\s*\\{[^}]*\\b${name}\\b`).test(text) ? jsImports(text).get(name) : undefined;
  const target = imported && resolver.resolve(file, imported.spec);
  return target ? followExport(target, imported.name, read, resolver, depth + 1) : file;
}

function jsMounts(file: string, text: string, read: (f: string) => string | null, resolver: ModuleResolver): Mount[] {
  const mounts: Mount[] = [];
  const imports = jsImports(text);
  const localRouters = new Set([...text.matchAll(/(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:new\s+)?(?:\w+\.)?(?:Router|Hono|router|fastify|express)\s*(?:<[^>]*>)?\(/g)].map((m) => m[1]));

  const target = (arg: string): Pick<Mount, 'toFile' | 'toRouter'> | null => {
    const inline = arg.match(/^(?:\(?\s*(?:await\s+)?(?:require|import)\(\s*['"]([^'"]+)['"]\s*\))/);
    if (inline) {
      const hit = resolver.resolve(file, inline[1]);
      return hit ? { toFile: hit } : null;
    }
    const head = arg.match(/^(\w+)(?:\.(\w+))?/);
    if (!head) return null;
    const imported = imports.get(head[1]);
    if (imported) {
      const hit = resolver.resolve(file, imported.spec);
      return hit ? { toFile: followExport(hit, imported.name === '*' ? head[2] ?? 'default' : imported.name, read, resolver) } : null;
    }
    return localRouters.has(head[1]) ? { toFile: file, toRouter: head[1] } : null;
  };

  for (const m of text.matchAll(/(\w+)\s*\.\s*(use|route|register|mount)\s*(?=\()/g)) {
    const call = splitCallArgs(text, (m.index ?? 0) + m[0].length);
    if (!call || call.args.length === 0) continue;
    const first = stringLiteral(call.args[0]);
    if (m[2] === 'route' && (first === null || call.args.length < 2)) continue; // Express `.route('/x').get()`
    const option = m[2] === 'register' ? call.args[1]?.match(/prefix\s*:\s*['"`]([^'"`]*)['"`]/)?.[1] : undefined;
    const prefix = first ?? option ?? '';
    for (const arg of first === null ? call.args : call.args.slice(1)) {
      const to = target(arg);
      if (to) mounts.push({ fromFile: file, fromRouter: m[1], prefix, ...to });
    }
  }
  // Route tables: [{ path: '/auth', route: authRoute }].forEach((r) => router.use(r.path, r.route))
  for (const m of text.matchAll(/path\s*:\s*['"`](\/[^'"`]*)['"`]\s*,\s*(?:route|router|routes|handler)\s*:\s*(\w+)/g)) {
    const to = target(m[2]);
    if (to) mounts.push({ fromFile: file, prefix: m[1], ...to });
  }
  return mounts;
}

function pyMounts(file: string, text: string, resolver: ModuleResolver, constant: (name: string) => string | undefined): Mount[] {
  const mounts: Mount[] = [];
  const imports = pyImports(text);
  // for module in (users, items): app.include_router(module.router, prefix=API)
  const listOf = (source: string): string[] => source.replace(/#.*$/gm, '').split(',').map((s) => s.trim()).filter(Boolean);
  const lists = new Map([...text.matchAll(/^(\w+)\s*(?::[^=\n]+)?=\s*[[(]([^\])]*)[\])]/gm)].map((m) => [m[1], listOf(m[2])]));
  const loops = new Map([...text.matchAll(/for\s+(\w+)\s+in\s+(?:[[(]([^\])]*)[\])]|(\w+)\s*:)/g)].map((m) => [m[1], m[3] ? lists.get(m[3]) ?? [] : listOf(m[2])]));
  for (const m of text.matchAll(/(\w+)\s*\.\s*(?:include_router|register_blueprint)\s*(?=\()/g)) {
    const call = splitCallArgs(text, (m.index ?? 0) + m[0].length);
    if (!call || call.args.length === 0) continue;
    const raw = call.args.find((a) => /^(?:prefix|url_prefix)\s*=/.test(a))?.replace(/^\w+\s*=\s*/, '');
    const prefix = raw === undefined ? '' : stringLiteral(raw) ?? constant(raw.split('.').pop() ?? raw) ?? '';
    const [head, attribute] = call.args[0].split('.');
    for (const name of loops.get(head) ?? [head]) {
      const modules = imports.get(name);
      const hit = modules?.map((mod) => resolver.resolve(file, mod)).find((f): f is string => Boolean(f));
      if (hit) mounts.push({ fromFile: file, fromRouter: m[1], prefix, toFile: hit, toRouter: undefined });
      else if (!modules && new RegExp(`^${name}\\s*=\\s*(?:\\w+\\.)?(?:APIRouter|Blueprint)\\(`, 'm').test(text)) {
        mounts.push({ fromFile: file, fromRouter: m[1], prefix, toFile: file, toRouter: attribute ? undefined : name });
      }
    }
  }
  return mounts;
}

/** Prefix a router declares on itself: `APIRouter(prefix="/x")`, `new Router({ prefix: '/x' })`. */
function ownPrefix(text: string, router: string | undefined): string {
  if (!router || !/^\w+$/.test(router)) return '';
  const m = new RegExp(`\\b${router}\\s*(?::[^=\\n]+)?=\\s*(?:new\\s+)?(?:\\w+\\.)?(?:APIRouter|Blueprint|Router)\\s*(?=\\()`).exec(text);
  const call = m && splitCallArgs(text, m.index + m[0].length);
  return call?.args.join(',').match(/(?:url_)?prefix\s*[:=]\s*['"`]([^'"`]*)['"`]/)?.[1] ?? '';
}

/**
 * Rewrite routes to the full path they are served at. `localPath` keeps what the source
 * says; a route whose router is never visibly mounted keeps its path and gets no localPath.
 */
export function resolveRouteMounts(routes: RouteInfo[], files: string[], read: (rel: string) => string | null, resolver: ModuleResolver): RouteInfo[] {
  if (routes.length === 0) return routes;
  const constants = new Map<string, string>();
  const mounts: Mount[] = [];
  let nestPrefix = '';
  const pyFiles = files.filter((f) => f.endsWith('.py'));
  for (const file of pyFiles) {
    for (const m of (read(file) ?? '').matchAll(/^[ \t]*([A-Z][A-Z0-9_]*)\s*(?::[^=\n]+)?=\s*['"](\/[^'"\n]*)['"]/gm)) constants.set(m[1], m[2]);
  }
  for (const file of files) {
    const text = read(file);
    if (!text) continue;
    if (file.endsWith('.py')) {
      if (/include_router|register_blueprint/.test(text)) mounts.push(...pyMounts(file, text, resolver, (n) => constants.get(n)));
    } else if (/\.[mc]?[jt]sx?$/.test(file)) {
      if (/\.(?:use|route|register|mount)\s*\(|path\s*:/.test(text)) mounts.push(...jsMounts(file, text, read, resolver));
      nestPrefix ||= text.match(/\.setGlobalPrefix\(\s*['"`]([^'"`]+)/)?.[1] ?? '';
    }
  }

  const prefixes = (file: string, router: string | undefined, seen: Set<string>): string[] => {
    const key = `${file}|${router ?? ''}`;
    if (seen.has(key)) return [];
    const next = new Set(seen).add(key);
    const local = mounts.filter((m) => m.toFile === file && m.toRouter !== undefined && m.toRouter === router);
    const incoming = local.length > 0 ? local : mounts.filter((m) => m.toFile === file && m.toRouter === undefined && m.fromFile !== file);
    if (incoming.length === 0) return [''];
    return [...new Set(incoming.flatMap((m) => prefixes(m.fromFile, m.fromRouter, next)
      .map((p) => join(join(p, m.fromFile === file ? '' : ownPrefix(read(m.fromFile) ?? '', m.fromRouter)), m.prefix))))];
  };

  return routes.map((route): RouteInfo => {
    if (route.router === '@Controller') return nestPrefix ? { ...route, path: join(nestPrefix.startsWith('/') ? nestPrefix : `/${nestPrefix}`, route.path), localPath: route.path } : route;
    const own = ownPrefix(read(route.filePath) ?? '', route.router);
    const all = prefixes(route.filePath, route.router, new Set()).map((p) => join(join(p, own), route.path));
    const [full, ...others] = all.length > 0 ? all : [route.path];
    if (full === join('', route.path) && others.length === 0) return route;
    return { ...route, path: full, localPath: route.path, ...(others.length > 0 ? { otherPaths: others.slice(0, 5) } : {}) };
  });
}
