import { getSourceType } from '../codeAnalyzer';
import { phpRoutes, type PhpSources } from './phpRoutes';
import { analyzeTestsGeneric, blankScript, blockEnd, identifiers, lineIndex, link, makeSymbol, MAX_FILES, MAX_SYMBOLS, readSource } from './shared';
import type { FileLinks, LanguageAdapter, ParseResult } from './index';
import type { CodeSymbol } from '../../types';

// PHP. Composer autoloads classes by namespace, so tests name what they use in `use`
// statements: `use App\Services\Billing;` links to the file that declares that class.

const TYPE_RE = /(?<![\w:$>\\])(?:class|interface|trait|enum)\s+([A-Z]\w*)/g;
const FUNCTION_RE = /^[ \t]*((?:(?:public|protected|private|static|final|abstract|readonly)\s+)*)function\s+&?(\w+)\s*\(/gm;
const isPhp = (f: string): boolean => f.endsWith('.php');
const blank = (text: string): string => blankScript(text, { slashComments: true });

function parseFile(filePath: string, text: string, sources: PhpSources): ParseResult {
  const code = blank(text);
  const lineAt = lineIndex(code);
  const symbols: CodeSymbol[] = [];
  const routes = phpRoutes(filePath, text, code, sources);
  const handlers = new Set(routes.filter((r) => r.router === '#[Route]').map((r) => r.handlerName));
  const types = [...code.matchAll(TYPE_RE)].map((m) => ({ name: m[1], at: m.index ?? 0 }));

  for (const t of types) {
    const line = lineAt(t.at);
    symbols.push(makeSymbol({ name: t.name, kind: 'class', filePath, body: '', lineStart: line, lineEnd: line, isExported: true }));
  }
  for (const m of code.matchAll(FUNCTION_RE)) {
    if (symbols.length >= MAX_SYMBOLS) break;
    const name = m[2];
    if (name.startsWith('__')) continue; // constructors and magic methods run through the class
    const at = (m.index ?? 0) + m[0].search(/\S/);
    const close = code.indexOf(')', at);
    const open = code.slice(close, close + 300).search(/[{;]/);
    const end = close >= 0 && open >= 0 && code[close + open] === '{' ? blockEnd(code, close + open) : at + m[0].length;
    const owner = types.filter((t) => t.at < at).pop()?.name;
    symbols.push(makeSymbol({
      name: owner ? `${owner}.${name}` : name, kind: owner ? 'method' : 'function', filePath, body: text.slice(at, end), lineStart: lineAt(at), lineEnd: lineAt(end),
      isExported: !/\b(?:private|protected)\b/.test(m[1]), params: code.slice(at + m[0].trimStart().length, close), isRouteHandler: handlers.has(name),
    }));
  }
  return { symbols, routes };
}

/** `use A\B;`, `use A\B as C;`, `use A\{B, C as D};`, and `use function A\b;` */
function imports(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(/^[ \t]*use\s+(?:function\s+|const\s+)?\\?([\w\\]+?)(?:\s+as\s+\w+)?\s*;/gm)) out.push(m[1]);
  for (const m of code.matchAll(/^[ \t]*use\s+(?:function\s+|const\s+)?\\?([\w\\]+)\\\{([^}]{0,5000})\}\s*;/gm)) {
    for (const part of m[2].split(',')) if (part.trim()) out.push(`${m[1]}\\${part.trim().split(/\s+as\s+/)[0]}`);
  }
  return out;
}

function linkFiles(_repoPath: string, files: string[], read: (rel: string) => string | null): FileLinks {
  const edges = new Map<string, Set<string>>();
  /** Fully qualified name → declaring file */
  const declared = new Map<string, string>();
  const byNamespace = new Map<string, Map<string, string>>();
  const parsed = files.filter(isPhp).slice(0, MAX_FILES).map((file) => {
    const code = blank(read(file) ?? '');
    const namespace = code.match(/^[ \t]*(?:<\?php\s+)?namespace\s+([\w\\]+)/m)?.[1] ?? '';
    const hasTypes = TYPE_RE.test(code);
    TYPE_RE.lastIndex = 0;
    const names = [...code.matchAll(TYPE_RE)].map((m) => m[1]);
    if (!hasTypes) names.push(...[...code.matchAll(FUNCTION_RE)].map((m) => m[2]));
    const own = byNamespace.get(namespace) ?? new Map<string, string>();
    for (const n of names) {
      // A test double must never shadow the production class it replaces
      if (own.has(n) && getSourceType(file) !== 'production') continue;
      own.set(n, file);
      declared.set(namespace ? `${namespace}\\${n}` : n, file);
    }
    byNamespace.set(namespace, own);
    return { file, code, namespace };
  });

  for (const { file, code, namespace } of parsed) {
    // A route file names every controller; the pipeline links the ones a test really calls
    if (/(^|\/)routes\//.test(file)) continue;
    for (const name of imports(code)) {
      link(edges, file, declared.get(name));
      // `use GuzzleHttp\Promise as P;` imports a namespace; its members appear as P\Create
      if (byNamespace.has(name)) for (const m of code.matchAll(new RegExp(`\\b${name.split('\\').pop()}\\\\(\\w+)`, 'g'))) link(edges, file, byNamespace.get(name)!.get(m[1]));
    }
    for (const m of code.matchAll(/\\?((?:[A-Z]\w*\\)+\w+)/g)) link(edges, file, declared.get(m[1]) ?? declared.get(`${namespace}\\${m[1]}`));
    const own = byNamespace.get(namespace);
    const helpers = namespace ? byNamespace.get('') : undefined; // global helper functions
    for (const id of identifiers(code.replace(/^[ \t]*(?:use|namespace)\s[^;]{0,2000};/gm, ''))) {
      link(edges, file, own?.get(id));
      if (helpers && /^[a-z]/.test(id)) link(edges, file, helpers.get(id));
    }
  }
  return { edges, selfTested: new Set() };
}

export const PhpAdapter: LanguageAdapter = {
  language: 'php',
  canAnalyze: (_repoPath, sourceFiles) => sourceFiles.some(isPhp),
  analyzeCode(repoPath, sourceFiles) {
    const out: ParseResult = { symbols: [], routes: [] };
    const files = sourceFiles.filter(isPhp);
    for (const f of files.slice(0, MAX_FILES)) {
      const parsed = parseFile(f, readSource(repoPath, f), { files, read: (file) => readSource(repoPath, file) });
      out.symbols.push(...parsed.symbols);
      out.routes.push(...parsed.routes);
    }
    return out;
  },
  analyzeTests: analyzeTestsGeneric,
  linkFiles,
};
