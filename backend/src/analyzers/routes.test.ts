import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeCode } from './codeAnalyzer';
import { createResolver } from './importGraph';
import { PythonAdapter } from './languages/python';
import { resolveRouteMounts } from './routeMounts';
import { nextRoutePath } from './routeExtractor';
import { indexRouteTests } from './routeTests';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';
import { readFileSafe } from '../utils/security';
import type { RouteInfo } from '../types';

afterEach(cleanupFixtures);

async function routesOf(files: Record<string, string>): Promise<RouteInfo[]> {
  const repo = fixtureRepo(files);
  const names = Object.keys(files).filter((f) => /\.(?:ts|js|py)$/.test(f));
  const parsed = names.some((f) => f.endsWith('.py')) ? PythonAdapter.analyzeCode(repo, names) : analyzeCode(repo, names);
  return resolveRouteMounts(parsed.routes, names, (rel) => readFileSafe(path.join(repo, rel)), await createResolver(repo, new Set(names)));
}
const listed = async (files: Record<string, string>): Promise<string[]> => (await routesOf(files)).map((r) => `${r.method} ${r.path}`).sort();

describe('full route paths', () => {
  it('follows Express mounts across files, middleware arguments, and nested routers', async () => {
    expect(await listed({
      'src/server.ts': "import api from './api';\nconst app = express();\napp.use('/api', limiter({ max: 5 }), api);\napp.get('/health', (q, s) => s.send('ok'));",
      'src/api.ts': "import { usersRouter } from './users';\nconst router = Router();\nrouter.use('/users', auth, usersRouter);\nexport default router;",
      'src/users.ts': "export const usersRouter = Router();\nusersRouter.get('/:id', show);\nusersRouter.post('/', create);",
    })).toEqual(['GET /api/users/:id', 'GET /health', 'POST /api/users']);
  });

  it('resolves require() mounts, barrels, route tables, and route() chains', async () => {
    expect(await listed({
      'app.js': "const { auth } = require('./routes');\napp.use('/v1/auth', auth);\napp.use('/v1/pay', require('./routes/pay'));",
      'routes/index.js': "export { default as auth } from './auth';",
      'routes/auth.js': "const router = Router();\nrouter.route('/session').get(show).delete(destroy);\nexport default router;",
      'routes/pay.js': "const router = Router();\nrouter.post('/charge', charge);\nmodule.exports = router;",
    })).toEqual(['DELETE /v1/auth/session', 'GET /v1/auth/session', 'POST /v1/pay/charge']);
  });

  it('reads NestJS controllers with a global prefix', async () => {
    expect(await listed({
      'src/main.ts': "app.setGlobalPrefix('api');",
      'src/cats.controller.ts': "@Controller('cats')\nexport class CatsController {\n  @Get(':id')\n  find() {}\n  @Post()\n  create() {}\n}",
    })).toEqual(['GET /api/cats/:id', 'POST /api/cats']);
  });

  it('derives Next.js routes from file names', async () => {
    expect(nextRoutePath('src/app/(shop)/items/[id]/route.ts')).toBe('/items/:id');
    expect(nextRoutePath('app/files/[...path]/route.ts')).toBe('/files/*');
    expect(nextRoutePath('src/app/page.tsx')).toBeNull();
    expect(await listed({ 'src/app/api/items/route.ts': 'export async function GET() {}\nexport const POST = async () => {};\nexport const dynamic = "auto";' }))
      .toEqual(['GET /api/items', 'POST /api/items']);
  });

  it('combines FastAPI router, include, and constant prefixes, including loops over modules', async () => {
    expect(await listed({
      'backend/app/main.py': "from app.routes import users, items\n\nAPI = '/api/v1'\nROUTES = (users, items)\n\nfor module in ROUTES:\n    app.include_router(module.router, prefix=API)\n",
      'backend/app/routes/__init__.py': '',
      'backend/app/routes/users.py': 'router = APIRouter(prefix="/users")\n\n@router.get("/{user_id}")\ndef show(user_id): ...\n',
      'backend/app/routes/items.py': 'router = APIRouter()\n\n@router.post(\n    "/items",\n    status_code=201,\n)\ndef create(): ...\n',
    })).toEqual(['GET /api/v1/users/{user_id}', 'POST /api/v1/items']);
  });
});

describe('matching tests to routes', () => {
  const route = (over: Partial<RouteInfo>): RouteInfo => ({ method: 'GET', path: '/api/users/:id', filePath: 'u.ts', sourceType: 'production', line: 1, ...over });
  const find = (test: string, r: RouteInfo) => indexRouteTests(new Map([['t.test.ts', test]])).find(r, false);

  it('needs the route\'s own HTTP method, not just its path', () => {
    const test = "await request(app).get('/api/users/42');";
    expect(find(test, route({})).tested).toBe(true);
    expect(find(test, route({ method: 'DELETE' }))).toEqual({ tested: false, otherMethods: ['GET'] });
  });

  it('does not mistake a longer path, or a mention in a comment, for a call', () => {
    expect(find("get('/api/users/42/orders')", route({})).tested).toBe(false);
    expect(find('// GAP: no test for POST /api/users/:id', route({ method: 'POST' })).tested).toBe(false);
    expect(find("get('/api/users-export')", route({ path: '/api/users' })).tested).toBe(false);
  });

  it('understands template literals, fetch options, base URLs, and other clients', () => {
    expect(find('client.get(`${base}/api/users/${user.id}?full=1`)', route({})).tested).toBe(true);
    expect(find("fetch('/api/users/1', { method: 'DELETE' })", route({ method: 'DELETE' })).tested).toBe(true);
    expect(find("fetch('/api/users/1', { method: 'DELETE' })", route({ method: 'PUT' })).tested).toBe(false);
    expect(find('httptest.NewRequest(http.MethodPost, "/api/users", body)', route({ method: 'POST', path: '/api/users' })).tested).toBe(true);
    expect(find('mockMvc.perform(get("/api/users/7"))', route({ path: '/api/users/{id}' })).tested).toBe(true);
    expect(find("client.delete(f'{API}/users/{uid}')", route({ method: 'DELETE', path: '/api/users/{id}', localPath: '/{id}' })).tested).toBe(true);
  });

  it('accepts a call by part of the mounted path, but never by parameters alone', () => {
    const mounted = route({ path: '/api/v1/invoices/:id', localPath: '/:id' });
    expect(find("api.get('/invoices/9')", mounted).tested).toBe(true);
    expect(find("api.get('/anything')", mounted).tested).toBe(false);
  });
});
