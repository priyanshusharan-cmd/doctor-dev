import path from 'node:path';
import { SyntaxKind, type CallExpression, type Node, type SourceFile } from 'ts-morph';
import type { RouteInfo, SourceType } from '../types';

// Finds the HTTP endpoints a JavaScript/TypeScript file defines: Express-style calls,
// `router.route('/x').get()` chains, NestJS decorators, and Next.js file-based handlers.

const HTTP_CLIENT_RECEIVERS = /^(axios|http|https|fetch|client|apiClient|httpClient|superagent|ky|got|\$http|instance|cache|map|params|searchParams|headers|storage|localStorage|sessionStorage)$/i;
const INLINE_FUNCTION_KINDS = new Set([SyntaxKind.ArrowFunction, SyntaxKind.FunctionExpression]);
const HANDLER_KINDS = new Set([
  ...INLINE_FUNCTION_KINDS, SyntaxKind.Identifier, SyntaxKind.CallExpression,
  SyntaxKind.PropertyAccessExpression, SyntaxKind.ArrayLiteralExpression,
]);
const VERB_RE = /(?:^|\.)(get|post|put|patch|delete|all)$/i;
const NEXT_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const isLiteral = (node: Node): boolean => node.getKind() === SyntaxKind.StringLiteral || node.getKind() === SyntaxKind.NoSubstitutionTemplateLiteral;
const literal = (node: Node): string => node.getText().slice(1, -1);

/** `/path` of the `.route('/path')` call a verb chain hangs from, with the router's name. */
function chainedRoute(call: CallExpression): { path: string; router: string } | null {
  let current: Node = call.getExpression();
  while (current.getKind() === SyntaxKind.PropertyAccessExpression) {
    const inner = current.asKindOrThrow(SyntaxKind.PropertyAccessExpression).getExpression();
    const innerCall = inner.asKind(SyntaxKind.CallExpression);
    if (!innerCall) return null;
    const callee = innerCall.getExpression();
    const [first] = innerCall.getArguments();
    if (/\.route$/.test(callee.getText()) && first && isLiteral(first) && literal(first).startsWith('/')) {
      return { path: literal(first), router: callee.getText().split('.').slice(-2, -1)[0] ?? '' };
    }
    current = callee;
  }
  return null;
}

function callRoutes(sourceFile: SourceFile, filePath: string, sourceType: SourceType): RouteInfo[] {
  const routes: RouteInfo[] = [];
  sourceFile.forEachDescendant((node) => {
    const call = node.asKind(SyntaxKind.CallExpression);
    if (!call) return;
    const exprText = call.getExpression().getText();
    // `.use()` mounts middleware or sub-routers rather than defining an endpoint
    const verb = exprText.match(VERB_RE);
    if (!verb) return;
    const args = call.getArguments();
    const last = args[args.length - 1];
    const handlerName = last?.getKind() === SyntaxKind.Identifier ? last.getText() : undefined;
    const method = verb[1].toUpperCase();

    if (args.length > 0 && !isLiteral(args[0])) {
      const chain = chainedRoute(call);
      // The verb's own line: a chain's calls all start on the line of the router
      const verbNode = call.getExpression().asKind(SyntaxKind.PropertyAccessExpression)?.getNameNode() ?? call;
      if (chain) routes.push({ method, path: chain.path, filePath, sourceType, handlerName, line: verbNode.getStartLineNumber(), router: chain.router });
      return;
    }

    // A route registration needs a path and at least one handler
    if (args.length < 2) return;
    const routePath = literal(args[0]);
    if (!routePath.startsWith('/')) return;
    const rest = args.slice(1);
    if (!rest.some((a) => HANDLER_KINDS.has(a.getKind()))) return;
    // HTTP clients (axios.get('/users'), client.post('/login', body)) call routes rather than
    // define them. A client call never passes an inline function, so those still count.
    const receiver = exprText.split('.').slice(-2, -1)[0] ?? '';
    if (HTTP_CLIENT_RECEIVERS.test(receiver) && !rest.some((a) => INLINE_FUNCTION_KINDS.has(a.getKind()))) return;
    routes.push({ method, path: routePath, filePath, sourceType, handlerName, line: node.getStartLineNumber(), router: receiver });
  });
  return routes;
}

const joinPath = (...parts: string[]): string => `/${parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`;

/** NestJS: `@Controller('users')` classes with `@Get(':id')` methods. */
function decoratorRoutes(sourceFile: SourceFile, filePath: string, sourceType: SourceType): RouteInfo[] {
  const routes: RouteInfo[] = [];
  for (const cls of sourceFile.getClasses()) {
    const controller = cls.getDecorator('Controller');
    if (!controller) continue;
    const [arg] = controller.getArguments();
    const base = !arg ? '' : isLiteral(arg) ? literal(arg) : arg.getText().match(/path\s*:\s*['"`]([^'"`]*)/)?.[1] ?? '';
    for (const method of cls.getMethods()) {
      for (const decorator of method.getDecorators()) {
        const verb = decorator.getName().match(/^(Get|Post|Put|Patch|Delete|All)$/)?.[1];
        if (!verb) continue;
        const [sub] = decorator.getArguments();
        routes.push({
          method: verb.toUpperCase(), path: joinPath(base, sub && isLiteral(sub) ? literal(sub) : ''), filePath, sourceType,
          handlerName: `${cls.getName() ?? 'Controller'}.${method.getName()}`, line: decorator.getStartLineNumber(), router: '@Controller',
        });
      }
    }
  }
  return routes;
}

/** URL of a Next.js route file: `src/app/(shop)/items/[id]/route.ts` → `/items/:id`. Null for other files. */
export function nextRoutePath(filePath: string): string | null {
  const m = filePath.match(/(?:^|\/)app\/(.*?)\/?route\.[jt]sx?$/) ?? filePath.match(/(?:^|\/)pages\/(api\/.+)\.[jt]sx?$/);
  if (!m) return null;
  return joinPath(...m[1].split('/')
    .filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@') && s !== 'index')
    .map((s) => s.replace(/^\[\[?\.\.\.[^\]]+\]\]?$/, '*').replace(/^\[([^\]]+)\]$/, ':$1')));
}

function nextRoutes(sourceFile: SourceFile, filePath: string, sourceType: SourceType): RouteInfo[] {
  const url = nextRoutePath(filePath);
  if (!url) return [];
  if (/(?:^|\/)pages\/api\//.test(filePath)) {
    // One default-exported handler serves every method
    return sourceFile.getDefaultExportSymbol() ? [{ method: 'ALL', path: url, filePath, sourceType, handlerName: undefined, line: 1 }] : [];
  }
  const routes: RouteInfo[] = [];
  for (const [name, declarations] of sourceFile.getExportedDeclarations()) {
    if (NEXT_METHODS.includes(name)) routes.push({ method: name, path: url, filePath, sourceType, handlerName: name, line: declarations[0]?.getStartLineNumber() ?? 1 });
  }
  return routes;
}

/** Every endpoint a source file defines. Paths are local to the file's router; see routeMounts. */
export function extractRoutes(sourceFile: SourceFile, filePath: string, sourceType: SourceType): RouteInfo[] {
  const name = path.posix.basename(filePath);
  return [
    ...callRoutes(sourceFile, filePath, sourceType),
    ...decoratorRoutes(sourceFile, filePath, sourceType),
    ...(name.startsWith('route.') || filePath.includes('pages/api/') ? nextRoutes(sourceFile, filePath, sourceType) : []),
  ];
}
