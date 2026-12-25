import type { CodeSymbol, RouteInfo, TestProfile } from '../../types';

export interface ParseResult {
  symbols: CodeSymbol[];
  routes: RouteInfo[];
}

/** Dependencies between files that imports alone do not show. */
export interface FileLinks {
  edges: Map<string, Set<string>>;
  /** Production files that contain their own unit tests */
  selfTested: Set<string>;
}

export interface LanguageAdapter {
  /** The language this adapter handles */
  language: string;
  
  /** Return true if this adapter can analyze the given repository */
  canAnalyze(repoPath: string, sourceFiles: string[]): boolean;
  
  /** Parse source files to extract symbols and routes */
  analyzeCode(repoPath: string, sourceFiles: string[]): ParseResult;
  
  /** Parse test files and coverage data to build a test profile */
  analyzeTests(repoPath: string, testFiles: string[]): TestProfile;

  /** Link files of languages whose tests do not import what they test by path */
  linkFiles?(repoPath: string, files: string[], read: (rel: string) => string | null): FileLinks;
}

import { JavaScriptAdapter } from './javascript';
import { PythonAdapter } from './python';
import { GoAdapter } from './go';
import { JvmAdapter } from './jvm';
import { RustAdapter } from './rust';
import { PhpAdapter } from './php';
import { RubyAdapter } from './ruby';

// Registry of all available language adapters
const adapters: LanguageAdapter[] = [JavaScriptAdapter, PythonAdapter, GoAdapter, JvmAdapter, RustAdapter, PhpAdapter, RubyAdapter];

export function registerAdapter(adapter: LanguageAdapter) {
  adapters.push(adapter);
}

export function getAdapterFor(repoPath: string, sourceFiles: string[]): LanguageAdapter | undefined {
  return adapters.find((a) => a.canAnalyze(repoPath, sourceFiles));
}

export function getAllAdaptersFor(repoPath: string, sourceFiles: string[]): LanguageAdapter[] {
  return adapters.filter((a) => a.canAnalyze(repoPath, sourceFiles));
}

