import { afterEach, describe, expect, it } from 'vitest';
import { analyzeDockerBuild, parseDockerfile } from './dockerBuild';
import { analyzeDocumentedCommands } from './documentedCommands';
import { analyzeEnvTemplates } from './envTemplates';
import { analyzeRuntimeVersions, lineSatisfies } from './runtimeVersions';
import { analyzeWorkflows } from './workflowSecurity';
import { cleanupFixtures, fixtureRepo, gitInit } from '../tests/fixtures';
import type { ConfigIssue, EnvVarInfo, RepositoryProfile } from '../types';

afterEach(cleanupFixtures);
const titles = (issues: ConfigIssue[]): string[] => issues.map((i) => `${i.severity} ${i.title}`);
const json = (v: unknown): string => JSON.stringify(v);

describe('runtime versions', () => {
  it('evaluates ranges per release line', () => {
    const node = (range: string, line: string): boolean => lineSatisfies('node', range, line);
    expect([node('>=18', '16'), node('>=18', '22'), node('^20 || ^22', '21'), node('>=18 <23', '22'), node('>=18 <23', '24'), node('18.x', '18'), node('*', '4')])
      .toEqual([false, true, false, true, false, true, true]);
    const python = (range: string, line: string): boolean => lineSatisfies('python', range, line);
    expect([python('>=3.10,<3.13', '3.9'), python('>=3.10,<3.13', '3.12'), python('>=3.10', '3.13'), python('~=3.11', '3.12')]).toEqual([false, true, true, true]);
  });

  it('reports a Docker image and .nvmrc that contradict engines, and images past end of life', async () => {
    const repo = fixtureRepo({
      'package.json': json({ engines: { node: '>=20' } }), '.nvmrc': 'v18.19.0\n',
      Dockerfile: 'ARG NODE_VERSION=16\nFROM node:${NODE_VERSION}-alpine\n', 'README.md': 'Requires **Node.js 22+**.\n',
    });
    expect(titles(await analyzeRuntimeVersions(repo, new Date('2026-01-15')))).toEqual([
      'high Dockerfile uses Node.js 16, but the project requires >=20',
      'medium .nvmrc uses Node.js 18, but the project requires >=20',
      'medium Dockerfile is built on Node.js 16, which is past end of life',
      'low README asks for Node.js 22+, but package.json allows >=20',
    ]);
  });

  it('stays quiet when everything agrees', async () => {
    const repo = fixtureRepo({ 'package.json': json({ engines: { node: '>=22' } }), '.nvmrc': '22\n', Dockerfile: 'FROM node:22-alpine\n', 'README.md': 'Needs Node 22+\n' });
    expect(await analyzeRuntimeVersions(repo, new Date('2026-01-15'))).toEqual([]);
  });
});

describe('documented commands', () => {
  it('finds missing scripts and targets in docs and CI, and suggests the closest name', async () => {
    const repo = fixtureRepo({
      'package.json': json({ scripts: { dev: 'vite', 'test:units': 'vitest' } }),
      Makefile: 'build:\n\tgo build\n',
      'README.md': 'Run it:\n\n```bash\nnpm run dev\nnpm run test:unit\n# npm run commented\nmake deploy\n```\n\nPlain prose about npm run nothing.\n',
      '.github/workflows/ci.yml': 'jobs:\n  a:\n    steps:\n      - run: npm run lint\n      - run: npm run maybe --if-present\n      - run: npm run ${{ matrix.task }}\n',
    });
    const issues = await analyzeDocumentedCommands(repo);
    expect(titles(issues)).toEqual([
      'high .github/workflows/ci.yml runs `npm run lint`, which does not exist',
      'medium README.md documents `npm run test:unit`, which does not exist',
      'medium README.md documents `make deploy`, which does not exist',
    ]);
    expect(issues[1]).toMatchObject({ line: 5 });
    expect(issues[1].recommendedFix).toContain('npm run test:units');
  });

  it('counts scripts from every package, and options before the script name', async () => {
    const repo = fixtureRepo({
      'package.json': json({ scripts: { all: 'x' } }), 'web/package.json': json({ scripts: { storybook: 'x' } }),
      'README.md': '```\nnpm --prefix web run storybook\nnpm run --workspace web storybook\nnpm run all -- --flag\nbun run script.ts\n```\n',
    });
    expect(await analyzeDocumentedCommands(repo)).toEqual([]);
  });
});

describe('Docker builds', () => {
  it('joins continued lines and keeps the line each instruction starts on', () => {
    expect(parseDockerfile('FROM node:22\n# note\nRUN a \\\n  && b\nCMD x')).toEqual([
      { keyword: 'FROM', text: 'node:22', line: 1 }, { keyword: 'RUN', text: 'a && b', line: 3 }, { keyword: 'CMD', text: 'x', line: 5 },
    ]);
  });

  it('reports builds that cannot work, leaked context, literal secrets, and floating bases', async () => {
    const repo = fixtureRepo({
      'package.json': json({ scripts: { build: 'tsc -p .' }, devDependencies: { typescript: '5' } }),
      Dockerfile: 'FROM node\nENV API_KEY=abc123def456\nRUN npm ci --omit=dev\nCOPY . .\nRUN npm run build\n',
    });
    const issues = await analyzeDockerBuild(repo, new Set());
    expect(titles(issues)).toEqual([
      'medium Dockerfile copies the whole folder, and there is no .dockerignore',
      'high Dockerfile builds with `typescript` after skipping devDependencies',
      'high Dockerfile sets `API_KEY` to a literal value',
      'low Dockerfile uses `node` without a version',
    ]);
    expect(json(issues)).not.toContain('abc123def456');
  });

  it('accepts a two-stage build', async () => {
    const repo = fixtureRepo({
      'package.json': json({ scripts: { build: 'tsc' }, devDependencies: { typescript: '5' } }), '.dockerignore': 'node_modules\n',
      Dockerfile: 'FROM node:22 AS build\nRUN npm ci\nCOPY . .\nRUN npm run build\nFROM node:22\nRUN npm ci --omit=dev\nCOPY --from=build /app/dist ./dist\nARG API_KEY\nENV TOKEN_SECRET=$API_KEY\n',
    });
    expect(await analyzeDockerBuild(repo, new Set())).toEqual([]);
  });

  it('compares published ports with the port the application listens on', async () => {
    const compose = (port: string, env = ''): string => `services:\n  web:\n    build: .\n    ports: ["${port}"]\n${env}  db:\n    image: postgres\n    ports: ["5432:5432"]\n`;
    const check = async (text: string): Promise<string[]> => titles(await analyzeDockerBuild(fixtureRepo({ 'compose.yml': text }), new Set([3000])));
    expect(await check(compose('8080:8080'))).toEqual(['high compose.yml publishes container port 8080, but the application listens on 3000']);
    expect(await check(compose('8080:3000'))).toEqual([]);
    expect(await check(compose('8080:8080', '    environment: { PORT: 8080 }\n'))).toEqual([]);
  });
});

describe('environment templates', () => {
  const variable = (name: string, over: Partial<EnvVarInfo> = {}): EnvVarInfo => ({ name, definedIn: ['.env.example'], usedIn: [], hasDefault: false, isSecret: false, ...over });
  const profile = (isGitRepo: boolean): RepositoryProfile => ({ isGitRepo }) as RepositoryProfile;

  it('reports template variables nothing reads, but not ones bound under another spelling', async () => {
    const repo = fixtureRepo({ '.env.example': 'OLD_FLAG=1\nCONTACT_HOURS=1\nLOG_LEVEL=info\n', 'app/settings.py': 'class Settings(BaseSettings):\n    contact_hours: int\n' });
    const issues = await analyzeEnvTemplates(repo, profile(false), [variable('OLD_FLAG'), variable('CONTACT_HOURS'), variable('LOG_LEVEL')]);
    expect(titles(issues)).toEqual(['low .env.example asks for 1 variable nothing reads']);
    expect(issues[0].evidence[0]).toContain('OLD_FLAG');
  });

  it('warns when git would commit a .env that holds secrets', async () => {
    const secret = [variable('JWT_SECRET', { isSecret: true, usedIn: ['a.ts'] })];
    const open = fixtureRepo({ '.env.example': 'JWT_SECRET=\n' });
    await gitInit(open);
    expect(titles(await analyzeEnvTemplates(open, profile(true), secret))).toEqual(['medium git does not ignore `.env`']);
    const covered = fixtureRepo({ '.env.example': 'JWT_SECRET=\n', '.gitignore': '.env\n' });
    await gitInit(covered);
    expect(await analyzeEnvTemplates(covered, profile(true), secret)).toEqual([]);
  });
});

describe('workflow exposure', () => {
  const audit = async (yaml: string): Promise<string[]> => titles((await analyzeWorkflows(fixtureRepo({ '.github/workflows/w.yml': yaml }), false)).issues);
  const steps = (...lines: string[]): string => `permissions: {}\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n${lines.map((l) => `      ${l}`).join('\n')}\n`;

  it('flags uploaded checkouts, piped installers, and inherited secrets', async () => {
    expect(await audit(`on: push\n${steps('- uses: actions/checkout@v4', '- run: curl -sSf https://x.sh | sudo bash', '- uses: actions/upload-artifact@v4', '  with: { path: . }')}  b:\n    uses: other/repo/.github/workflows/x.yml@v1\n    secrets: inherit\n`)).toEqual([
      "high .github/workflows/w.yml uploads the whole workspace, including the checkout's token",
      'low .github/workflows/w.yml pipes a downloaded script straight into a shell',
      'medium .github/workflows/w.yml passes every secret to `other/repo/.github/workflows/x.yml`',
    ]);
    expect(await audit(`on: push\n${steps('- uses: actions/checkout@v4', '  with: { persist-credentials: false }', '- uses: actions/upload-artifact@v4', '  with: { path: . }')}`)).toEqual([]);
  });

  it('rates injection by what the trigger exposes, and approval-gated checkouts lower', async () => {
    const run = '- run: echo "${{ github.event.pull_request.title }}"';
    expect((await audit(`on: pull_request\n${steps(run)}`))[0]).toMatch(/^medium Script injection/);
    expect((await audit(`on: pull_request_target\n${steps(run)}`))[0]).toMatch(/^high Script injection/);
    const checkout = steps('- uses: actions/checkout@v4', '  with: { ref: "${{ github.event.pull_request.head.sha }}" }');
    expect((await audit(`on: pull_request_target\n${checkout}`))[0]).toMatch(/^critical/);
    expect((await audit(`on: pull_request_target\n${checkout.replace('    runs-on', '    environment: review\n    runs-on')}`))[0]).toMatch(/^high/);
  });
});
