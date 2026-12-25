import path from 'node:path';
import { callReader, stringLiteral } from '../../utils/code';
import { getSourceType } from '../codeAnalyzer';
import { blockEnd, lineIndex } from './shared';
import type { RouteInfo } from '../../types';

// Laravel, Symfony, and Slim routes. Laravel nests groups that add a path and a name prefix,
// so a route's real URL depends on every group around it.

const join = (...parts: string[]): string => `/${parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`;
/** Actions of `Route::resource`, with the ones that only show an HTML form left out. */
const RESOURCE_ACTIONS: Array<[action: string, method: string, member: boolean]> = [
  ['index', 'GET', false], ['store', 'POST', false], ['show', 'GET', true], ['update', 'PUT', true], ['destroy', 'DELETE', true],
];

/** The repository's PHP files, and a way to read them. */
export interface PhpSources { files: string[]; read: (file: string) => string }

interface Group { from: number; to: number; prefix: string; name: string; controller?: string }

/** `UserController::class` → the file that declares it, using the `use` statement for its namespace. */
export function controllerFinder(text: string, files: string[]): (name: string | undefined) => string | undefined {
  const imports = new Map<string, string>();
  for (const m of text.matchAll(/^[ \t]*use\s+([\w\\]+?)(?:\s+as\s+(\w+))?\s*;/gm)) imports.set(m[2] ?? m[1].split('\\').pop()!, m[1]);
  for (const m of text.matchAll(/^[ \t]*use\s+([\w\\]+)\\\{([^}]*)\}\s*;/gm)) {
    for (const part of m[2].split(',')) { const [name, alias] = part.trim().split(/\s+as\s+/); if (name) imports.set(alias ?? name.split('\\').pop()!, `${m[1]}\\${name}`); }
  }
  return (name) => {
    if (!name) return undefined;
    const [head, ...rest] = name.replace(/^\\/, '').split('\\');
    const full = [imports.get(head) ?? head, ...rest].join('/').replace(/\\/g, '/');
    // PSR-4 maps a namespace prefix to a folder, so compare from the class name backwards
    const parts = full.split('/');
    for (let i = Math.min(1, parts.length - 1); i < parts.length; i++) {
      const suffix = `/${parts.slice(i).join('/')}.php`;
      const hits = files.filter((f) => `/${f}`.endsWith(suffix));
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) return undefined;
    }
    return undefined;
  };
}

/** The chain of calls that leads to `->group(`, back to `Route::`. */
function chainBefore(text: string, at: number): string {
  const near = text.slice(Math.max(0, at - 2_000), at);
  const start = near.lastIndexOf('Route::');
  return start < 0 || /;\s*\n/.test(near.slice(start)) ? '' : near.slice(start);
}

function laravelGroups(text: string, code: string): Group[] {
  const groups: Group[] = [];
  for (const m of code.matchAll(/(?:->|Route::)group\s*\(/g)) {
    const at = m.index ?? 0;
    const open = code.indexOf('{', at);
    if (open < 0 || groups.length >= 400) break;
    const head = `${m[0].startsWith('R') ? '' : chainBefore(text, at)}${text.slice(at, open)}`;
    groups.push({
      from: open, to: blockEnd(code, open, text.length),
      prefix: head.match(/\bprefix\(\s*['"]([^'"]*)['"]/)?.[1] ?? head.match(/['"]prefix['"]\s*=>\s*['"]([^'"]*)['"]/)?.[1] ?? '',
      name: head.match(/(?:->|::)(?:name|as)\(\s*['"]([^'"]*)['"]/)?.[1] ?? head.match(/['"]as['"]\s*=>\s*['"]([^'"]*)['"]/)?.[1] ?? '',
      controller: head.match(/(?:->|::)controller\(\s*([\w\\]+)::class/)?.[1],
    });
  }
  return groups;
}

function laravelRoutes(filePath: string, text: string, code: string, sources: PhpSources): RouteInfo[] {
  const routes: RouteInfo[] = [];
  const lineAt = lineIndex(text);
  const groups = laravelGroups(text, code);
  const fileOf = controllerFinder(text, sources.files);
  const sourceType = getSourceType(filePath);
  const readCall = callReader(text, 20_000);
  // RouteServiceProvider puts routes/api.php under /api
  const base = /(^|\/)routes\/api\.php$/.test(filePath) && !groups.some((g) => /^\/?api\b/.test(g.prefix)) ? 'api' : '';

  for (const m of code.matchAll(/(?:Route::|->)(get|post|put|patch|delete|any|match|resource|apiResource|singleton|view|livewire)\s*\(/g)) {
    const at = m.index ?? 0;
    // `->get(` continues a route definition only when its chain began with Route::
    if (m[0].startsWith('->') && !chainBefore(text, at)) continue;
    const call = readCall(at + m[0].length - 1);
    if (!call || call.args.length < 2) continue;
    const kind = m[1];
    const [urlArg, handlerArg] = kind === 'match' ? call.args.slice(1) : call.args;
    const url = urlArg === undefined ? null : stringLiteral(urlArg);
    if (url === null || handlerArg === undefined) continue;

    const around = groups.filter((g) => at > g.from && at < g.to).sort((a, b) => a.from - b.from);
    const chain = `${m[0].startsWith('->') ? chainBefore(text, at) : ''}${text.slice(call.end, text.indexOf(';', call.end) + 1)}`;
    const own = chain.match(/\bprefix\(\s*['"]([^'"]*)['"]/)?.[1] ?? '';
    const full = join(base, ...around.map((g) => g.prefix), own, url);
    const names = around.map((g) => g.name).join('');
    const ownName = chain.match(/->name\(\s*['"]([^'"]*)['"]/)?.[1];
    const controller = handlerArg.match(/([\w\\]+)::class/)?.[1] ?? around.map((g) => g.controller).filter(Boolean).pop() ?? handlerArg.match(/^['"]([\w\\]+)@/)?.[1];
    const action = handlerArg.match(/::class\s*,\s*['"](\w+)['"]/)?.[1] ?? handlerArg.match(/^['"](?:[\w\\]+@)?(\w+)['"]$/)?.[1];
    const add = (method: string, routePath: string, name: string | undefined, handler: string | undefined): void => {
      routes.push({
        method, path: routePath, filePath, sourceType, line: lineAt(at), router: 'Route', ...(name ? { name } : {}),
        handlerName: controller ? `${controller.split('\\').pop()}${handler ? `.${handler}` : ''}` : undefined,
        handlerFile: controller ? fileOf(controller) : filePath,
      });
    };

    if (/resource|singleton/i.test(kind)) {
      const list = (option: string): string[] | undefined => chain.match(new RegExp(`->${option}\\(\\s*(\\[[^\\]]*\\]|[^)]*)\\)`))?.[1].match(/\w+/g) ?? undefined;
      const only = list('only');
      const except = list('except');
      const last = url.split(/[./]/).pop() ?? url;
      const param = `{${last.replace(/ies$/, 'y').replace(/s$/, '')}}`;
      // `photos.comments` nests: /photos/{photo}/comments
      const nested = url.split('.').map((s, i, all) => (i < all.length - 1 ? `${s}/{${s.replace(/s$/, '')}}` : s)).join('/');
      // Declaring a resource names five actions; the ones the controller lacks were never meant to exist
      const file = fileOf(controller);
      const body = file ? sources.read(file) : '';
      const missing = (name: string): boolean => body !== '' && !/\bextends\s+(?!Controller\b|BaseController\b)/.test(body) && !new RegExp(`function\\s+${name}\\b`).test(body);
      const collection = join(base, ...around.map((g) => g.prefix), own, nested);
      for (const [name, method, member] of RESOURCE_ACTIONS) {
        if ((only && !only.includes(name)) || except?.includes(name) || missing(name) || (kind === 'singleton' && !['show', 'update'].includes(name))) continue;
        add(method, member && kind !== 'singleton' ? join(collection, param) : collection, `${names}${url.replace(/\//g, '.')}.${name}`, name);
      }
      continue;
    }
    const methods = kind === 'match' ? (call.args[0].match(/[A-Za-z]+/g) ?? []).map((v) => v.toUpperCase()).filter((v) => /^(?:GET|POST|PUT|PATCH|DELETE)$/.test(v)) : [kind === 'any' ? 'ALL' : /view|livewire/.test(kind) ? 'GET' : kind.toUpperCase()];
    for (const method of methods) add(method, full, ownName ? `${names}${ownName}` : undefined, action);
  }
  return routes;
}

/** `#[Route('/users/{id}', name: 'user_show', methods: ['GET'])]` on controller classes and methods. */
function symfonyRoutes(filePath: string, text: string, code: string): RouteInfo[] {
  const routes: RouteInfo[] = [];
  const lineAt = lineIndex(text);
  const classAt = code.search(/^[ \t]*(?:(?:final|abstract|readonly)\s+)*class\s/m);
  let base = { path: '', name: '' };
  const readCall = callReader(text);
  for (const m of text.matchAll(/#\[Route\s*(?=\()/g)) {
    const at = m.index ?? 0;
    const call = readCall(at + m[0].length);
    if (!call) continue;
    const named = (key: string): string | undefined => call.args.find((a) => new RegExp(`^${key}\\s*:`).test(a))?.replace(/^\w+\s*:\s*/, '');
    const url = stringLiteral(named('path') ?? (/^['"]/.test(call.args[0] ?? '') ? call.args[0] : '')) ?? '';
    const name = stringLiteral(named('name') ?? '') ?? '';
    if (at < classAt) { base = { path: url, name }; continue; }
    const methods = named('methods')?.match(/[A-Z]{3,}/g) ?? ['ALL'];
    const handler = code.slice(call.end).match(/function\s+(\w+)/)?.[1];
    for (const method of methods) {
      routes.push({ method, path: join(base.path, url), filePath, sourceType: getSourceType(filePath), handlerName: handler, line: lineAt(at), router: '#[Route]', ...(name ? { name: `${base.name}${name}` } : {}) });
    }
  }
  return routes;
}

/** Slim: `$app->get('/users', UserAction::class)` */
function slimRoutes(filePath: string, text: string, code: string): RouteInfo[] {
  const lineAt = lineIndex(text);
  const readCall = callReader(text, 20_000);
  return [...code.matchAll(/\$(?:app|group|router)->(get|post|put|patch|delete|any)\s*\(/g)].flatMap((m): RouteInfo[] => {
    const call = readCall((m.index ?? 0) + m[0].length - 1);
    const url = call && call.args.length >= 2 ? stringLiteral(call.args[0]) : null;
    if (!url?.startsWith('/')) return [];
    return [{ method: m[1] === 'any' ? 'ALL' : m[1].toUpperCase(), path: url, filePath, sourceType: getSourceType(filePath), line: lineAt(m.index ?? 0), router: 'app' }];
  });
}

/** Every route a PHP file declares. */
export function phpRoutes(filePath: string, text: string, code: string, sources: PhpSources): RouteInfo[] {
  if (/\bRoute::/.test(code) && /(^|\/)routes\//.test(filePath)) return laravelRoutes(filePath, text, code, sources);
  if (text.includes('#[Route')) return symfonyRoutes(filePath, text, code);
  return /\$(?:app|group|router)->\w+\(/.test(code) && !/Test\.php$/.test(path.posix.basename(filePath)) ? slimRoutes(filePath, text, code) : [];
}
