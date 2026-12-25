import { afterEach, describe, expect, it } from 'vitest';
import { cleanupFixtures, fixtureRepo, gitInit } from '../tests/fixtures';
import { analyzeDocumentedCommands } from './documentedCommands';
import { analyzeInstructionDocs, isInstructionDoc, pathMentions } from './instructionDocs';

afterEach(cleanupFixtures);

describe('isInstructionDoc', () => {
  it('accepts documents people and agents act on, not records or policy', () => {
    for (const f of ['AGENTS.md', 'packages/web/AGENTS.md', 'GEMINI.md', 'CONTRIBUTING.md', '.cursor/rules/style.mdc', '.github/copilot-instructions.md']) expect(isInstructionDoc(f)).toBe(true);
    for (const f of ['README.md', 'CHANGELOG.md', 'SECURITY.md', 'RELEASING.md', 'docs/guide.md', 'LICENSE.md']) expect(isInstructionDoc(f)).toBe(false);
  });
});

describe('pathMentions', () => {
  it('keeps real paths and drops patterns, packages, media types, and code blocks', () => {
    const text = 'Routes live in `src/routes/users.ts:42` and [the store](./src/store/).\nSee `@scope/pkg`, `application/json`, `src/**/*.ts`, `<name>/x.ts`, and `https://x.dev/a.html`.\n```\nsrc/in/code.ts\n```\nCreate `src/new/file.ts` first.\nSave this as `src/copied.ts`.';
    expect(pathMentions(text)).toEqual([{ path: 'src/routes/users.ts', line: 1 }, { path: 'src/store', line: 1 }]);
  });
});

describe('analyzeInstructionDocs', () => {
  it('reports paths that are gone, and where the file went', async () => {
    const repo = fixtureRepo({ 'AGENTS.md': 'Auth is in `src/auth/login.ts`.\nHelpers are in `src/lib/`.\nThe store is `src/store.ts`.\nOther repo: `infra/main.tf`.\n', 'src/users/login.ts': '', 'src/store.ts': '', 'src/lib/x.ts': '' });
    const [found, ...rest] = await analyzeInstructionDocs(repo);
    expect(rest).toEqual([]);
    expect(found).toMatchObject({ severity: 'low', category: 'documentation', filePath: 'AGENTS.md', line: 1 });
    expect(found.title).toContain('src/auth/login.ts');
    expect(found.evidence[0]).toContain('src/users/login.ts');
  });

  it('accepts paths relative to a package, and files git ignores', async () => {
    const repo = fixtureRepo({ '.gitignore': 'src/cache/\n.cursor/mcp.json\n', '.cursor/rules/a.mdc': '', 'packages/api/AGENTS.md': 'See `src/index.ts`.', 'packages/api/src/index.ts': '',
      'AGENTS.md': 'Tokens are cached in `src/cache/tokens.json` and `.cursor/mcp.json`. Start at `src/index.ts`.', 'src/a.ts': '' });
    await gitInit(repo);
    expect(await analyzeInstructionDocs(repo)).toEqual([]);
  });
});

describe('documented commands', () => {
  const pkg = JSON.stringify({ scripts: { test: 'vitest' }, devDependencies: { eslint: '9', '@playwright/test': '1' } });

  it('checks the commands in agent instructions', async () => {
    const [found] = await analyzeDocumentedCommands(fixtureRepo({ 'package.json': pkg, 'AGENTS.md': 'Run `pnpm run tests` before you finish.' }));
    expect(found).toMatchObject({ filePath: 'AGENTS.md', title: 'AGENTS.md documents `pnpm run tests`, which does not exist' });
  });

  it('knows that yarn and bun run installed commands, and npm does not', async () => {
    const workflow = (command: string): Record<string, string> => ({ 'package.json': pkg, '.github/workflows/ci.yml': `jobs:\n  a:\n    steps:\n      - run: ${command}\n` });
    expect(await analyzeDocumentedCommands(fixtureRepo(workflow('yarn run playwright install')))).toEqual([]);
    expect(await analyzeDocumentedCommands(fixtureRepo(workflow('bun run eslint')))).toEqual([]);
    expect(await analyzeDocumentedCommands(fixtureRepo(workflow('npm run eslint')))).toHaveLength(1);
  });

  it('ignores commands for a project the reader has just generated', async () => {
    const readme = '```sh\nnpm init fastify\nnpm run dev\n```\n';
    expect(await analyzeDocumentedCommands(fixtureRepo({ 'package.json': pkg, 'README.md': readme }))).toEqual([]);
  });
});
