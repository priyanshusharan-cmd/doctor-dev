import path from 'path';
import { Project, SyntaxKind } from 'ts-morph';
import { readFileSafe } from '../utils/security';
import { scoreImportance } from './importance';
import { cyclomaticComplexity } from './complexity';
import { extractRoutes } from './routeExtractor';
import type { CodeSymbol, RouteInfo, SymbolKind, SymbolImportance, SourceType } from '../types';

/** Importance of a symbol; route handlers registered in the same file get extra weight. */
function scoreSymbol(
  name: string,
  filePath: string,
  body: string,
  isExported: boolean,
  _paramCount: number,
  sourceType: SourceType,
  handlers: Set<string>,
): { importance: SymbolImportance; reasons: string[] } {
  return scoreImportance({ name, filePath, body, isExported, sourceType, isRouteHandler: handlers.has(name.split('.').pop() ?? name) });
}

/** Files parsed with ts-morph per analysis; the import graph covers everything else. */
const MAX_AST_FILES = 600;
const MAX_AST_FILE_BYTES = 400_000;

/** Bundled or minified code has extremely long lines and no useful symbols. */
export function isMinified(text: string): boolean {
  const sample = text.slice(0, 20_000);
  const lines = sample.split('\n');
  return lines.some((l) => l.length > 2_000) || (sample.length > 5_000 && lines.length < 5);
}

const MIGRATION_RE = /(^|\/)migrations?\/(?:[\w-]+\/)?[\w.-]*\d{3,}[\w.-]*\.(?:py|rb|php|[jt]s)$|(^|\/)migrations\/(?:.*\/)?[\w-]+\.py$|(^|\/)alembic\/versions\/|(^|\/)db\/(?:\w*migrate\/|schema\.rb$)|(^|\/)database\/(?:migrations|seeders|factories)\//;

/** What a file is for, judged from its path. Only production files need tests. */
export function getSourceType(filePath: string): SourceType {
  const normalized = filePath.replace(/\\/g, '/').toLowerCase();
  if (/(^|\/)(examples?|samples?|sandbox)\//.test(normalized) || /^(?:packages\/)?playgrounds?\/|(^|\/)template-[\w-]+\/|\.(?:stories|story)\.[jt]sx?$/.test(normalized)) return 'examples';
  if (/(^|\/)(benchmarks?|bench|perf)(\/|\.[a-z]+$)/.test(normalized)) return 'benchmarks';
  if (/(^|\/)(fixtures?|mocks?|__mocks__|e2e)\//.test(normalized)) return 'fixtures';
  if (/(^|\/)docs?\//.test(normalized)) return 'documentation';
  if (/(^|\/)(tests?|__tests__|specs?|test-d|test-types|integration|e2e-tests?)\//.test(normalized) || /\.(test|spec|test-d)\./.test(normalized)) return 'tests';
  // Go keeps shared test helpers in packages such as testutils/ and storagetest/
  if (/\.go$/.test(normalized) && /(^|\/)(test(?:s|utils?|ing|helpers?|data|kit)|(?!contest|latest|greatest|attest|protest|fastest)[a-z0-9]+test)\//.test(normalized)) return 'tests';
  if (/(^|\/)(?:conftest|tests|test_?utils)\.py$/.test(normalized)) return 'tests';
  // Schema migrations are written by a tool and run once; nobody unit-tests them
  if (/(^|\/)generated\//.test(normalized) || MIGRATION_RE.test(normalized)) return 'generated';
  if (/(^|\/)(build|scripts?|tools?)\/|(^|\/)db\/seeds(?:\/|\.rb$)/.test(normalized)) return 'build';
  if (/(^|\/)configs?\//.test(normalized) || filePath.includes('.config.')) return 'configuration';
  // Django settings and the entry points `startproject` writes
  if (/(^|\/)settings(?:\/[\w-]+)?\.py$|(^|\/)(?:wsgi|asgi)\.py$|^(?:[\w-]+\/)?manage\.py$/.test(normalized)) return 'configuration';
  // Entry scripts a PHP framework ships; they only hand over to the application
  if (/(^|\/)bootstrap\/\w+\.php$|(^|\/)public\/index\.php$|^server\.php$/.test(normalized)) return 'configuration';
  return 'production';
}

function kindFromFilePath(filePath: string): SymbolKind {
  if (/\/(controllers?|handlers?)\//i.test(filePath)) return 'controller';
  if (/\/(services?)\//i.test(filePath)) return 'service';
  if (/\/(utils?|helpers?|lib)\//i.test(filePath)) return 'utility';
  return 'function';
}

/**
 * Analyse JavaScript/TypeScript source files in a repository using AST.
 * Returns CodeSymbols and RouteInfo arrays.
 */
export function analyzeCode(
  repoPath: string,
  sourceFiles: string[],
): { symbols: CodeSymbol[]; routes: RouteInfo[] } {
  const symbols: CodeSymbol[] = [];
  const routes: RouteInfo[] = [];

  const jsTsFiles = sourceFiles.filter((f) => /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(f));
  if (jsTsFiles.length === 0) return { symbols, routes };

  // Parse from text in an in-memory project: TypeScript never touches the disk, loads no
  // lib files, and never follows imports, so one bad file cannot slow or break the run.
  const project = new Project({
    useInMemoryFileSystem: true,
    skipAddingFilesFromTsConfig: true,
    skipLoadingLibFiles: true,
    skipFileDependencyResolution: true,
    compilerOptions: { allowJs: true, noLib: true, noResolve: true },
  });

  // Production code first, so the cap never crowds it out with examples or scripts
  const filesToAnalyze = [...jsTsFiles]
    .sort((a, b) => Number(getSourceType(a) !== 'production') - Number(getSourceType(b) !== 'production'))
    .slice(0, MAX_AST_FILES);

  for (const rel of filesToAnalyze) {
    const text = readFileSafe(path.join(repoPath, rel), MAX_AST_FILE_BYTES);
    if (!text || isMinified(text)) continue;
    try {
      project.createSourceFile(`/repo/${rel}`, text, { overwrite: true });
    } catch {
      // Skip files that fail to parse
    }
  }

  for (const sourceFile of project.getSourceFiles()) {
    const filePath = sourceFile.getFilePath().replace(/^\/repo\//, '');
    const sourceType = getSourceType(filePath);

    // ── Routes ────────────────────────────────────────────────────────────────
    const fileRoutes = extractRoutes(sourceFile, filePath, sourceType);
    routes.push(...fileRoutes);
    const handlers = new Set(fileRoutes.map((r) => r.handlerName?.split('.').pop()).filter((n): n is string => !!n));

    // ── Functions ─────────────────────────────────────────────────────────────
    sourceFile.getFunctions().forEach((fn) => {
      const name = fn.getName();
      if (!name) return; // anonymous

      const body = fn.getBodyText() ?? '';
      const isExported = fn.isExported() || fn.isDefaultExport();
      const params = fn.getParameters().length;
      const { importance, reasons } = scoreSymbol(name, filePath, body, isExported, params, sourceType, handlers);
      const start = fn.getStartLineNumber();
      const end = fn.getEndLineNumber();

      symbols.push({
        name,
        kind: kindFromFilePath(filePath),
        filePath,
        sourceType,
        lineStart: start,
        lineEnd: end,
        isExported,
        importance,
        importanceReasons: reasons,
        isAsync: fn.isAsync(),
        paramCount: params,
        complexity: cyclomaticComplexity(fn),
      });
    });

    // ── Classes ───────────────────────────────────────────────────────────────
    sourceFile.getClasses().forEach((cls) => {
      const name = cls.getName();
      if (!name) return;

      const isExported = cls.isExported() || cls.isDefaultExport();
      const clsBody = cls.getMembers().map((m) => m.getText()).join(' ');
      const { importance, reasons } = scoreSymbol(name, filePath, clsBody, isExported, 0, sourceType, handlers);

      symbols.push({
        name,
        kind: 'class',
        filePath,
        sourceType,
        lineStart: cls.getStartLineNumber(),
        lineEnd: cls.getEndLineNumber(),
        isExported,
        importance,
        importanceReasons: reasons,
        isAsync: false,
        paramCount: 0,
      });

      // ── Methods ───────────────────────────────────────────────────────────
      cls.getMethods().forEach((method) => {
        const mName = method.getName();
        const mBody = method.getBodyText() ?? '';
        const mExported = isExported; // methods inherit class export
        const mParams = method.getParameters().length;
        const { importance: mImp, reasons: mReasons } = scoreSymbol(
          `${name}.${mName}`, filePath, mBody, mExported, mParams, sourceType, handlers
        );

        symbols.push({
          name: `${name}.${mName}`,
          kind: 'method',
          filePath,
          sourceType,
          lineStart: method.getStartLineNumber(),
          lineEnd: method.getEndLineNumber(),
          isExported: mExported,
          importance: mImp,
          importanceReasons: mReasons,
          isAsync: method.isAsync(),
          paramCount: mParams,
          complexity: cyclomaticComplexity(method),
        });
      });
    });

    // ── Arrow functions assigned to exported consts ───────────────────────────
    sourceFile.getVariableDeclarations().forEach((decl) => {
      const init = decl.getInitializer();
      if (!init) return;
      if (
        init.getKind() !== SyntaxKind.ArrowFunction &&
        init.getKind() !== SyntaxKind.FunctionExpression
      ) return;

      const name = decl.getName();
      const varStmt = decl.getVariableStatement();
      const isExported = varStmt ? (varStmt.isExported() || varStmt.isDefaultExport()) : false;
      const body = init.getText();
      const params =
        init.getKind() === SyntaxKind.ArrowFunction
          ? (init.asKind(SyntaxKind.ArrowFunction)?.getParameters().length ?? 0)
          : (init.asKind(SyntaxKind.FunctionExpression)?.getParameters().length ?? 0);
      const { importance, reasons } = scoreSymbol(name, filePath, body, isExported, params, sourceType, handlers);

      symbols.push({
        name,
        kind: 'arrow_function',
        filePath,
        sourceType,
        lineStart: decl.getStartLineNumber(),
        lineEnd: decl.getEndLineNumber(),
        isExported,
        importance,
        importanceReasons: reasons,
        isAsync: init.getKind() === SyntaxKind.ArrowFunction
          ? (init.asKind(SyntaxKind.ArrowFunction)?.isAsync() ?? false)
          : false,
        paramCount: params,
        complexity: cyclomaticComplexity(init),
      });
    });
  }

  return { symbols, routes };
}
