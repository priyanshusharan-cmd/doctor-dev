import path from 'node:path';
import { getSourceType } from '../codeAnalyzer';
import type { RouteInfo } from '../../types';

// Reads config/routes.rb: `resources`, `namespace`, `scope`, and single routes, nested to any
// depth. Paths, controllers, and helper names build up from every block around a route.

interface Scope {
  indent: number;
  path: string;
  /** Controller folder: `admin/` */
  module: string;
  /** Helper prefix: `admin_` */
  name: string;
  /** Goes after the route's own name: `organization_transfer_rubygems_path` inside `collection { namespace :transfer }` */
  tail?: string;
  /** Set inside `resources :x do`: routes there belong to one member, the collection, or a nested resource */
  resource?: { controller: string; path: string; name: string; plural: string; singular: boolean };
  on?: 'member' | 'collection';
  options: string;
}

const REST: Array<[action: string, method: string, member: boolean]> = [
  ['index', 'GET', false], ['create', 'POST', false], ['show', 'GET', true], ['update', 'PATCH', true], ['destroy', 'DELETE', true],
];
const join = (...parts: string[]): string => `/${parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`;
const singular = (word: string): string => {
  if (/(?:ss|sh|ch|x|tatus|bus|rus)es$/.test(word)) return word.slice(0, -2);
  if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
  return /[^sui]s$/.test(word) ? word.slice(0, -1) : word;
};

const plural = (word: string): string => (word.endsWith('s') ? word : /(?:sh|ch|x)$/.test(word) ? `${word}es` : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`);

/** `only: [:index, :show]`, `only: %i[index show]`, and `only: :index` as a list. */
function listOption(args: string, key: string): string[] | undefined {
  const m = args.match(new RegExp(`\\b${key}:\\s*(?:%i?[\\[(]([^\\])]*)[\\])]|\\[([^\\]]*)\\]|:(\\w+))`));
  return m ? (m[1] ?? m[2] ?? m[3]).match(/\w+/g) ?? [] : undefined;
}
const option = (args: string, key: string): string | undefined => args.match(new RegExp(`\\b${key}:\\s*(?:['"]([^'"]*)['"]|:(\\w+))`))?.slice(1).find((v) => v !== undefined);

/** Statements with continuation lines joined: a line ending in a comma or an open bracket goes on. */
function statements(text: string): Array<{ text: string; line: number; indent: number }> {
  const out: Array<{ text: string; line: number; indent: number }> = [];
  let open: { text: string; line: number; indent: number } | null = null;
  let depth = 0;
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#(?!\{).*$/, '$1').trimEnd();
    if (!line.trim()) return;
    if (open) open.text += ` ${line.trim()}`;
    else depth = 0;
    open ??= { text: line.trim(), line: i + 1, indent: line.length - line.trimStart().length };
    depth += (line.match(/[[({]/g)?.length ?? 0) - (line.match(/[\])}]/g)?.length ?? 0);
    if (open.text.length < 5_000 && (/[,\\]$|=>$/.test(line) || (depth > 0 && !/\bdo(?:\s*\|[^|]*\|)?$/.test(line)))) return;
    out.push(open);
    open = null;
  });
  return out;
}

/** Routes of config/routes.rb and the files it pulls in with `draw(:name)`. */
export function railsRoutes(files: string[], read: (file: string) => string): RouteInfo[] {
  const routes: RouteInfo[] = [];
  const fileSet = new Set(files);
  const controllerFile = (root: string, controller: string): string | undefined => {
    const file = `${root}app/controllers/${controller}_controller.rb`;
    return fileSet.has(file) ? file : undefined;
  };

  const interpret = (file: string, root: string, base: Scope, depth: number): void => {
    const sourceType = getSourceType(file) === 'configuration' ? 'production' : getSourceType(file);
    const stack: Scope[] = [{ ...base, indent: -1 }];
    const top = (): Scope => stack[stack.length - 1];

    const add = (method: string, routePath: string, controller: string, action: string, name: string | undefined, line: number): void => {
      const target = controller.startsWith('/') ? controller.slice(1) : `${top().module}${controller}`;
      const handlerFile = controllerFile(root, target);
      routes.push({ method, path: routePath, filePath: file, sourceType, line, router: 'routes.draw', handlerName: `${target}#${action}`, action, handlerFile, ...(name ? { name: `${name}_path` } : {}) });
    };

    for (const s of statements(read(file))) {
      while (stack.length > 1 && s.indent <= top().indent) stack.pop();
      if (s.text === 'end' || /^(?:else|elsif)\b/.test(s.text)) continue;
      const scope = top();
      const opens = /\bdo(?:\s*\|[^|]*\|)?$/.test(s.text) || /^(?:if|unless)\b/.test(s.text);
      const [, verb = '', rest = ''] = s.text.match(/^(\w+)[ (]*(.*?)\)?(?:\s+do(?:\s*\|[^|]*\|)?)?$/) ?? [];
      const args = `${rest} ${scope.options}`;
      const symbols = (rest.match(/^(?::\w+|['"][^'"]*['"])(?:\s*,\s*(?::\w+|['"][^'"]*['"])(?!\s*=>))*/)?.[0].match(/[\w/:.*()-]+/g) ?? []).map((v) => v.replace(/^:(?=\w+$)/, ''));
      const first = symbols[0] ?? '';
      const next: Scope = { ...scope, indent: s.indent, on: undefined, options: '' };
      // Inside `resources :users do`, nested routes hang from one user
      const parent = scope.resource && scope.on !== 'collection' && scope.on !== 'member' && !scope.resource.singular ? join(scope.resource.path, `:${singular(scope.resource.plural)}_id`) : scope.path;

      if (verb === 'draw' && depth < 4) {
        const part = `${root}config/routes/${first}.rb`;
        if (fileSet.has(part)) interpret(part, root, scope, depth + 1);
        continue;
      }
      if (verb === 'namespace') {
        next.path = join(parent, option(rest, 'path') ?? first);
        next.module = `${scope.module}${option(rest, 'module') ?? first}/`;
        next.name = `${scope.name}${option(rest, 'as') ?? first}_`;
        if (scope.on === 'collection' && scope.resource) { next.path = join(scope.resource.path, first); next.name = ''; next.tail = `${first}_${scope.resource.plural}`; }
        next.resource = undefined;
      } else if (verb === 'scope') {
        next.path = join(parent, option(rest, 'path') ?? (/^['":]/.test(rest) ? rest.match(/^['"]([^'"]*)['"]/)?.[1] ?? `${first}` : ''));
        next.module = `${scope.module}${option(rest, 'module') ? `${option(rest, 'module')}/` : ''}`;
        next.name = `${scope.name}${option(rest, 'as') ? `${option(rest, 'as')}_` : ''}`;
        // `scope module: :statuses do` keeps the resource around it
        if (parent !== scope.path || /^['":]/.test(rest)) next.resource = undefined;
      } else if (verb === 'member' || verb === 'collection') {
        next.on = verb;
      } else if (verb === 'with_options') {
        next.options = rest;
      } else if (verb === 'resources' || verb === 'resource') {
        const single = verb === 'resource';
        const only = listOption(args, 'only');
        const except = listOption(args, 'except') ?? [];
        for (const name of symbols) {
          const controller = option(args, 'controller') ?? (single ? plural(name) : name);
          const segment = option(args, 'path') ?? name;
          const collection = join(parent, segment);
          const helper = option(args, 'as') ?? name;
          const param = `:${option(args, 'param') ?? 'id'}`;
          // `resources :x` declares every action; the ones without a method were never built
          const file = controllerFile(root, `${scope.module}${controller}`);
          const body = file ? read(file) : '';
          for (const [action, method, member] of REST) {
            if (body && !only && !new RegExp(`def\\s+${action}\\b`).test(body)) continue;
            if ((only && !only.includes(action)) || except.includes(action) || (single && action === 'index')) continue;
            const isMember = member && !single;
            add(method, isMember ? join(collection, param) : collection, controller, action, `${scope.name}${isMember || single ? singularHelper(helper, single) : helper}`, s.line);
          }
          next.path = collection;
          next.resource = { controller, path: collection, name: singularHelper(helper, single), plural: name, singular: single };
          next.name = `${scope.name}${singularHelper(helper, single)}_`;
          if (option(args, 'module')) next.module = `${scope.module}${option(args, 'module')}/`;
        }
      } else if (/^(?:get|post|put|patch|delete|match|root)$/.test(verb)) {
        const arrow = rest.match(/^['"]([^'"]*)['"]\s*=>\s*['"]([^'"]*)['"]/);
        const to = arrow?.[2] ?? option(args, 'to') ?? (verb === 'root' ? rest.match(/^['"]([^'"]*#[^'"]*)['"]/)?.[1] : undefined);
        const via = verb === 'match' ? listOption(args, 'via') ?? [] : verb === 'root' ? ['get'] : [verb];
        const on = option(args, 'on') ?? scope.on;
        for (const url of verb === 'root' ? [''] : arrow ? [arrow[1]] : symbols) {
          const [controller, action] = to?.includes('#') ? to.split('#') : [option(args, 'controller') ?? scope.resource?.controller, option(args, 'action') ?? to ?? url.split('/').pop()];
          if (!controller || !action || (!to && url.includes('/') && !scope.resource)) continue;
          const holder = scope.resource && (on === 'member' ? (scope.resource.singular ? scope.resource.path : join(scope.resource.path, ':id')) : on === 'collection' ? scope.resource.path : parent);
          const full = join(holder ?? scope.path, url.replace(/\(.*?\)/g, ''));
          const word = option(args, 'as') ?? (verb === 'root' ? 'root' : url.replace(/^\//, '').replace(/[/-]/g, '_').replace(/[^\w]/g, ''));
          const before = scope.resource ? scope.name.slice(0, scope.name.length - scope.resource.name.length - 1) : scope.name;
          const helper = scope.resource ? `${word}_${before}${on === 'collection' && !scope.resource.singular ? scope.resource.plural : scope.resource.name}` : `${scope.name}${word}${scope.tail ? `_${scope.tail}` : ''}`;
          for (const method of via) if (/^(?:get|post|put|patch|delete)$/.test(method)) add(method.toUpperCase(), full, controller, action, helper, s.line);
        }
      }
      if (opens) stack.push(next);
    }
  };

  for (const file of files.filter((f) => /(^|\/)config\/routes\.rb$/.test(f))) {
    const root = file.slice(0, -'config/routes.rb'.length);
    interpret(file, root, { indent: -1, path: '/', module: '', name: '', options: '' }, 0);
  }
  return routes;
}

const singularHelper = (helper: string, single: boolean): string => (single ? helper : singular(helper));

/** `app/controllers/admin/users_controller.rb` → true; used to mark public methods as actions. */
export const isController = (file: string): boolean => /(^|\/)app\/controllers\//.test(file) && !path.posix.basename(file).startsWith('application_');
