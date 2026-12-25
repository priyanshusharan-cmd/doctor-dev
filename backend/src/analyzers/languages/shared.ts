import path from 'node:path';
import { readFileSafe } from '../../utils/security';
import { analyzeTests } from '../configAnalyzer';
import { getSourceType } from '../codeAnalyzer';
import { scoreImportance } from '../importance';
import type { CodeSymbol, SymbolKind, TestProfile } from '../../types';

// Helpers for the brace languages (Go, Java, Kotlin, Rust), which are read with patterns
// over text whose strings and comments have been blanked out.

/** Files one adapter reads per scan. */
export const MAX_FILES = 3_000;
const MAX_BYTES = 512_000;
/** Hostile or generated files can declare a function per line and never close it; both are bounded. */
export const MAX_BODY = 60_000;
export const MAX_SYMBOLS = 2_000;

/**
 * Replace the contents of strings and comments with spaces. Offsets and line numbers stay
 * the same, so a match in the blanked text can be read back from the original.
 */
export function blankCode(text: string): string {
  const out = text.split('');
  const blank = (from: number, to: number): void => { for (let k = from; k < to && k < out.length; k++) if (out[k] !== '\n') out[k] = ' '; };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      blank(i, end < 0 ? text.length : end);
      i = end < 0 ? text.length : end;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      blank(i, end < 0 ? text.length : end + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (ch === '"' || ch === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== ch) j += text[j] === '\\' && ch === '"' ? 2 : 1;
      blank(i + 1, j);
      i = j + 1;
    } else if (ch === "'") {
      // A character literal, not a Rust lifetime
      const char = /^'(?:\\.[^']{0,8}|[^\\'])'/.exec(text.slice(i, i + 14));
      if (char) blank(i + 1, i + char[0].length - 1);
      i += char ? char[0].length : 1;
    } else {
      i++;
    }
  }
  return out.join('');
}

/** Index just past the `}` matching the `{` at `open`. */
export function blockEnd(code: string, open: number, maxLength = MAX_BODY): number {
  const limit = Math.min(code.length, open + maxLength);
  let depth = 0;
  for (let i = open; i < limit; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}' && --depth === 0) return i + 1;
  }
  return limit;
}

/** Branch points in a function body, plus one: the same measure as the JavaScript analyzer. */
export function branchComplexity(body: string): number {
  return 1 + (body.match(/\b(?:if|for|while|case|catch|when)\b|&&|\|\||\?(?![.?:>])/g)?.length ?? 0);
}

/** Line lookup for many offsets of the same text. */
export function lineIndex(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
}

export interface SymbolInput {
  name: string;
  kind: SymbolKind;
  filePath: string;
  body: string;
  lineStart: number;
  lineEnd: number;
  isExported: boolean;
  isAsync?: boolean;
  params?: string;
  isRouteHandler?: boolean;
}

/** Build a scored symbol. */
export function makeSymbol(s: SymbolInput): CodeSymbol {
  const sourceType = getSourceType(s.filePath);
  const { importance, reasons } = scoreImportance({ name: s.name, filePath: s.filePath, body: s.body, isExported: s.isExported, sourceType, isRouteHandler: s.isRouteHandler });
  return {
    name: s.name, kind: s.kind, filePath: s.filePath, sourceType, lineStart: s.lineStart, lineEnd: s.lineEnd,
    isExported: s.isExported, importance, importanceReasons: reasons, isAsync: s.isAsync ?? false,
    paramCount: s.params?.trim() ? s.params.split(',').length : 0,
    ...(s.kind === 'class' ? {} : { complexity: branchComplexity(s.body) }),
  };
}

/** Every distinct identifier in blanked code. */
export function identifiers(code: string): Set<string> {
  return new Set(code.match(/[A-Za-z_]\w*/g) ?? []);
}

export const readSource = (repoPath: string, rel: string): string => readFileSafe(path.join(repoPath, rel), MAX_BYTES) ?? '';
export const analyzeTestsGeneric = (repoPath: string, testFiles: string[]): TestProfile => analyzeTests(repoPath, testFiles);

/** Add an edge to a file graph. */
export function link(edges: Map<string, Set<string>>, from: string, to: string | undefined): void {
  if (!to || to === from) return;
  const targets = edges.get(from);
  if (targets) targets.add(to); else edges.set(from, new Set([to]));
}

/**
 * `blankCode` for PHP, Ruby, and Python: strings in either quote style, `#` comments, and
 * heredocs. A quote that never closes blanks its own line only, so an apostrophe in a regular
 * expression cannot swallow the rest of the file.
 */
export function blankScript(text: string, options: { slashComments?: boolean } = {}): string {
  const out = text.split('');
  const blank = (from: number, to: number): void => { for (let k = from; k < to && k < out.length; k++) if (out[k] !== '\n') out[k] = ' '; };
  const lineEnd = (i: number): number => { const end = text.indexOf('\n', i); return end < 0 ? text.length : end; };
  /** Heredoc names already searched for to the end of the file without finding a close */
  const unclosed = new Set<string>();
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if ((ch === '#' && text[i + 1] !== '[') || (options.slashComments && ch === '/' && text[i + 1] === '/')) {
      const end = lineEnd(i);
      blank(i, end);
      i = end;
    } else if (options.slashComments && ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      blank(i, end < 0 ? text.length : end + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (ch === '<' && text[i + 1] === '<') {
      const open = /^<<(?:<|[~-])\s?['"]?([A-Za-z_]\w*)['"]?/.exec(text.slice(i, i + 80));
      const close = open && !unclosed.has(open[1]) && new RegExp(`^[ \\t]*${open[1]}\\b`, 'm').exec(text.slice(lineEnd(i)));
      if (open && close) { blank(lineEnd(i), lineEnd(i) + close.index); i = lineEnd(i) + close.index + close[0].length; } else { if (open) unclosed.add(open[1]); i += 2; }
    } else if (ch === '"' || ch === "'" || ch === '`') {
      const triple = text.startsWith(ch.repeat(3), i) ? ch.repeat(3) : '';
      let j = i + (triple.length || 1);
      if (triple) { const end = text.indexOf(triple, j); j = end < 0 ? text.length : end; } else while (j < text.length && text[j] !== ch) j += text[j] === '\\' ? 2 : 1;
      // Far more likely a stray apostrophe than a string of many lines
      const stray = !triple && (j >= text.length || text.slice(i, j).split('\n').length > 40);
      if (stray) { i++; continue; }
      blank(i + (triple.length || 1), j);
      i = j + (triple.length || 1);
    } else {
      i++;
    }
  }
  return out.join('');
}
