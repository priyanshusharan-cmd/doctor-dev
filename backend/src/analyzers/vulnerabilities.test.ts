import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseCargoLock, parseGoSum, parseNpmLock, parsePnpmLock, parseRequirements, parseYarnLock, scanVulnerabilities,
} from './vulnerabilities';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';

afterEach(cleanupFixtures);

describe('lockfile parsing', () => {
  it('reads npm lockfile v3 with direct, transitive, and dev-only packages', () => {
    const lock = JSON.stringify({
      lockfileVersion: 3,
      packages: {
        '': { name: 'app' },
        'node_modules/lodash': { version: '4.17.15' },
        'node_modules/vite': { version: '6.4.5', dev: true },
        'node_modules/a/node_modules/lodash': { version: '3.0.0' },
        'node_modules/local': { version: '1.0.0', link: true },
      },
    });
    expect(parseNpmLock(lock, new Set(['lodash', 'vite']))).toEqual([
      { name: 'lodash', version: '4.17.15', ecosystem: 'npm', direct: true, dev: false },
      { name: 'vite', version: '6.4.5', ecosystem: 'npm', direct: true, dev: true },
      { name: 'lodash', version: '3.0.0', ecosystem: 'npm', direct: false, dev: false },
    ]);
  });

  it('reads yarn classic and berry, pnpm, pinned requirements, Cargo, and go.sum', () => {
    expect(parseYarnLock('"@scope/pkg@^1.0.0", "@scope/pkg@^1.1.0":\n  version "1.2.3"\n', new Set())).toEqual([
      { name: '@scope/pkg', version: '1.2.3', ecosystem: 'npm', direct: false },
    ]);
    expect(parseYarnLock('__metadata:\n  version: 6\n\n"left-pad@npm:^1.0.0":\n  version: 1.3.0\n', new Set(['left-pad']))[0])
      .toMatchObject({ name: 'left-pad', version: '1.3.0', direct: true });
    expect(parsePnpmLock("lockfileVersion: '9.0'\npackages:\n  lodash@4.17.21:\n    resolution: {}\n  /@types/node@20.1.0(x@1):\n    resolution: {}\n", new Set()).map((p) => `${p.name}@${p.version}`))
      .toEqual(['lodash@4.17.21', '@types/node@20.1.0']);
    expect(parseRequirements('flask==2.0.1  # web\nrequests>=2\ndjango[bcrypt]==3.2.0\n').map((p) => `${p.name}@${p.version}`)).toEqual(['flask@2.0.1', 'django@3.2.0']);
    expect(parseCargoLock('[[package]]\nname = "serde"\nversion = "1.0.100"\n')[0]).toMatchObject({ name: 'serde', version: '1.0.100', ecosystem: 'crates.io' });
    expect(parseGoSum('golang.org/x/net v0.1.0 h1:abc=\ngolang.org/x/net v0.1.0/go.mod h1:def=\n').map((p) => p.version)).toEqual(['v0.1.0']);
  });
});

describe('osv.dev scan', () => {
  const repo = (): string => fixtureRepo({
    'package.json': JSON.stringify({ dependencies: { lodash: '^4' }, devDependencies: { vite: '^6' } }),
    'package-lock.json': JSON.stringify({
      lockfileVersion: 3,
      packages: { 'node_modules/lodash': { version: '4.17.15' }, 'node_modules/vite': { version: '6.4.5', dev: true }, 'node_modules/safe': { version: '1.0.0' } },
    }),
  });

  it('turns advisories into issues with severity, fixed version, and an upgrade command', async () => {
    const fetchMock = vi.fn(async (url: string, init?: { body?: string }) => {
      if (url.endsWith('/querybatch')) {
        const queries = (JSON.parse(init?.body ?? '{}') as { queries: Array<{ package: { name: string } }> }).queries;
        return { ok: true, status: 200, json: async () => ({ results: queries.map((q) => (q.package.name === 'safe' ? {} : { vulns: [{ id: `GHSA-${q.package.name}` }] })) }) };
      }
      const id = decodeURIComponent(url.split('/').pop() ?? '');
      const name = id.replace('GHSA-', '');
      return {
        ok: true, status: 200, json: async () => ({
          id, summary: `${name} is unsafe`, aliases: ['CVE-2026-0001'], database_specific: { severity: 'CRITICAL' },
          affected: [{ package: { name }, ranges: [{ events: [{ introduced: '0' }, { fixed: name === 'lodash' ? '4.17.21' : '6.4.6' }] }] }],
        }),
      };
    });

    const { report, issues } = await scanVulnerabilities(repo(), fetchMock);
    expect(report).toMatchObject({ checked: true, packagesScanned: 3, lockfiles: ['package-lock.json'] });
    expect(report.vulnerable.map((p) => [p.name, p.severity, p.dev, p.fixedIn])).toEqual([
      ['lodash', 'critical', false, '4.17.21'],
      ['vite', 'critical', true, '6.4.6'],
    ]);
    expect(report.vulnerable[0].ids).toEqual(['GHSA-lodash (CVE-2026-0001)']);
    // Development-only packages are scored one level lower
    expect(issues.map((i) => [i.severity, i.fix?.content])).toEqual([
      ['critical', 'npm install lodash@4.17.21'],
      ['high', 'npm install vite@6.4.6'],
    ]);
  });

  it('reports an unreachable database instead of failing the analysis', async () => {
    const { report, issues } = await scanVulnerabilities(repo(), vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })));
    expect(report.error).toBe('osv.dev answered HTTP 503');
    expect(issues).toEqual([]);
  });
});
