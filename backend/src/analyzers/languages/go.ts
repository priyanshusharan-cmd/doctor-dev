import path from 'node:path';
import { getSourceType } from '../codeAnalyzer';
import { analyzeTestsGeneric, blankCode, identifiers, lineIndex, link, makeSymbol, MAX_BODY, MAX_FILES, MAX_SYMBOLS, readSource } from './shared';
import type { FileLinks, LanguageAdapter, ParseResult } from './index';
import type { CodeSymbol, RouteInfo } from '../../types';

// Go tests never import the file they test: a `_test.go` file belongs to the same package.
// Files are linked by the names they use instead: a test that calls `ParseConfig` is
// evidence for the file that declares it, in its own package or an imported one.

const FUNC_RE = /^func\s+(?:\(\s*(?:\w+\s+)?\*?(\w+)(?:\[[^\]]*\])?\s*\)\s*)?(\w+)\s*(?:\[[^\]]*\]\s*)?\(([^)]{0,2000})\)/gm;
const TYPE_RE = /^type\s+(\w+)\s+(?:struct|interface)\b/gm;
const ROUTE_RE = /\b(\w+)\.(GET|POST|PUT|PATCH|DELETE|Get|Post|Put|Patch|Delete|Any|HandleFunc|Handle)\(\s*"((?:(?:GET|POST|PUT|PATCH|DELETE)\s+)?[^"\s]*\/[^"\s]*)"\s*,\s*([^\n]*)/g;

/** End of a gofmt-formatted top-level declaration: a `}` in the first column, or the same line. */
function declarationEnd(code: string, start: number): number {
  const lineEnd = code.indexOf('\n', start);
  const firstLine = code.slice(start, lineEnd < 0 ? code.length : lineEnd);
  if (/\}\s*$/.test(firstLine) || !/[{(,]\s*$/.test(firstLine)) return start + firstLine.length;
  const close = code.indexOf('\n}', start);
  return Math.min(close < 0 ? code.length : close + 2, start + MAX_BODY);
}

function parseFile(filePath: string, text: string): ParseResult {
  const code = blankCode(text);
  const lineAt = lineIndex(code);
  const symbols: CodeSymbol[] = [];
  const routes: RouteInfo[] = [];
  const sourceType = getSourceType(filePath);

  const groups = new Map([...text.matchAll(/(\w+)\s*:?=\s*(\w+)\.Group\(\s*"([^"]*)"/g)].map((m) => [m[1], { parent: m[2], prefix: m[3] }]));
  const prefixOf = (router: string, depth = 0): string => {
    const group = depth < 6 ? groups.get(router) : undefined;
    return group ? `${prefixOf(group.parent, depth + 1)}/${group.prefix}` : '';
  };
  for (const m of text.matchAll(ROUTE_RE)) {
    if (/^(?:http|client|c|resty|req)$/i.test(m[1]) && !/^Handle/.test(m[2])) continue; // calls, not definitions
    const [, method, url] = m[3].match(/^(?:(\w+)\s+)?(.*)$/) ?? [];
    const full = `${prefixOf(m[1])}/${(url ?? '').replace(/^[^/]*/, '')}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1');
    routes.push({
      method: method ?? (/^Handle|Any/.test(m[2]) ? 'ALL' : m[2].toUpperCase()), path: full, filePath, sourceType,
      handlerName: m[4].match(/([A-Za-z_]\w*)\s*\)?\s*$/)?.[1], line: lineAt(m.index ?? 0), router: m[1],
    });
  }
  const handlers = new Set(routes.map((r) => r.handlerName));

  for (const m of code.matchAll(FUNC_RE)) {
    if (symbols.length >= MAX_SYMBOLS) break;
    const at = m.index ?? 0;
    const end = declarationEnd(code, at);
    const name = m[2];
    symbols.push(makeSymbol({
      name: m[1] ? `${m[1]}.${name}` : name, kind: m[1] ? 'method' : 'function', filePath, body: text.slice(at, end),
      lineStart: lineAt(at), lineEnd: lineAt(end), isExported: /^[A-Z]/.test(name), params: m[3], isRouteHandler: handlers.has(name),
    }));
  }
  for (const m of code.matchAll(TYPE_RE)) {
    const at = m.index ?? 0;
    symbols.push(makeSymbol({ name: m[1], kind: 'class', filePath, body: '', lineStart: lineAt(at), lineEnd: lineAt(declarationEnd(code, at)), isExported: /^[A-Z]/.test(m[1]) }));
  }
  return { symbols, routes };
}

/** Top-level names a file declares, and its methods separately. */
function declarations(code: string): { names: Set<string>; methods: Set<string> } {
  const names = new Set<string>();
  const methods = new Set<string>();
  for (const m of code.matchAll(FUNC_RE)) (m[1] ? methods : names).add(m[2]);
  for (const m of code.matchAll(/^(?:type|var|const)\s+(\w+)/gm)) names.add(m[1]);
  for (const start of code.matchAll(/^(?:type|var|const)\s*\(\n/gm)) {
    const from = (start.index ?? 0) + start[0].length;
    const close = code.indexOf('\n)', from - 1);
    if (close < 0) break; // unterminated: not valid Go
    for (const m of code.slice(from, close).matchAll(/^\t([A-Za-z_]\w*)/gm)) names.add(m[1]);
  }
  names.delete('init');
  names.delete('main');
  names.delete('_');
  return { names, methods };
}

function linkFiles(repoPath: string, files: string[], read: (rel: string) => string | null): FileLinks {
  const edges = new Map<string, Set<string>>();
  const goFiles = files.filter((f) => f.endsWith('.go')).slice(0, MAX_FILES);
  const code = new Map(goFiles.map((f) => [f, blankCode(read(f) ?? '')]));
  const dirOf = (f: string): string => (path.posix.dirname(f) === '.' ? '' : path.posix.dirname(f));

  // Package folder → name → declaring file. Methods link only when one file declares the name.
  const packages = new Map<string, { names: Map<string, string>; methods: Map<string, string | null>; name: string }>();
  for (const f of goFiles) {
    if (f.endsWith('_test.go')) continue;
    const dir = dirOf(f);
    const pkg = packages.get(dir) ?? { names: new Map(), methods: new Map(), name: '' };
    const declared = declarations(code.get(f)!);
    for (const n of declared.names) pkg.names.set(n, f);
    for (const n of declared.methods) pkg.methods.set(n, pkg.methods.has(n) && pkg.methods.get(n) !== f ? null : f);
    pkg.name ||= code.get(f)!.match(/^package\s+(\w+)/m)?.[1] ?? '';
    packages.set(dir, pkg);
  }

  const modules: Array<{ dir: string; name: string }> = [];
  for (const dir of new Set(goFiles.flatMap((f) => { const parts = dirOf(f).split('/'); return parts.map((_, i) => parts.slice(0, i + 1).join('/')).concat(''); }))) {
    const name = readSource(repoPath, path.posix.join(dir, 'go.mod')).match(/^module\s+(\S+)/m)?.[1];
    if (name) modules.push({ dir, name });
  }
  modules.sort((a, b) => b.name.length - a.name.length);
  const folderOf = (importPath: string): string | undefined => {
    const mod = modules.find((m) => importPath === m.name || importPath.startsWith(`${m.name}/`));
    return mod && path.posix.join(mod.dir, importPath.slice(mod.name.length)).replace(/^\.?\/|\/$/g, '').replace(/^\.$/, '');
  };

  for (const f of goFiles) {
    const text = read(f) ?? '';
    const own = code.get(f)!;
    const pkg = packages.get(dirOf(f));
    const calls = new Set([...own.matchAll(/\.([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]));
    const external = /^package\s+\w+_test\b/m.test(own);
    if (pkg && !external) for (const id of identifiers(own)) link(edges, f, pkg.names.get(id));
    if (pkg) for (const c of calls) link(edges, f, pkg.methods.get(c) ?? undefined);

    const header = text.slice(0, own.search(/^(?:func|type|var|const)\b/m) >>> 0);
    for (const m of header.matchAll(/(?:^|\t|import\s+)(?:([\w.]+)\s+)?"([^"\n]+)"/gm)) {
      const target = packages.get(folderOf(m[2]) ?? '\0');
      if (!target) continue;
      const alias = m[1] && m[1] !== '_' && m[1] !== '.' && m[1] !== 'import' ? m[1] : target.name;
      for (const use of own.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, 'g'))) link(edges, f, target.names.get(use[1]));
      for (const c of calls) link(edges, f, target.methods.get(c) ?? undefined);
    }
  }
  return { edges, selfTested: new Set() };
}

export const GoAdapter: LanguageAdapter = {
  language: 'go',
  canAnalyze: (_repoPath, sourceFiles) => sourceFiles.some((f) => f.endsWith('.go')),
  analyzeCode(repoPath, sourceFiles) {
    const out: ParseResult = { symbols: [], routes: [] };
    for (const f of sourceFiles.filter((s) => s.endsWith('.go')).slice(0, MAX_FILES)) {
      const parsed = parseFile(f, readSource(repoPath, f));
      out.symbols.push(...parsed.symbols);
      out.routes.push(...parsed.routes);
    }
    return out;
  },
  analyzeTests: analyzeTestsGeneric,
  linkFiles,
};
