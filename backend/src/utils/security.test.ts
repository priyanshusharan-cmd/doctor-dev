import { mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanupFixtures, fixtureRepo } from '../tests/fixtures';
import { resolveRepoPath } from './security';

describe('resolveRepoPath', () => {
  const before = process.env.DOCTOR_DEV_ALLOWED_ROOTS;
  let base = '';

  beforeEach(() => {
    base = realpathSync(fixtureRepo({ 'app/src/a.ts': '', 'app-secrets/key.txt': '', 'app/file.txt': '' }));
    process.env.DOCTOR_DEV_ALLOWED_ROOTS = path.join(base, 'app');
  });
  afterEach(() => {
    if (before === undefined) delete process.env.DOCTOR_DEV_ALLOWED_ROOTS; else process.env.DOCTOR_DEV_ALLOWED_ROOTS = before;
    cleanupFixtures();
  });

  it('accepts an allowed root and the folders inside it', () => {
    expect(resolveRepoPath(path.join(base, 'app'))).toBe(path.join(base, 'app'));
    expect(resolveRepoPath(`${path.join(base, 'app', 'src')}${path.sep}`)).toBe(path.join(base, 'app', 'src'));
  });

  it('refuses a sibling that only shares the beginning of its name', () => {
    expect(() => resolveRepoPath(path.join(base, 'app-secrets'))).toThrow('outside the allowed analysis roots');
  });

  it('refuses parents, traversal, and links that lead out', () => {
    mkdirSync(path.join(base, 'app', 'inside'));
    symlinkSync(path.join(base, 'app-secrets'), path.join(base, 'app', 'link'));
    for (const target of [base, '/', path.join(base, 'app', 'src', '..', '..', 'app-secrets'), path.join(base, 'app', 'link')]) {
      expect(() => resolveRepoPath(target), target).toThrow('outside the allowed analysis roots');
    }
  });

  it('refuses files, missing folders, and null bytes', () => {
    expect(() => resolveRepoPath(path.join(base, 'app', 'file.txt'))).toThrow('must be a directory');
    expect(() => resolveRepoPath(path.join(base, 'app', 'nope'))).toThrow('does not exist');
    expect(() => resolveRepoPath(`${base}/app\0`)).toThrow('invalid characters');
  });

  it('treats a root that ends in a separator, such as /, as a root', () => {
    process.env.DOCTOR_DEV_ALLOWED_ROOTS = '/';
    expect(resolveRepoPath(path.join(base, 'app'))).toBe(path.join(base, 'app'));
  });
});
