import type { RouteInfo } from '../types';

// Decides whether any test calls an API route, by path and by HTTP method. A suite that
// only ever sends GET /users/1 is not evidence for DELETE /users/:id.

const VERBS = 'get|post|put|patch|delete|del|head|options';
/** Where a test builds the URL from a base: an origin, `${base}`, `{API}`, or nothing. */
const BASE = '(?:https?:\\/\\/[^\\/\'"`\\s]+|\\$?\\{[^}\'"`]*\\})?';

/** Regex source for a route path, with parameters as wildcards. Null when nothing in it is literal. */
function pathSource(routePath: string): string | null {
  const segments = routePath.replace(/\/+$/, '').split('/').filter(Boolean);
  if (!segments.some((s) => !isParam(s))) return null;
  return `\\/${segments.map((s) => (isParam(s) ? '[^\\/\'"`\\s?]+' : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('\\/')}`;
}

/**
 * `/api/v1/invoices/:id` mounted from `/:id` may be called as `/v1/invoices/:id` or
 * `/invoices/:id` by a client that already holds the rest of the URL.
 */
function suffixes(full: string, local: string): string[] {
  const segments = full.split('/').filter(Boolean);
  const shortest = Math.max(1, local.split('/').filter(Boolean).length);
  return Array.from({ length: Math.max(1, segments.length - shortest + 1) }, (_, i) => `/${segments.slice(i).join('/')}`);
}

const isParam = (segment: string): boolean => segment.startsWith(':') || /^[{<[].+[}>\]]$/.test(segment) || segment === '*';
/** End of the path in a test: the closing quote, a query string, a fragment, or an escaped regex end. */
const END = '\\/?(?=[\'"`?#\\s]|\\$\\{|$)';

export interface RouteTestEvidence {
  tested: boolean;
  /** Methods tests do send to this path, when the route's own method is never sent */
  otherMethods: string[];
}

export interface RouteTestIndex {
  find(route: RouteInfo, fileIsImportedByTest: boolean): RouteTestEvidence;
}

/** Prepare the test sources for route lookups. */
export function indexRouteTests(testContents: Map<string, string>): RouteTestIndex {
  const corpus = [...testContents.values()].join('\n');

  /** Methods sent to a path, and whether the path also appears outside a verb call (fetch, constants). */
  const lookup = (source: string, base: string): { methods: Set<string>; plain: boolean } => {
    const methods = new Set<string>();
    let plain = false;
    const re = new RegExp(`(?:\\b(${VERBS})(?:For\\w+)?\\s*(?:<[^()]*>)?\\((?:\\)\\s*\\.uri\\()?\\s*(?:\\w+(?:\\.\\w+)*\\s*\\+\\s*)?)?[fr]?(['"\`])(?:(${VERBS})\\s+)?${base}${source}${END}`, 'gi');
    for (const m of corpus.matchAll(re)) {
      const verb = m[1] ?? m[3];
      if (verb) { methods.add(verb.toUpperCase().replace(/^DEL$/, 'DELETE')); continue; }
      // fetch(url, { method: 'POST' }) and request('POST', url) name the method next to the path
      const at = m.index ?? 0;
      const before = corpus.slice(Math.max(0, at - 60), at).match(/(?:['"`]|Method)(GET|POST|PUT|PATCH|DELETE)['"`]?\s*,\s*(?:\w+(?:\.\w+)*\s*\+\s*)?$/i)?.[1];
      const after = corpus.slice(at + m[0].length, at + m[0].length + 160).match(/^['"`]\s*,\s*\{[^}]*?\bmethod\s*:\s*['"`](\w+)['"`]/)?.[1];
      const named = before ?? after;
      if (named) methods.add(named.toUpperCase()); else plain = true;
    }
    return { methods, plain };
  };

  return {
    find(route, fileIsImportedByTest) {
      const full = [route.path, ...(route.otherPaths ?? [])];
      // Without a visible mount the prefix is unknown, so any prefix is accepted
      const anyPrefix = '[^\'"`\\s]*';
      const candidates = route.localPath === undefined
        ? full.map((p) => ({ source: pathSource(p), base: anyPrefix }))
        : full.flatMap((p) => suffixes(p, route.localPath ?? p)).map((p) => ({ source: pathSource(p), base: BASE }));
      const usable = candidates.filter((c): c is { source: string; base: string } => c.source !== null);
      if (usable.length === 0) return { tested: fileIsImportedByTest, otherMethods: [] };

      const seen = new Set<string>();
      let plain = false;
      for (const c of usable) {
        const hit = lookup(c.source, c.base);
        hit.methods.forEach((m) => seen.add(m));
        plain ||= hit.plain;
      }
      const method = route.method.toUpperCase();
      const anyMethod = method === 'ALL' || method === 'ANY';
      if (seen.has(method) || (anyMethod && (seen.size > 0 || plain))) return { tested: true, otherMethods: [] };
      // A path that appears outside a verb call may be sent with any method
      if (plain) return { tested: true, otherMethods: [] };
      return { tested: false, otherMethods: [...seen].sort() };
    },
  };
}
