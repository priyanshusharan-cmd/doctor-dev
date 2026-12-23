import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { serveMcp } from './server';
import { cleanupFixtures, commitAll, fixtureRepo, gitInit, writeFiles } from '../tests/fixtures';

afterEach(cleanupFixtures);

const META = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
interface Reply { id: unknown; result?: Record<string, never> & { [k: string]: unknown }; error?: { code: number; message: string; data?: unknown } }

/** Send messages to a fresh server and collect every reply, by request id. */
async function talk(cwd: string, messages: unknown[]): Promise<Map<unknown, Reply>> {
  const input = new PassThrough();
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  output.on('data', (c: Buffer) => chunks.push(c));
  for (const m of messages) input.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`);
  input.end();
  await serveMcp(cwd, input, output);
  const replies = Buffer.concat(chunks).toString().trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Reply);
  return new Map(replies.map((r) => [r.id, r]));
}
const request = (id: number, method: string, params: object = {}): object => ({ jsonrpc: '2.0', id, method, params });
const call = (id: number, name: string, args: object = {}): object => request(id, 'tools/call', { name, arguments: args, _meta: META });
const textOf = (r: Reply | undefined): string => (r?.result?.content as unknown as Array<{ text: string }>)[0].text;

const FILES = {
  'package.json': JSON.stringify({ name: 'shop', scripts: { test: 'vitest run' }, devDependencies: { vitest: '^3' } }),
  'src/auth/login.ts': 'export function login(user: string) {\n  return user;\n}\n',
  'src/cart.ts': 'export function total(n: number) {\n  return n;\n}\n',
  'src/cart.test.ts': "import { total } from './cart';\nit('totals', () => total(1));\n",
  '.github/workflows/ci.yml': 'on: push\npermissions: {}\njobs:\n  a:\n    steps:\n      - run: npm run missing\n      - run: npm ci && npm test\n',
};

describe('protocol', () => {
  it('serves the 2026-07-28 revision without a handshake', async () => {
    const replies = await talk(fixtureRepo(FILES), [request(1, 'server/discover', { _meta: META }), request(2, 'tools/list', { _meta: META })]);
    expect(replies.get(1)?.result).toMatchObject({ resultType: 'complete', capabilities: { tools: {} }, cacheScope: 'public', ttlMs: expect.any(Number) });
    expect(replies.get(1)?.result?.supportedVersions).toContain('2026-07-28');
    const tools = replies.get(2)?.result?.tools as unknown as Array<{ name: string; inputSchema: { type: string }; annotations: object }>;
    expect(tools.map((t) => t.name)).toEqual(['scan_repository', 'review_changes', 'explain_finding', 'suggest_tests']);
    expect(tools.every((t) => t.inputSchema.type === 'object')).toBe(true);
    expect(tools[0].annotations).toMatchObject({ readOnlyHint: true });
  });

  it('still serves clients that open with initialize', async () => {
    const replies = await talk(fixtureRepo(FILES), [
      request(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } }),
      { jsonrpc: '2.0', method: 'notifications/initialized' }, request(2, 'ping'), request(3, 'tools/list'),
      request(4, 'initialize', { protocolVersion: '1999-01-01' }),
    ]);
    expect(replies.size).toBe(4); // the notification gets no answer
    expect(replies.get(1)?.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'doctor-dev' } });
    expect(replies.get(2)?.result).toEqual({});
    expect(replies.get(3)?.result).not.toHaveProperty('resultType');
    expect(replies.get(4)?.result?.protocolVersion).toBe('2025-11-25');
  });

  it('answers protocol mistakes with the right errors', async () => {
    const replies = await talk(fixtureRepo(FILES), [
      request(1, 'tools/list', { _meta: { ...META, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } }),
      request(2, 'tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } }),
      request(3, 'nope'), call(4, 'rm_rf'), '{broken',
    ]);
    expect(replies.get(1)?.error).toMatchObject({ code: -32022, data: { requested: '1900-01-01', supported: expect.arrayContaining(['2026-07-28']) } });
    expect(replies.get(2)?.error?.code).toBe(-32602);
    expect(replies.get(3)?.error?.code).toBe(-32601);
    expect(replies.get(4)?.error).toMatchObject({ code: -32602, message: 'Unknown tool: rm_rf' });
    expect(replies.get(null)?.error?.code).toBe(-32700);
  });
});

describe('tools', () => {
  it('scans, then explains a finding by the id it listed', async () => {
    const repo = fixtureRepo(FILES);
    const scan = (await talk(repo, [call(1, 'scan_repository', { min_severity: 'high' })])).get(1);
    const findings = (scan?.result?.structuredContent as unknown as { findings: Array<{ id: string; title: string }> }).findings;
    const missing = findings.find((f) => f.title.includes('npm run missing'));
    expect(textOf(scan)).toContain(`[${missing?.id}] HIGH`);
    // A different process gives the same finding the same id
    const explained = (await talk(repo, [call(1, 'explain_finding', { id: missing!.id })])).get(1);
    expect(textOf(explained)).toContain('Fix:');
    expect(textOf(explained)).toContain('.github/workflows/ci.yml:6');
  });

  it('reviews uncommitted work, naming the functions that changed', async () => {
    const repo = fixtureRepo(FILES);
    await gitInit(repo);
    await commitAll(repo, 'first');
    writeFiles(repo, { 'src/auth/login.ts': 'export function login(user: string) {\n  return user.trim();\n}\n', 'src/refund.ts': 'export function refund() {\n  return 1;\n}\n' });
    const review = (await talk(repo, [call(1, 'review_changes')])).get(1);
    expect(review?.result?.structuredContent).toMatchObject({ filesChanged: 2, untested: [{ file: 'src/auth/login.ts', changed: ['login'] }, { file: 'src/refund.ts', changed: ['refund'] }] });
  });

  it('suggests tests in the repository\'s own framework', async () => {
    const reply = (await talk(fixtureRepo(FILES), [call(1, 'suggest_tests', { file: 'src/auth/login.ts' })])).get(1);
    expect(textOf(reply)).toContain('src/auth/login.test.ts');
    expect(textOf(reply)).toContain("from 'vitest'");
  });

  it('reports bad arguments and failed scans as readable tool errors', async () => {
    const replies = await talk(fixtureRepo(FILES), [
      call(1, 'scan_repository', { path: 'no-such-folder' }), call(2, 'scan_repository', { limit: 0 }),
      call(3, 'explain_finding', { id: 'deadbeef' }), call(4, 'review_changes', { since: '--output=/tmp/x' }),
    ]);
    for (const id of [1, 2, 3, 4]) expect(replies.get(id)?.result?.isError).toBe(true);
    expect(textOf(replies.get(4))).toContain('Not a git revision');
  });
});
