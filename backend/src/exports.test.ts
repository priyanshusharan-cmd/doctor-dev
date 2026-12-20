import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { createAnalysis, setResult } from './models/analysisStore';
import { runAnalysisPipeline } from './services/pipeline';
import { cleanupFixtures, fixtureRepo } from './tests/fixtures';

let server: Server;
let base: string;
let completeId: string;
let pendingId: string;

beforeAll(async () => {
  const repo = fixtureRepo({
    'package.json': JSON.stringify({ name: 'export-fixture', dependencies: { express: '^4' } }),
    'src/index.ts': "import express from 'express';\nexport const app = express();\n",
  });
  const complete = createAnalysis(repo);
  completeId = complete.id;
  setResult(completeId, await runAnalysisPipeline(repo, { analysisId: completeId, generateTests: false }));
  pendingId = createAnalysis(repo).id;

  server = createApp('/nonexistent-frontend').listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test server address');
  base = `http://127.0.0.1:${address.port}/api/analysis`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  cleanupFixtures();
});

describe('GET /api/analysis/:id/export/:format', () => {
  it('serves SARIF, Markdown, and both badge formats', async () => {
    const sarif = await fetch(`${base}/${completeId}/export/sarif`);
    expect(sarif.status).toBe(200);
    expect(sarif.headers.get('content-type')).toContain('application/sarif+json');
    expect(((await sarif.json()) as { version: string }).version).toBe('2.1.0');

    const md = await fetch(`${base}/${completeId}/export/markdown`);
    expect(md.headers.get('content-type')).toContain('text/markdown');
    expect(await md.text()).toContain('export-fixture');

    const badge = (await (await fetch(`${base}/${completeId}/export/badge.json`)).json()) as { schemaVersion: number };
    expect(badge.schemaVersion).toBe(1);
    const svg = await fetch(`${base}/${completeId}/export/badge.svg`);
    expect(svg.headers.get('content-type')).toContain('image/svg+xml');
    expect(await svg.text()).toMatch(/^<svg/);
  });

  it('returns JSON errors for unknown analyses, unfinished analyses, and unknown formats', async () => {
    const missing = await fetch(`${base}/no-such-id/export/sarif`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'Analysis not found' });

    const pending = await fetch(`${base}/${pendingId}/export/sarif`);
    expect(pending.status).toBe(409);

    const unknown = await fetch(`${base}/${completeId}/export/pdf`);
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { error: string }).error).toBe('Unknown export format');
  });
});
