import { callReader, stringLiteral } from '../utils/code';
import { getSourceType } from './codeAnalyzer';
import { lineIndex } from './languages/shared';
import type { ModuleResolver } from './importGraph';
import type { RouteInfo } from '../types';

// Django keeps its routes in urls.py files that include each other, so a URL is only known
// after following every `include()` from the project's root. Views decide the HTTP method,
// and tests build most URLs from the route's name: `client.post(reverse("accounts:login"))`.

interface UrlFile {
  text: string;
  /** Local name → module paths it may come from, most specific first */
  imports: Map<string, string[]>;
  /** DRF router variable → its registered viewsets */
  routers: Map<string, Array<{ prefix: string; view: string; basename?: string; line: number }>>;
}
interface Entry { path: string; view: string; name?: string; line: number }

const join = (a: string, b: string): string => `${a.replace(/\/+$/, '')}/${b.replace(/^\/+/, '')}`;
const MAX_ROUTES = 3_000;

function parseImports(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(?:\(([^()]{0,5000})\)|([^\n#]+))/gm)) {
    for (const part of (m[2] ?? m[3]).replace(/#.*$/gm, '').split(',')) {
      const [name, alias] = part.trim().split(/\s+as\s+/);
      if (name) out.set((alias ?? name).trim(), [m[1].endsWith('.') ? `${m[1]}${name}` : `${m[1]}.${name}`, m[1]]);
    }
  }
  for (const m of text.matchAll(/^[ \t]*import[ \t]+([\w.]+)(?:[ \t]+as[ \t]+(\w+))?/gm)) out.set(m[2] ?? m[1], [m[1]]);
  return out;
}

/** A regular expression route as a path: `^users/(?P<pk>\d+)/$` → `users/<pk>/`. */
export function regexToPath(source: string): string {
  let out = '';
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '(') {
      let depth = 0;
      let j = i;
      for (; j < source.length; j++) {
        if (source[j] === '\\') { j++; continue; }
        if (source[j] === '(') depth++;
        else if (source[j] === ')' && --depth === 0) break;
      }
      const group = source.slice(i, j + 1);
      const optional = source[j + 1] === '?' || source[j + 1] === '*';
      if (!optional) out += /^\(\?(?!P<)/.test(group) ? '' : `<${group.match(/^\(\?P<(\w+)>/)?.[1] ?? 'arg'}>`;
      i = optional ? j + 1 : j;
    } else if (source[i] === '[') {
      const close = source.indexOf(']', i);
      out += '<arg>';
      i = close < 0 ? source.length : close;
      while (/[+*?]/.test(source[i + 1] ?? '')) i++;
    } else if (source[i] === '\\') {
      const next = source[++i] ?? '';
      if (/[dwsS]/.test(next)) { out += '<arg>'; while (/[+*?]/.test(source[i + 1] ?? '')) i++; } else if (!/[AZbB]/.test(next)) out += next;
    } else if (!/[\^$?+*]/.test(source[i])) {
      out += source[i];
    }
  }
  return out.replace(/(?:<arg>)+/g, '<arg>');
}

/** Python joins adjacent literals: `(r"^plugins/" r"(?P<id>\d+)/")`. */
function joinedLiteral(source: string): string | null {
  const parts = [...source.trim().replace(/^\(|\)$/g, '').matchAll(/[rRfFuUbB]{0,2}(["'])((?:\\.|(?!\1).)*)\1\s*/g)];
  return parts.length > 0 && parts.map((p) => p[0]).join('').length >= source.trim().replace(/^\(|\)$/g, '').trim().length ? parts.map((p) => p[2]).join('') : stringLiteral(source);
}

/** `views.UserView.as_view(template_name="x")`, `login_required(views.edit)` → `views.UserView`, `views.edit`. */
function viewName(source: string): string {
  let name = source.trim();
  for (let i = 0; i < 4; i++) {
    const inner = name.match(/^(?!.*\.as_view)[\w.]+\((?:[\w.* ]+\)\()?\s*([\w.]+(?:\.as_view\([\s\S]*?\)|\.as_view)?)\s*[,)]/)?.[1];
    if (!inner || inner === name) break;
    name = inner;
  }
  return name.replace(/\.as_view[\s\S]*$/, '').replace(/[^\w.][\s\S]*$/, '');
}

/** HTTP methods a view answers, from its class body or decorators. `ALL` when the code does not say. */
function methodsOf(view: string, source: string | null): string[] {
  const name = view.split('.').pop() ?? view;
  if (!source) return ['ALL'];
  const cls = new RegExp(`^class\\s+${name}\\b([^:]*):([\\s\\S]*?)(?=^\\S|(?![\\s\\S]))`, 'm').exec(source);
  if (cls) {
    const own = [...new Set([...cls[2].matchAll(/^[ \t]+(?:async\s+)?def\s+(get|post|put|patch|delete)\s*\(/gm)].map((m) => m[1].toUpperCase()))];
    const generic: Array<[RegExp, string[]]> = [[/\b(?:Create|Update|Form)View\b/, ['GET', 'POST']], [/\bDeleteView\b/, ['POST']], [/\b(?:Template|List|Detail|Redirect|Archive\w*)View\b/, ['GET']],
      [/\bListCreateAPIView\b/, ['GET', 'POST']], [/\bRetrieveUpdateDestroyAPIView\b/, ['GET', 'PUT', 'DELETE']], [/\bRetrieveUpdateAPIView\b/, ['GET', 'PUT']], [/\bCreateAPIView\b/, ['POST']], [/\b(?:List|Retrieve)APIView\b/, ['GET']], [/\bDestroyAPIView\b/, ['DELETE']]];
    const inherited = generic.find(([re]) => re.test(cls[1]))?.[1] ?? [];
    const all = [...new Set([...inherited, ...own])];
    return all.length > 0 ? all : ['ALL'];
  }
  const decorated = new RegExp(`((?:^@[^\\n]+\\n)+)(?:async\\s+)?def\\s+${name}\\b`, 'm').exec(source)?.[1] ?? '';
  if (/@require_POST\b/.test(decorated)) return ['POST'];
  if (/@require_(?:GET|safe)\b/.test(decorated)) return ['GET'];
  const listed = decorated.match(/@(?:api_view|require_http_methods)\(\s*[[(]([^\])]*)[\])]/)?.[1].match(/[A-Z]+/g);
  return listed ?? ['ALL'];
}

/** Routes of every Django project in the repository, with the path clients use. */
export function djangoRoutes(files: string[], read: (file: string) => string | null, resolver: ModuleResolver): RouteInfo[] {
  const candidates = files.filter((f) => f.endsWith('.py') && getSourceType(f) === 'production' && /\burlpatterns\b/.test(read(f) ?? ''));
  if (candidates.length === 0) return [];
  const parsed = new Map<string, UrlFile>();
  const fileOf = (file: string): UrlFile => {
    const known = parsed.get(file);
    if (known) return known;
    const text = read(file) ?? '';
    const routers: UrlFile['routers'] = new Map();
    const readCall = callReader(text);
    const lineAt = lineIndex(text);
    for (const m of text.matchAll(/^(\w+)\.register\s*(?=\()/gm)) {
      const call = readCall((m.index ?? 0) + m[0].length);
      const prefix = call && joinedLiteral(call.args[0] ?? '');
      if (!call || prefix === null || !call.args[1]) continue;
      const basename = stringLiteral((call.args.find((a) => /^basename\s*=/.test(a)) ?? call.args[2] ?? '').replace(/^\w+\s*=\s*/, '')) ?? undefined;
      routers.set(m[1], [...(routers.get(m[1]) ?? []), { prefix, view: call.args[1].replace(/^viewset\s*=\s*/, ''), basename, line: lineAt(m.index ?? 0) }]);
    }
    const result = { text, imports: parseImports(text), routers };
    parsed.set(file, result);
    return result;
  };
  const resolveName = (file: string, name: string): string | undefined => {
    const [head, ...rest] = name.split('.');
    for (const module of fileOf(file).imports.get(head) ?? []) {
      for (const spec of [[module, ...rest.slice(0, -1)].join('.'), module]) {
        const hit = resolver.resolve(file, spec);
        if (hit) return hit;
      }
    }
    return undefined;
  };
  /** A view may be re-exported by views/__init__.py; follow it to the module that defines it. */
  const definingFile = (file: string, view: string): string | undefined => {
    let at = resolveName(file, view) ?? (new RegExp(`^(?:class|(?:async\\s+)?def)\\s+${view}\\b`, 'm').test(fileOf(file).text) ? file : undefined);
    const name = view.split('.').pop()!;
    for (let i = 0; at && i < 3 && at.endsWith('__init__.py'); i++) {
      const next = resolveName(at, name);
      if (!next || next === at) break;
      at = next;
    }
    return at;
  };

  const routes: RouteInfo[] = [];
  const included = new Set<string>();
  const add = (file: string, prefix: string, entry: Entry, methods?: string[]): void => {
    const handlerFile = definingFile(file, entry.view);
    if (!handlerFile) return; // a view of Django itself or of a package
    for (const method of methods ?? methodsOf(entry.view, read(handlerFile))) {
      routes.push({ method, path: join(prefix, entry.path), filePath: file, sourceType: 'production', handlerName: entry.view.split('.').slice(-1)[0], handlerFile, line: entry.line, router: 'urlpatterns', ...(entry.name ? { name: entry.name } : {}) });
    }
  };

  const visit = (file: string, prefix: string, trail: string[]): void => {
    if (trail.includes(file) || trail.length > 8 || routes.length > MAX_ROUTES) return;
    const { text, routers } = fileOf(file);
    const readCall = callReader(text);
    const lineAt = lineIndex(text);
    const addRouter = (name: string, under: string): void => {
      for (const r of routers.get(name) ?? []) {
        const base = r.basename ?? r.prefix.replace(/^.*\//, '').replace(/s$/, '');
        const source = read(definingFile(file, r.view) ?? '') ?? '';
        const readOnly = new RegExp(`class\\s+${r.view.split('.').pop()}\\b[^:]*ReadOnly`).test(source);
        add(file, under, { path: `${regexToPath(r.prefix)}/`, view: r.view, name: `${base}-list`, line: r.line }, readOnly ? ['GET'] : ['GET', 'POST']);
        add(file, under, { path: `${regexToPath(r.prefix)}/<pk>/`, view: r.view, name: `${base}-detail`, line: r.line }, readOnly ? ['GET'] : ['GET', 'PUT', 'PATCH', 'DELETE']);
      }
    };
    for (const m of text.matchAll(/(?<![\w.])(path|re_path|url)\s*(?=\()/g)) {
      if (routes.length > MAX_ROUTES) return;
      const at = m.index ?? 0;
      if (/#[^\n]*$/.test(text.slice(Math.max(0, at - 200), at))) continue; // commented out
      const call = readCall(at + m[0].length);
      const literal = call && joinedLiteral(call.args[0] ?? '');
      if (!call || literal === null || !call.args[1]) continue;
      const local = m[1] === 'path' ? literal : regexToPath(literal);
      const target = call.args[1].replace(/^view\s*=\s*/, '');
      const includes = target.match(/^include\s*\(\s*\(?\s*([\s\S]*)$/);
      if (includes || /^(\w+)\.urls$/.test(target)) {
        const what = includes ? includes[1].split(/[,)]/)[0].trim() : target;
        const router = what.match(/^(\w+)\.urls$/)?.[1];
        if (router && routers.has(router)) { addRouter(router, join(prefix, local)); continue; }
        const module = stringLiteral(what);
        const next = module ? resolver.resolve(file, module) : resolveName(file, `${what}.urlpatterns`);
        if (next && next !== file) { included.add(next); visit(next, join(prefix, local), [...trail, file]); }
        continue;
      }
      const view = viewName(target);
      if (!view || /^(?:admin\.site|RedirectView|serve|static)/.test(view)) continue;
      const name = stringLiteral((call.args.find((a) => /^name\s*=/.test(a)) ?? '').replace(/^name\s*=\s*/, '')) ?? undefined;
      add(file, prefix, { path: local, view, name, line: lineAt(at) });
    }
    // `urlpatterns = router.urls` and `urlpatterns += router.urls`
    for (const m of text.matchAll(/urlpatterns\s*\+?=\s*(?:\[[\s\S]*?\]\s*\+\s*)?(\w+)\.urls\b/g)) addRouter(m[1], prefix);
  };

  // Start from the files nothing includes: the project roots
  const roots = (): string[] => candidates.filter((f) => !included.has(f));
  for (const file of candidates) visit(file, '/', []);
  const top = roots();
  if (top.length === candidates.length) return dedupe(routes);
  routes.length = 0;
  for (const file of top) visit(file, '/', []);
  return dedupe(routes);
}

function dedupe(routes: RouteInfo[]): RouteInfo[] {
  const seen = new Set<string>();
  return routes.filter((r) => { const key = `${r.method} ${r.path} ${r.handlerName}`; if (seen.has(key)) return false; seen.add(key); return true; });
}
