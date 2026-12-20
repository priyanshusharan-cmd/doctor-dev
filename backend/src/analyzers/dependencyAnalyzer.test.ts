import { afterEach, describe, expect, it } from 'vitest';
import { analyzeDependencies, extractPackageImports, packageName } from './dependencyAnalyzer';
import { analyzeLockfiles } from './lockfileAnalyzer';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';
import type { RepositoryProfile } from '../types';

afterEach(cleanupFixtures);

function profile(overrides: Partial<RepositoryProfile> = {}): RepositoryProfile {
  return {
    name: 'fixture', language: 'typescript', primaryEcosystem: 'node', packageManager: 'npm',
    testFrameworks: ['vitest'], isMonorepo: false, workspaces: [], dependencies: {}, devDependencies: {},
    scripts: {}, isGitRepo: false, totalFiles: 0, sourceFiles: [], testFiles: [], configFiles: [],
    entryPoints: [], hasTypes: true,
    ...overrides,
  } as RepositoryProfile;
}

const pkg = (o: Record<string, unknown>): string => JSON.stringify({ name: 'app', version: '1.0.0', ...o });

describe('package specifiers', () => {
  it('reduces specifiers to package names and skips local, builtin, and URL imports', () => {
    expect(packageName('lodash/fp')).toBe('lodash');
    expect(packageName('@scope/pkg/sub/path')).toBe('@scope/pkg');
    expect(packageName('dotenv/config')).toBe('dotenv');
    for (const spec of ['./a', '../b', '/abs', 'node:fs', 'fs', 'path/posix', '#internal', '@/components/x', '~/x', 'virtual:pwa', 'https://x.dev/m.js', 'electron']) {
      expect(packageName(spec)).toBeNull();
    }
  });

  it('separates type-only imports and ignores code inside strings and comments', () => {
    const uses = extractPackageImports([
      "import express from 'express';",
      "import type { Options } from 'some-types-only';",
      "export * from 'reexported';",
      "const z = require('zod');",
      "await import('lazy-pkg');",
      "// import nope from 'commented-out';",
      "/* import alsoNope from 'block-commented'; */",
      'const fixture = "const x = require(\'in-a-string\')";',
      "vi.mock('mocked-pkg');",
      '  "kf5vz6", // longer than require("in-a-trailing-comment").bigLength',
    ].join('\n'));
    const names = uses.map((u) => u.name);
    expect(names).toEqual(expect.arrayContaining(['express', 'some-types-only', 'reexported', 'zod', 'lazy-pkg', 'mocked-pkg']));
    expect(names).not.toContain('commented-out');
    expect(names).not.toContain('block-commented');
    expect(names).not.toContain('in-a-string');
    expect(names).not.toContain('in-a-trailing-comment');
    expect(uses.find((u) => u.name === 'some-types-only')?.typeOnly).toBe(true);
    expect(uses.find((u) => u.name === 'express')?.typeOnly).toBe(false);
  });
});

describe('dependency analysis', () => {
  it('flags undeclared imports, dev-only runtime imports, and unused runtime dependencies', async () => {
    const repo = fixtureRepo({
      'package.json': pkg({ dependencies: { express: '^4', 'left-pad': '^1' }, devDependencies: { chalk: '^5', vitest: '^3' } }),
      'src/server.ts': "import express from 'express';\nimport morgan from 'morgan';\nimport chalk from 'chalk';\n",
      'src/server.test.ts': "import { it } from 'vitest';\nimport supertest from 'supertest';\n",
    });
    const { report, issues } = await analyzeDependencies(repo, profile({ sourceFiles: ['src/server.ts'], testFiles: ['src/server.test.ts'] }));

    expect(report.unlisted.map((p) => [p.name, p.inProduction])).toEqual([['morgan', true], ['supertest', false]]);
    expect(report.devOnlyInProduction.map((p) => p.name)).toEqual(['chalk']);
    expect(report.unused.map((u) => u.name)).toEqual(['left-pad']);
    expect(issues.find((i) => i.title.includes('`morgan`'))?.severity).toBe('high');
    expect(issues.find((i) => i.title.includes('`supertest`'))?.severity).toBe('medium');
    expect(issues.find((i) => i.title.includes('`chalk`'))?.recommendedFix).toContain('Move `chalk`');
  });

  it('accepts devDependencies in bundled apps, type-only imports, workspaces, and baseUrl folders', async () => {
    const repo = fixtureRepo({
      'package.json': pkg({ private: true, workspaces: ['packages/*'], devDependencies: { typescript: '^5' } }),
      'packages/web/package.json': JSON.stringify({ name: '@acme/web', dependencies: { '@acme/core': '*' }, devDependencies: { vite: '^6', react: '^18', 'type-fest': '^4' } }),
      'packages/web/src/main.tsx': [
        "import React from 'react';",
        "import type { Simplify } from 'type-fest';",
        "import { core } from '@acme/core';",
        "import Button from 'components/Button';",
      ].join('\n'),
      'packages/web/src/components/Button.tsx': 'export default function Button() { return null; }',
      'packages/core/package.json': JSON.stringify({ name: '@acme/core', main: 'index.js' }),
      'packages/core/index.ts': 'export const core = 1;',
    });
    const { report } = await analyzeDependencies(repo, profile({
      sourceFiles: ['packages/web/src/main.tsx', 'packages/web/src/components/Button.tsx', 'packages/core/index.ts'],
    }));
    expect(report.unlisted).toEqual([]);
    expect(report.devOnlyInProduction).toEqual([]);
    expect(report.manifests).toHaveLength(3);
  });

  it('treats dependencies referenced by name in config or scripts as used', async () => {
    const repo = fixtureRepo({
      'package.json': pkg({
        dependencies: { 'pino-pretty': '^10', nodemon: '^3', 'express-session': '^1', 'knex-plugin': '^1' },
        scripts: { dev: 'nodemon src/index.js | pino-pretty' },
      }),
      'src/index.js': "const session = require('express-session');\nconst db = knex({ plugins: ['knex-plugin'] });\n",
    });
    const { report } = await analyzeDependencies(repo, profile({ sourceFiles: ['src/index.js'] }));
    expect(report.unused).toEqual([]);
  });
});

describe('calibration false positives', () => {
  it('ignores example imports in MDX docs and counts node_modules paths and plugin peers as usage', async () => {
    const repo = fixtureRepo({
      'package.json': pkg({ dependencies: { express: '^4', 'chart.js': '^4', bootstrap: '^5', '@langchain/langgraph': '^1', '@langchain/langgraph-checkpoint-mongodb': '^1' } }),
      'app.js': "const express = require('express');\napp.use('/js', express.static('node_modules/chart.js/dist'));\nrequire('@langchain/langgraph-checkpoint-mongodb');\n",
      'public/main.scss': "@import '~bootstrap/scss/bootstrap';\n",
      'docs/guide.mdx': "```ts\nimport { thing } from 'your-library';\n```\n",
    });
    const { report } = await analyzeDependencies(repo, profile({ sourceFiles: ['app.js'] }));
    expect(report.unlisted).toEqual([]);
    expect(report.unused).toEqual([]);
  });
});

describe('lockfiles', () => {
  it('accepts setup-node caching keyed on package.json', async () => {
    const repo = fixtureRepo({
      'package.json': pkg({ dependencies: { a: '1' } }),
      '.github/workflows/ci.yml': 'jobs:\n  t:\n    steps:\n      - uses: actions/setup-node@v4\n        with:\n          cache: npm\n          cache-dependency-path: package.json\n',
    });
    expect((await analyzeLockfiles(repo)).issues).toEqual([]);
  });

  it('reports `npm ci` without a lockfile once, instead of also reporting the missing lockfile', async () => {
    const repo = fixtureRepo({
      'package.json': pkg({ private: true, dependencies: { express: '^4' } }),
      '.github/workflows/ci.yml': 'jobs:\n  t:\n    steps:\n      - run: npm ci\n',
    });
    const { issues } = await analyzeLockfiles(repo);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'high', filePath: '.github/workflows/ci.yml', line: 4 });
  });

  it('flags conflicting lockfiles and applications without one, but not libraries', async () => {
    const conflicting = fixtureRepo({ 'package.json': pkg({ dependencies: { a: '1' } }), 'package-lock.json': '{}', 'yarn.lock': '' });
    expect((await analyzeLockfiles(conflicting)).issues.map((i) => i.title)).toEqual(['Conflicting lockfiles in the repository root']);

    const app = fixtureRepo({ 'package.json': pkg({ scripts: { start: 'node .' }, dependencies: { a: '1' } }) });
    expect((await analyzeLockfiles(app)).issues.map((i) => i.title)).toEqual(['No lockfile for package.json']);

    const library = fixtureRepo({ 'package.json': pkg({ dependencies: { a: '1' } }) });
    expect((await analyzeLockfiles(library)).issues).toEqual([]);
  });
});
