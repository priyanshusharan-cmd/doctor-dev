import path from 'node:path';
import { getSourceType } from '../codeAnalyzer';
import { isController, railsRoutes } from './railsRoutes';
import { analyzeTestsGeneric, blankScript, lineIndex, link, makeSymbol, MAX_FILES, MAX_SYMBOLS, readSource } from './shared';
import type { FileLinks, LanguageAdapter, ParseResult } from './index';
import type { CodeSymbol, RouteInfo } from '../../types';

// Ruby. Rails and Zeitwerk load constants by name without a `require`, so tests are linked by
// the constants they mention: `RSpec.describe Billing::Invoice` leads to billing/invoice.rb.

const DECLARATION_RE = /^([ \t]*)(class|module)[ \t]+((?:::)?[A-Z]\w*(?:::[A-Z]\w*)*)(.*)$/gm;
const DEF_RE = /^([ \t]*)def[ \t]+(self\.)?(\w+[?!=]?)[ \t]*(?:\(([^)\n]*)\)|([^\n=]*))?(.*)$/;
const CONSTANT_RE = /(?<![\w:])(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*/g;
const isRuby = (f: string): boolean => f.endsWith('.rb');

const underscore = (constant: string): string => constant.replace(/::/g, '/').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase();
const rubyComplexity = (body: string): number => 1 + (body.match(/\b(?:if|unless|elsif|while|until|for|when|rescue|in)\b|&&|\|\||\s\?\s/g)?.length ?? 0);

/** Constants a file declares, with the names of the classes and modules around them. */
function declarations(code: string): Array<{ name: string; kind: 'class' | 'module'; at: number; indent: number }> {
  const stack: Array<{ indent: number; name: string }> = [];
  return [...code.matchAll(DECLARATION_RE)].map((m) => {
    const indent = m[1].length;
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) stack.pop();
    const name = m[3].startsWith('::') ? m[3].slice(2) : [...stack.map((s) => s.name), m[3]].join('::');
    if (!/;\s*end\b/.test(m[4])) stack.push({ indent, name: m[3].replace(/^::/, '') });
    return { name, kind: m[2] as 'class' | 'module', at: m.index ?? 0, indent };
  });
}

function parseFile(filePath: string, text: string, routed: Set<string>): CodeSymbol[] {
  const code = blankScript(text);
  const lineAt = lineIndex(code);
  const symbols: CodeSymbol[] = [];
  const owners = declarations(code);
  for (const d of owners.filter((o) => o.kind === 'class')) {
    const line = lineAt(d.at);
    symbols.push(makeSymbol({ name: d.name, kind: 'class', filePath, body: '', lineStart: line, lineEnd: line, isExported: true }));
  }

  const lines = code.split('\n');
  const original = text.split('\n');
  let hiddenAt = -1; // indentation of the last bare `private`
  let offset = 0;
  for (let i = 0; i < lines.length && symbols.length < MAX_SYMBOLS; i++) {
    const line = lines[i];
    const at = offset;
    offset += line.length + 1;
    const hide = line.match(/^([ \t]*)(private|protected|public)[ \t]*$/);
    if (hide) { hiddenAt = hide[2] === 'public' ? -1 : hide[1].length; continue; }
    if (/^[ \t]*(?:class|module)\b/.test(line)) { hiddenAt = -1; continue; }
    const m = line.match(DEF_RE);
    if (!m) continue;
    const name = m[3];
    if (name === 'initialize') continue; // runs through `new`
    const indent = m[1].length;
    let end = i;
    if (!/^\s*=(?!=)|;\s*end\s*$/.test(m[6] ?? '')) {
      const closing = new RegExp(`^[ \\t]{${indent}}end\\b`);
      while (end < lines.length - 1 && end - i < 600 && !closing.test(lines[end])) end++;
    }
    const owner = owners.filter((o) => o.at < at && o.indent < indent).pop()?.name;
    const kindOf = owner ? 'method' : 'function';
    const symbol = makeSymbol({
      name: owner ? `${owner}.${name}` : name, kind: kindOf, filePath, body: original.slice(i, end + 1).join('\n'), lineStart: i + 1, lineEnd: end + 1,
      isExported: hiddenAt < 0 || indent < hiddenAt || Boolean(m[2]), params: m[4] ?? m[5], isRouteHandler: isController(filePath) && routed.has(`${filePath}|${name}`),
    });
    symbols.push({ ...symbol, complexity: rubyComplexity(lines.slice(i, end + 1).join('\n')) });
  }
  return symbols;
}

function linkFiles(_repoPath: string, files: string[], read: (rel: string) => string | null): FileLinks {
  const edges = new Map<string, Set<string>>();
  const rubyFiles = files.filter(isRuby).slice(0, MAX_FILES * 2);
  const known = new Set(rubyFiles);
  const parsed = rubyFiles.map((file) => {
    const text = read(file) ?? '';
    const code = blankScript(text);
    return { file, text, code, declared: declarations(code) };
  });

  /** Constant → declaring file. A namespace reopened in many files belongs to the one named after it. */
  const owners = new Map<string, string | null>();
  for (const { file, declared } of parsed) {
    if (getSourceType(file) === 'tests') continue;
    declared.forEach((d, i) => {
      const opensAnother = declared[i + 1]?.name.startsWith(`${d.name}::`);
      const named = file.replace(/\.rb$/, '').endsWith(underscore(d.name));
      const existing = owners.get(d.name);
      if (named) owners.set(d.name, file);
      else if (opensAnother) return;
      else if (existing === undefined) owners.set(d.name, file);
      else if (existing !== file && existing !== null && !existing.replace(/\.rb$/, '').endsWith(underscore(d.name))) owners.set(d.name, null);
    });
  }
  const find = (name: string): string | undefined => {
    for (let n = name; n; n = n.includes('::') ? n.slice(0, n.lastIndexOf('::')) : '') {
      const hit = owners.get(n);
      if (hit) return hit;
    }
    return undefined;
  };

  for (const { file, text, code, declared } of parsed) {
    if (/(^|\/)config\/routes(?:\.rb|\/)/.test(file)) continue; // the pipeline links the controllers tests really call
    const scopes = [...new Set(declared.flatMap((d) => { const parts = d.name.split('::'); return parts.map((_, i) => parts.slice(0, i + 1).join('::')); }))].sort((a, b) => b.length - a.length);
    const used = new Set((code.match(CONSTANT_RE) ?? []).filter((c) => c.length < 200));
    // Minitest and Rails find the subject from the name of the test class: BillingTest tests Billing
    if (getSourceType(file) === 'tests') for (const d of declared) if (/Test$/.test(d.name)) used.add(d.name.replace(/Test$/, ''));
    for (const raw of used) {
      const name = raw.replace(/^::/, '');
      const candidates = raw.startsWith('::') ? [name] : [...scopes.map((s) => `${s}::${name}`), name];
      const exact = candidates.map((c) => owners.get(c)).find(Boolean);
      link(edges, file, exact ?? find(name));
    }
    for (const m of text.matchAll(/^[ \t]*(require_relative|require)[ \t(]+['"]([^'"]+)['"]/gm)) {
      const target = m[2].replace(/\.rb$/, '');
      const options = m[1] === 'require_relative' ? [path.posix.join(path.posix.dirname(file), target)] : [`lib/${target}`, ...gemRoots(file).map((r) => `${r}lib/${target}`), `test/${target}`, `spec/${target}`];
      link(edges, file, options.map((o) => `${o}.rb`).find((o) => known.has(o)));
    }
  }
  return { edges, selfTested: new Set() };
}

/** Folders above a file: a repository can hold several gems, each with its own lib/. */
function gemRoots(file: string): string[] {
  const parts = file.split('/').slice(0, -1);
  return parts.map((_, i) => `${parts.slice(0, i + 1).join('/')}/`);
}

export const RubyAdapter: LanguageAdapter = {
  language: 'ruby',
  canAnalyze: (_repoPath, sourceFiles) => sourceFiles.some(isRuby),
  analyzeCode(repoPath, sourceFiles) {
    const files = sourceFiles.filter(isRuby);
    const read = (file: string): string => readSource(repoPath, file);
    const routes: RouteInfo[] = railsRoutes(files, read);
    const routed = new Set(routes.map((r) => `${r.handlerFile}|${r.action}`));
    const out: ParseResult = { symbols: [], routes };
    for (const f of files.slice(0, MAX_FILES)) out.symbols.push(...parseFile(f, read(f), routed));
    return out;
  },
  analyzeTests: analyzeTestsGeneric,
  linkFiles,
};
