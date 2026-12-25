import type { RouteInfo } from '../types';

// Decides whether any test calls an API route, by path or route name and by HTTP method. A
// suite that only ever sends GET /users/1 is not evidence for DELETE /users/:id.
//
// Every URL and route name in the tests is collected once, so a repository with a thousand
// routes and a thousand test files needs one pass over the tests rather than a thousand.

const VERBS = 'get|post|put|patch|delete|del|head|options';
/** `client.get(`, `getJson(`, `getAs(`, `getForObject<User>(`, and Ruby's bare `get `. */
const VERB_CALL = `\\b(${VERBS})(?:(?:For|Json|As)\\w*)?(?:\\s*(?:<[^()]*>)?\\((?:\\)\\s*\\.uri\\()?\\s*|[ \\t]+)(?:\\w+(?:\\.\\w+)*\\s*\\+\\s*)?`;
/** A string that contains a path, with the call it is the first argument of. */
const URL_RE = new RegExp(`(?:${VERB_CALL})?[fru]?(['"\`])((?:(?:${VERBS})\\s+)?[^\\s'"\`]*\\/(?:(?!\\2)[^\\n]){0,300})\\2`, 'gi');
const NAME_RE = new RegExp(`(?:${VERB_CALL})?\\b(?:\\w*[rR]oute|reverse|reverse_lazy|url_for)\\(\\s*['"](?:[\\w-]+:)*([\\w.-]+)['"]`, 'gi');
/** Rails: `get user_path(user)`, `users_url` */
const HELPER_RE = new RegExp(`(?:${VERB_CALL})?\\b(\\w+)_(?:path|url)\\b`, 'g');
/** Rails controller tests name the action: `get :show, params: { … }` */
const ACTION_RE = /\b(get|post|put|patch|delete)\s*\(?\s*:(\w+[?!]?)/g;

interface Calls { methods: Set<string>; plain: boolean; files: Set<string> }

export interface RouteTestEvidence {
  tested: boolean;
  /** Methods tests do send to this path, when the route's own method is never sent */
  otherMethods: string[];
}

export interface RouteTestIndex {
  find(route: RouteInfo, fileIsImportedByTest: boolean): RouteTestEvidence;
  /** Test files that call the route, whatever the method */
  filesFor(route: RouteInfo): string[];
}

const isParam = (segment: string): boolean => /^[:*]/.test(segment) || /^[{<[(].+[}>\])]$/.test(segment);
/** `{locale}.md` is part parameter, part text. */
const isMixed = (segment: string): boolean => !isParam(segment) && /\{[^}]*\}|<[^>]*>/.test(segment);
const segmentMatches = (route: string, url: string): boolean => (isParam(route) ? route.startsWith('*') || url !== ''
  : isMixed(route) ? new RegExp(`^${route.split(/\{[^}]*\}|<[^>]*>/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`).test(url)
    : route === url);
const segmentsOf = (url: string): string[] => url.split('/').filter(Boolean);
const verbName = (verb: string): string => verb.toUpperCase().replace(/^DEL$/, 'DELETE');

/** Replace interpolation (`${id}`, `#{id}`, `{$user->id}`, `$id`) with `{}`, and drop the query and fragment. */
function normalizeUrl(text: string): string {
  const url = text.replace(/[$#]?\{[^{}]*\}/g, '{}').replace(/\$\w+(?:->\w+)*/g, '{}').replace(/[?#\s].*$/, '').replace(/([^/}])\{\}$/, '$1');
  return url.length > 1 ? url.replace(/\/+$/, '') : url;
}

/** The rest of a concatenated URL: `'/users/' + id + '/posts'` continues as `{}/posts`. */
function concatenated(text: string, from: number): string {
  let out = '';
  let rest = text.slice(from, from + 200);
  for (let i = 0; i < 4; i++) {
    const m = rest.match(/^\s*(?:\+|\.(?=\s*\$|\s))\s*(?:\(?[\w$>()[\].-]{1,80}?\)?)\s*(?:(?:\+|\.)\s*(['"`])((?:(?!\1)[^\n])*)\1|(?=[,);\s]|$))/);
    if (!m) break;
    out += `{}${m[2] ?? ''}`;
    if (m[2] === undefined) break;
    rest = rest.slice(m[0].length);
  }
  return out;
}

/** Prepare the test sources for route lookups. */
export function indexRouteTests(testContents: Map<string, string>): RouteTestIndex {
  const urls = new Map<string, Calls>();
  const names = new Map<string, Calls>();
  const actions = new Map<string, Set<string>>();
  const record = (map: Map<string, Calls>, key: string, file: string, method: string | undefined): void => {
    const calls = map.get(key) ?? { methods: new Set<string>(), plain: false, files: new Set<string>() };
    if (method) calls.methods.add(verbName(method)); else calls.plain = true;
    calls.files.add(file);
    map.set(key, calls);
  };

  for (const [file, text] of testContents) {
    for (const m of text.matchAll(URL_RE)) {
      const at = m.index ?? 0;
      const end = at + m[0].length;
      const inline = m[3].match(new RegExp(`^(${VERBS})\\s+`, 'i'));
      const url = normalizeUrl((inline ? m[3].slice(inline[0].length) : m[3]) + concatenated(text, end));
      // fetch(url, { method: 'POST' }) and request('POST', url) name the method next to the path
      const before = text.slice(Math.max(0, at - 60), at).match(/(?:['"`]|Method)(GET|POST|PUT|PATCH|DELETE)['"`]?\s*,\s*(?:\w+(?:\.\w+)*\s*\+\s*)?$/i)?.[1];
      const after = text.slice(end, end + 160).match(/^\s*,\s*\{[^}]*?\bmethod\s*:\s*['"`](\w+)['"`]/)?.[1];
      record(urls, url, file, m[1] ?? inline?.[1] ?? before ?? after);
    }
    for (const m of text.matchAll(NAME_RE)) record(names, m[2], file, m[1]);
    if (!file.endsWith('.rb')) continue;
    for (const m of text.matchAll(HELPER_RE)) record(names, `${m[2]}_path`, file, m[1]);
    const called = new Set([...text.matchAll(ACTION_RE)].map((m) => `${m[1].toUpperCase()} ${m[2]}`));
    if (called.size > 0) actions.set(file, called);
  }

  // URLs by each literal segment, so a route is only compared with the ones that can match it
  const bySegment = new Map<string, string[]>();
  for (const url of urls.keys()) {
    for (const s of new Set(segmentsOf(url))) bySegment.set(s, [...(bySegment.get(s) ?? []), url]);
  }

  /** Whether a URL in a test is this route path, given what may stand in front of it. */
  const matches = (url: string, route: string[], anyPrefix: boolean): boolean => {
    const have = segmentsOf(url.replace(/^https?:\/\/[^/]+/, ''));
    const extra = have.length - route.length;
    const hasBase = extra === 1 && have[0] === '{}' && !url.startsWith('/'); // `${base}/users`
    if (extra < 0 || (extra > 0 && !anyPrefix && !hasBase)) return false;
    return route.every((s, i) => segmentMatches(s, have[extra + i]));
  };

  /**
   * `/api/v1/invoices/:id` mounted from `/:id` may be called as `/v1/invoices/:id` or
   * `/invoices/:id` by a client that already holds the rest of the URL.
   */
  const pathsOf = (route: RouteInfo): Array<{ segments: string[]; anyPrefix: boolean }> => [route.path, ...(route.otherPaths ?? [])].flatMap((p) => {
    const segments = segmentsOf(p);
    if (route.localPath === undefined) return [{ segments, anyPrefix: true }]; // no visible mount: the prefix is unknown
    const shortest = Math.max(1, segmentsOf(route.localPath).length);
    return Array.from({ length: Math.max(1, segments.length - shortest + 1) }, (_, i) => ({ segments: segments.slice(i), anyPrefix: false }));
  }).filter(({ segments }) => segments.some((s) => !isParam(s) && !isMixed(s)));

  const callsTo = (route: RouteInfo): Calls[] => {
    const found: Calls[] = [];
    const named = route.name && names.get(route.name);
    if (named) found.push(named);
    for (const { segments, anyPrefix } of pathsOf(route)) {
      const pools = segments.filter((s) => !isParam(s) && !isMixed(s)).map((s) => bySegment.get(s) ?? []);
      const smallest = pools.reduce((a, b) => (b.length < a.length ? b : a));
      for (const url of smallest) if (matches(url, segments, anyPrefix)) found.push(urls.get(url)!);
    }
    if (route.path === '/' && urls.has('/')) found.push(urls.get('/')!);
    return found;
  };

  /** Controller tests are named after the controller: users_controller_test.rb, users_controller_spec.rb. */
  const actionCalls = (route: RouteInfo): Array<{ file: string; method: string }> => {
    const controller = route.handlerFile?.match(/controllers\/(.+)\.rb$/)?.[1];
    if (!controller || !route.action) return [];
    return [...actions].filter(([file]) => new RegExp(`(?:^|/)${controller}(?:/[^/]+)?_(?:test|spec)\\.rb$`).test(file) || file.includes(`/${controller}/`))
      .flatMap(([file, called]) => [...called].filter((c) => c.endsWith(` ${route.action}`)).map((c) => ({ file, method: c.split(' ')[0] })));
  };

  return {
    find(route, fileIsImportedByTest) {
      const calls = callsTo(route);
      const seen = new Set([...calls.flatMap((c) => [...c.methods]), ...actionCalls(route).map((c) => c.method)]);
      const plain = calls.some((c) => c.plain);
      if (calls.length === 0 && seen.size === 0 && !route.name && pathsOf(route).length === 0) return { tested: fileIsImportedByTest, otherMethods: [] };
      const method = route.method.toUpperCase();
      const anyMethod = method === 'ALL' || method === 'ANY';
      // Rails and Laravel route PUT and PATCH to the same action
      const same = /\.(?:rb|php)$/.test(route.filePath) && (method === 'PUT' || method === 'PATCH') && (seen.has('PUT') || seen.has('PATCH'));
      // A path that appears outside a verb call may be sent with any method
      if (plain || seen.has(method) || same || (anyMethod && seen.size > 0)) return { tested: true, otherMethods: [] };
      return { tested: false, otherMethods: [...seen].sort() };
    },
    filesFor(route) {
      return [...new Set([...callsTo(route).flatMap((c) => [...c.files]), ...actionCalls(route).map((c) => c.file)])];
    },
  };
}
