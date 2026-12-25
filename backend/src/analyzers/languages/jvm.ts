import { getSourceType } from '../codeAnalyzer';
import { analyzeTestsGeneric, blankCode, blockEnd, identifiers, lineIndex, link, makeSymbol, MAX_FILES, MAX_SYMBOLS, readSource } from './shared';
import type { FileLinks, LanguageAdapter, ParseResult } from './index';
import type { CodeSymbol, RouteInfo } from '../../types';

// Java and Kotlin. Classes in the same package need no import, so files are linked through
// package declarations: src/test/java/shop/CartTest.java uses `Cart`, declared in
// src/main/java/shop/Cart.java under the same `package shop;`.

const JVM_FILE_RE = /\.(?:java|kt)$/;
const TYPE_RE = /\b(?:class|interface|enum|record|object)\s+([A-Z]\w*)/g;
const JAVA_METHOD_RE = /^[ \t]*(?:@\w+(?:\([^)\n]*\))?\s+)*((?:(?:public|protected|private|static|final|abstract|synchronized|default|native)\s+)*)(?:<[^>\n]+>\s+)?([\w.]+(?:<[^;{}()\n]*>)?(?:\[\])*)\s+(\w+)\s*\(([^)]{0,2000})\)\s*(?:throws\s+[\w.,\s]{1,500})?\{/gm;
const KOTLIN_FUN_RE = /^[ \t]*((?:(?:public|private|internal|protected|override|suspend|inline|open|operator|tailrec)\s+)*)fun\s+(?:<[^>]+>\s+)?(?:[\w.]+\.)?(\w+)\s*\(([^)]{0,2000})\)/gm;
const NOT_METHODS = new Set(['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'return', 'new', 'else', 'try', 'throw', 'assert']);
const MAPPING_RE = /@(Get|Post|Put|Patch|Delete|Request)Mapping\b(?:\s*\(([^)]*)\))?/g;

/** Path in a Spring mapping annotation's arguments. */
function mappingPath(args: string | undefined): string {
  const value = args?.match(/(?:^|(?:value|path)\s*=\s*)\s*[{[]?\s*"([^"]*)"/)?.[1] ?? '';
  return value ? `/${value.replace(/^\/|\/$/g, '')}` : '';
}

function parseFile(filePath: string, text: string): ParseResult {
  const code = blankCode(text);
  const lineAt = lineIndex(code);
  const symbols: CodeSymbol[] = [];
  const routes: RouteInfo[] = [];
  const sourceType = getSourceType(filePath);
  const firstType = [...code.matchAll(TYPE_RE)][0];
  const className = firstType?.[1];
  const classAt = firstType?.index ?? 0;

  if (/@(?:Rest)?Controller\b/.test(code)) {
    const base = [...text.slice(0, classAt).matchAll(MAPPING_RE)].filter((m) => m[1] === 'Request').map((m) => mappingPath(m[2]))[0] ?? '';
    for (const m of text.matchAll(MAPPING_RE)) {
      if ((m.index ?? 0) < classAt || code[m.index ?? 0] !== '@') continue;
      const method = m[1] === 'Request' ? m[2]?.match(/RequestMethod\.(\w+)/)?.[1] ?? 'ALL' : m[1].toUpperCase();
      const handlerName = code.slice((m.index ?? 0) + m[0].length).match(/\b(\w+)\s*\(/)?.[1];
      routes.push({ method, path: `${base}${mappingPath(m[2])}` || '/', filePath, sourceType, handlerName, line: lineAt(m.index ?? 0) });
    }
  }
  const handlers = new Set(routes.map((r) => r.handlerName));

  for (const m of code.matchAll(TYPE_RE)) {
    const isExported = !/\bprivate\s+(?:static\s+|final\s+|data\s+|sealed\s+)*$/.test(code.slice(Math.max(0, (m.index ?? 0) - 40), m.index));
    const line = lineAt(m.index ?? 0);
    symbols.push(makeSymbol({ name: m[1], kind: 'class', filePath, body: '', lineStart: line, lineEnd: line, isExported }));
  }
  const add = (name: string, modifiers: string, params: string, at: number, open: number, publicByDefault: boolean): void => {
    if (NOT_METHODS.has(name) || symbols.length >= MAX_SYMBOLS) return;
    const end = open >= 0 ? blockEnd(code, open) : at + 1;
    symbols.push(makeSymbol({
      name: className ? `${className}.${name}` : name, kind: 'method', filePath, body: text.slice(at, end), lineStart: lineAt(at), lineEnd: lineAt(end),
      isExported: publicByDefault ? !/\bprivate\b/.test(modifiers) : /\bpublic\b/.test(modifiers), isAsync: /\bsuspend\b/.test(modifiers), params, isRouteHandler: handlers.has(name),
    }));
  };
  if (filePath.endsWith('.kt')) {
    for (const m of code.matchAll(KOTLIN_FUN_RE)) {
      const from = (m.index ?? 0) + m[0].length;
      const lineEnd = code.indexOf('\n', from);
      const open = code.slice(from, lineEnd < 0 ? undefined : lineEnd).indexOf('{');
      add(m[2], m[1], m[3], (m.index ?? 0) + m[0].search(/\S/), open < 0 ? -1 : from + open, true);
    }
  } else {
    for (const m of code.matchAll(JAVA_METHOD_RE)) {
      if (NOT_METHODS.has(m[2])) continue; // `else if (…) {`, `return new Foo() {`
      const at = (m.index ?? 0) + m[0].search(/\S/);
      add(m[3], m[1], m[4], at, (m.index ?? 0) + m[0].length - 1, false);
    }
  }
  return { symbols, routes };
}

function linkFiles(_repoPath: string, files: string[], read: (rel: string) => string | null): FileLinks {
  const edges = new Map<string, Set<string>>();
  const jvmFiles = files.filter((f) => JVM_FILE_RE.test(f)).slice(0, MAX_FILES);
  const packages = new Map<string, Map<string, string>>();
  const parsed = jvmFiles.map((file) => {
    const code = blankCode(read(file) ?? '');
    const pkg = code.match(/^[ \t]*package\s+([\w.]+)/m)?.[1] ?? '';
    const names = packages.get(pkg) ?? new Map<string, string>();
    const declared = [...code.matchAll(TYPE_RE)].map((m) => m[1]);
    if (file.endsWith('.kt')) declared.push(...[...code.matchAll(/^fun\s+(?:<[^>]+>\s+)?(?:[\w.]+\.)?(\w+)/gm)].map((m) => m[1]));
    // A test class must never shadow the production class it is named after
    for (const n of declared) if (!names.has(n) || getSourceType(names.get(n)!) !== 'production') names.set(n, file);
    packages.set(pkg, names);
    return { file, code, pkg };
  });

  for (const { file, code, pkg } of parsed) {
    const used = identifiers(code.replace(/^[ \t]*(?:import|package)\s.*$/gm, ''));
    const own = packages.get(pkg)!;
    for (const id of used) link(edges, file, own.get(id));
    for (const m of code.matchAll(/^[ \t]*import\s+(?:static\s+)?([\w.]+?)(\.\*)?\s*(?:as\s+\w+\s*)?;?\s*$/gm)) {
      if (m[2]) {
        const names = packages.get(m[1]);
        if (names) for (const id of used) link(edges, file, names.get(id));
        continue;
      }
      // `import static shop.Money.round` names a member: try the owner as well
      const parts = m[1].split('.');
      for (let n = parts.length; n >= Math.max(1, parts.length - 1); n--) {
        const hit = packages.get(parts.slice(0, n - 1).join('.'))?.get(parts[n - 1]);
        if (hit) { link(edges, file, hit); break; }
      }
    }
  }
  return { edges, selfTested: new Set() };
}

export const JvmAdapter: LanguageAdapter = {
  language: 'java/kotlin',
  canAnalyze: (_repoPath, sourceFiles) => sourceFiles.some((f) => JVM_FILE_RE.test(f)),
  analyzeCode(repoPath, sourceFiles) {
    const out: ParseResult = { symbols: [], routes: [] };
    for (const f of sourceFiles.filter((s) => JVM_FILE_RE.test(s)).slice(0, MAX_FILES)) {
      const parsed = parseFile(f, readSource(repoPath, f));
      out.symbols.push(...parsed.symbols);
      out.routes.push(...parsed.routes);
    }
    return out;
  },
  analyzeTests: analyzeTestsGeneric,
  linkFiles,
};
