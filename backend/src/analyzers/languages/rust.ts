import path from 'node:path';
import { getSourceType } from '../codeAnalyzer';
import { analyzeTestsGeneric, blankCode, blockEnd, lineIndex, link, makeSymbol, MAX_FILES, MAX_SYMBOLS, readSource } from './shared';
import type { FileLinks, LanguageAdapter, ParseResult } from './index';
import type { CodeSymbol, RouteInfo } from '../../types';

// Rust unit tests live inside the file they test (`#[cfg(test)] mod tests`), so those
// files are their own evidence. Integration tests and other modules are linked through
// `crate::`, `super::`, and the crate's own name.

const FN_RE = /^([ \t]*)((?:pub(?:\([^)]*\))?\s+)?(?:(?:default|const|async|unsafe|extern(?:\s+"[^"]*")?)\s+)*)fn\s+(\w+)\s*(?:<[^({]{0,500}>)?\s*\(([^)]{0,2000})\)/gm;
const TYPE_RE = /^[ \t]*(pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+(\w+)/gm;
const TEST_RE = /#\[(?:cfg\(test\)|(?:\w+::)?test\b)/;

/** Code before the inline test module, so test functions are not reported as production symbols. */
const withoutTests = (code: string): string => {
  const at = code.search(/#\[cfg\(test\)\]\s*(?:pub\s+)?mod\s+\w+\s*\{/);
  return at < 0 ? code : code.slice(0, at);
};

function parseFile(filePath: string, text: string): ParseResult {
  const code = withoutTests(blankCode(text));
  const lineAt = lineIndex(code);
  const symbols: CodeSymbol[] = [];
  const routes: RouteInfo[] = [];
  const sourceType = getSourceType(filePath);

  // actix / rocket: #[get("/items/{id}")]; axum: .route("/items", get(list).post(create))
  for (const m of text.slice(0, code.length).matchAll(/#\[(get|post|put|patch|delete)\(\s*"([^"]+)"[^\]]*\)\]\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g)) {
    routes.push({ method: m[1].toUpperCase(), path: m[2], filePath, sourceType, handlerName: m[3], line: lineAt(m.index ?? 0), router: 'attribute' });
  }
  for (const m of text.slice(0, code.length).matchAll(/\.route\(\s*"([^"]+)"\s*,\s*([^\n;]+)/g)) {
    for (const verb of m[2].matchAll(/\b(get|post|put|patch|delete)\(\s*(?:\w+::)*(\w+)/g)) {
      routes.push({ method: verb[1].toUpperCase(), path: m[1], filePath, sourceType, handlerName: verb[2], line: lineAt(m.index ?? 0), router: 'axum' });
    }
  }
  const handlers = new Set(routes.map((r) => r.handlerName));

  const impls = [...code.matchAll(/^impl(?:<[^{]*?>)?\s+(?:[\w:<>, ']{1,300}?\s+for\s+)?(\w+)[^{;]*\{/gm)]
    .map((m) => ({ name: m[1], from: m.index ?? 0, to: blockEnd(code, (m.index ?? 0) + m[0].length - 1) }));
  for (const m of code.matchAll(FN_RE)) {
    if (symbols.length >= MAX_SYMBOLS) break;
    const at = (m.index ?? 0) + m[1].length;
    const open = code.indexOf('{', at + m[0].length - m[1].length);
    const semicolon = code.indexOf(';', at + m[0].length - m[1].length);
    if (open < 0 || (semicolon >= 0 && semicolon < open)) continue; // a trait method without a body
    const end = blockEnd(code, open);
    const owner = impls.find((i) => at > i.from && at < i.to)?.name;
    symbols.push(makeSymbol({
      name: owner ? `${owner}.${m[3]}` : m[3], kind: owner ? 'method' : 'function', filePath, body: text.slice(at, end), lineStart: lineAt(at), lineEnd: lineAt(end),
      isExported: /\bpub\b/.test(m[2]), isAsync: /\basync\b/.test(m[2]), params: m[4].replace(/^\s*&?(?:'\w+\s+)?(?:mut\s+)?self\s*,?/, ''), isRouteHandler: handlers.has(m[3]),
    }));
  }
  for (const m of code.matchAll(TYPE_RE)) {
    const line = lineAt((m.index ?? 0) + m[0].search(/\S/));
    symbols.push(makeSymbol({ name: m[2], kind: 'class', filePath, body: '', lineStart: line, lineEnd: line, isExported: Boolean(m[1]) }));
  }
  return { symbols, routes };
}

/** Expand `a::{b, c::D}` into `a::b`, `a::c::D`. */
function expand(prefix: string, group: string | undefined): string[] {
  if (group === undefined) return [prefix];
  return group.split(',').map((p) => p.trim().replace(/\s+as\s+\w+$/, '')).filter(Boolean).map((p) => (p === 'self' ? prefix : `${prefix}::${p}`));
}

function linkFiles(repoPath: string, files: string[], read: (rel: string) => string | null): FileLinks {
  const edges = new Map<string, Set<string>>();
  const selfTested = new Set<string>();
  const rustFiles = files.filter((f) => f.endsWith('.rs')).slice(0, MAX_FILES);

  // Module path of every file, per crate: src/net/http.rs → net::http
  const crates = new Map<string, { name: string; modules: Map<string, string> }>();
  const crateOf = (file: string): string | undefined => file.match(/^(.*?\/)?(?=(?:src|tests|benches|examples)\/)/)?.[0] ?? undefined;
  const moduleOf = (file: string, dir: string): string => file.slice(dir.length).replace(/^src\//, '').replace(/\.rs$/, '').replace(/(?:^|\/)(?:mod|lib|main)$/, '').split('/').filter(Boolean).join('::');
  for (const f of rustFiles) {
    const dir = crateOf(f);
    if (dir === undefined || !f.slice(dir.length).startsWith('src/')) continue;
    const crate = crates.get(dir) ?? { name: (readSource(repoPath, path.posix.join(dir, 'Cargo.toml')).match(/^[ \t]*name\s*=\s*"([^"]+)"/m)?.[1] ?? '').replace(/-/g, '_'), modules: new Map() };
    crate.modules.set(moduleOf(f, dir), f);
    crates.set(dir, crate);
  }

  for (const f of rustFiles) {
    const text = read(f) ?? '';
    const code = blankCode(text);
    if (TEST_RE.test(code) && getSourceType(f) === 'production') selfTested.add(f);
    const dir = crateOf(f);
    const own = dir === undefined ? undefined : crates.get(dir);
    const here = dir === undefined ? [] : moduleOf(f, dir).split('::').filter(Boolean);
    const lookup = (modules: Map<string, string>, segments: string[]): string | undefined => {
      for (let n = segments.length; n > 0; n--) {
        const hit = modules.get(segments.slice(0, n).join('::'));
        if (hit) return hit;
      }
      return modules.get('');
    };
    for (const m of code.matchAll(/\b((?:\w+)(?:::\w+)*)(?:::\{([^{}]*)\})?/g)) {
      if (!m[1].includes('::') && m[2] === undefined) continue;
      for (const full of expand(m[1], m[2])) {
        const [head, ...rest] = full.split('::');
        if (head === 'crate' && own) link(edges, f, lookup(own.modules, rest));
        else if (head === 'super' && own) link(edges, f, lookup(own.modules, [...here.slice(0, -1), ...rest]));
        else if (head === 'self' && own) link(edges, f, lookup(own.modules, [...here, ...rest]));
        else {
          const crate = [...crates.values()].find((c) => c.name && c.name === head);
          if (crate) link(edges, f, lookup(crate.modules, rest));
          // `net::connect()` after `mod net;`
          else if (own?.modules.has([...here, head].join('::'))) link(edges, f, lookup(own.modules, [...here, head, ...rest]));
        }
      }
    }
  }
  return { edges, selfTested };
}

export const RustAdapter: LanguageAdapter = {
  language: 'rust',
  canAnalyze: (_repoPath, sourceFiles) => sourceFiles.some((f) => f.endsWith('.rs')),
  analyzeCode(repoPath, sourceFiles) {
    const out: ParseResult = { symbols: [], routes: [] };
    for (const f of sourceFiles.filter((s) => s.endsWith('.rs')).slice(0, MAX_FILES)) {
      const parsed = parseFile(f, readSource(repoPath, f));
      out.symbols.push(...parsed.symbols);
      out.routes.push(...parsed.routes);
    }
    return out;
  },
  analyzeTests: analyzeTestsGeneric,
  linkFiles,
};
