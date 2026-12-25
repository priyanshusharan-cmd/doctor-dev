import { getSourceType } from '../codeAnalyzer';
import { analyzeTestsGeneric, blankScript, lineIndex, makeSymbol, MAX_FILES, MAX_SYMBOLS, readSource } from './shared';
import type { LanguageAdapter, ParseResult } from './index';
import type { CodeSymbol, RouteInfo } from '../../types';

// Python symbols and the routes that Flask, FastAPI, and similar frameworks declare with
// decorators. Django's urls.py is read by djangoRoutes.ts, because it spans files.

const HEAD_RE = /^([ \t]*)(?:(class)[ \t]+(\w+)|(async[ \t]+)?def[ \t]+(\w+)[ \t]*(?:\[[^\]\n]*\][ \t]*)?\()/gm;
/** Formatters put the path of a long decorator on the next line. */
const ROUTE_RE = /^[ \t]*@(\w+)\.(get|post|put|delete|patch|route)[ \t]*\(\s*[rf]?['"](\/[^'"]*|)['"]([^\n]*(?:\n[ \t]+[^\n]*){0,6})/gim;

const pythonComplexity = (body: string): number => 1 + (body.match(/\b(?:if|elif|for|while|except|case|and|or)\b/g)?.length ?? 0);

/** Finds the `)` that closes a bracket, with a limit on the work one file can cause. */
function closer(code: string): (open: number) => number {
  let budget = 4_000_000;
  return (open) => {
    let depth = 0;
    for (let i = open; i < code.length && i < open + 20_000 && budget > 0; i++, budget--) {
      if ('([{'.includes(code[i])) depth++;
      else if (')]}'.includes(code[i]) && --depth === 0) return i;
    }
    return -1;
  };
}

/** End of an indented block whose header ends at `from`: the last line indented deeper than the header. */
function indentedEnd(code: string, from: number, indent: number): number {
  let end = code.indexOf('\n', from);
  if (end < 0) return code.length;
  for (let at = end + 1; at < code.length;) {
    const next = code.indexOf('\n', at);
    const stop = next < 0 ? code.length : next;
    const line = code.slice(at, stop);
    if (line.trim() !== '') {
      if (line.length - line.trimStart().length <= indent) break;
      end = stop;
    }
    at = stop + 1;
  }
  return end;
}

/** Decorators directly above a `def`, including ones that span several lines. */
function decoratorsAbove(code: string, at: number, indent: number): string {
  const lines = code.slice(Math.max(0, at - 4_000), at).split('\n').slice(0, -1);
  const found: string[] = [];
  for (let i = lines.length - 1; i >= 0 && found.length < 40; i--) {
    const own = lines[i].length - lines[i].trimStart().length === indent;
    if (!lines[i].trim() || (own && !/^\s*[@)\]}]/.test(lines[i]))) break;
    found.unshift(lines[i]);
  }
  return found.join('\n');
}

function parseRoutes(filePath: string, text: string, code: string): RouteInfo[] {
  const routes: RouteInfo[] = [];
  const lineAt = lineIndex(text);
  const closing = closer(code);
  for (const m of text.matchAll(ROUTE_RE)) {
    const at = (m.index ?? 0) + m[0].search(/\S/);
    if (code[at] !== '@') continue; // an example inside a docstring
    const close = closing(code.indexOf('(', at));
    const call = close < 0 ? m[0] : text.slice(at, close);
    const verb = m[2].toUpperCase();
    const listed = call.match(/methods\s*=\s*[[({]([^\])}]*)[\])}]/i)?.[1].match(/[A-Za-z]+/g);
    for (const method of listed?.map((v) => v.toUpperCase()) ?? [verb === 'ROUTE' ? 'GET' : verb]) {
      routes.push({ method, path: m[3] || '/', filePath, sourceType: getSourceType(filePath), line: lineAt(at), router: m[1] });
    }
  }
  return routes;
}

function parseFile(filePath: string, text: string): ParseResult {
  const code = blankScript(text);
  const lineAt = lineIndex(code);
  const symbols: CodeSymbol[] = [];
  const classes: Array<{ name: string; indent: number; end: number }> = [];
  const closing = closer(code);
  for (const m of code.matchAll(HEAD_RE)) {
    if (symbols.length >= MAX_SYMBOLS) break;
    const at = (m.index ?? 0) + m[1].length;
    const indent = m[1].length;
    if (m[2]) {
      const end = indentedEnd(code, at, indent);
      classes.push({ name: m[3], indent, end });
      symbols.push(makeSymbol({ name: m[3], kind: 'class', filePath, body: '', lineStart: lineAt(at), lineEnd: lineAt(end), isExported: !m[3].startsWith('_') }));
      continue;
    }
    const open = (m.index ?? 0) + m[0].length - 1;
    const close = closing(open);
    if (close < 0) continue;
    const end = indentedEnd(code, close, indent);
    const name = m[5];
    const owner = classes.filter((c) => at < c.end && c.indent < indent).pop()?.name;
    const params = code.slice(open + 1, close).split(',').map((p) => p.trim()).filter((p) => p && !/^(?:self|cls|\*|\/)$/.test(p) && !/^(?:self|cls)\s*:/.test(p));
    const symbol = makeSymbol({
      name: owner ? `${owner}.${name}` : name, kind: owner ? 'method' : 'function', filePath, body: text.slice(at, end), lineStart: lineAt(at), lineEnd: lineAt(end),
      isExported: !name.startsWith('_') || name === '__init__', isAsync: Boolean(m[4]), params: params.join(','),
      isRouteHandler: /@\w+\.(?:get|post|put|delete|patch|route)\s*\(|@(?:api_view|require_(?:GET|POST|http_methods))\b/.test(decoratorsAbove(code, at, indent)),
    });
    symbols.push({ ...symbol, complexity: pythonComplexity(code.slice(close, end)) });
  }
  return { symbols, routes: parseRoutes(filePath, text, code) };
}

export const PythonAdapter: LanguageAdapter = {
  language: 'python',
  canAnalyze: (_repoPath, sourceFiles) => sourceFiles.some((f) => f.endsWith('.py')),
  analyzeCode(repoPath, sourceFiles) {
    const out: ParseResult = { symbols: [], routes: [] };
    // Production code first, so the cap never crowds it out with scripts
    const files = sourceFiles.filter((f) => f.endsWith('.py'))
      .sort((a, b) => Number(getSourceType(a) !== 'production') - Number(getSourceType(b) !== 'production'));
    for (const f of files.slice(0, MAX_FILES)) {
      const parsed = parseFile(f, readSource(repoPath, f));
      out.symbols.push(...parsed.symbols);
      out.routes.push(...parsed.routes);
    }
    return out;
  },
  analyzeTests: analyzeTestsGeneric,
};
