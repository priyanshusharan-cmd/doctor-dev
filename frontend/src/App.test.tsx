import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import demo from './tests/demo-result.json';

// The whole dashboard against a recorded analysis of demo-repository. Only the network is
// replaced, so a field the backend renames or a page that cannot render real data fails here.

const ID = demo.analysisId;
const finished = { id: ID, status: 'complete', statusLabel: 'Analysis complete', repositoryPath: './demo-repository', createdAt: demo.scannedAt, result: demo };
const { result: _result, ...summary } = finished;

function serve(routes: Record<string, () => { status?: number; body: unknown }>): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${input}`;
    const route = routes[key];
    if (!route) throw new Error(`Unexpected request: ${key}`);
    const { status = 200, body } = route();
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('dashboard', () => {
  it('starts on the landing page and explains a rejected path', async () => {
    serve({ 'POST /api/analyze': () => ({ status: 400, body: { error: 'Repository path does not exist: /nope' } }) });
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Find what will break');
    await userEvent.type(screen.getByLabelText('Repository URL or path'), '/nope');
    await userEvent.click(screen.getByRole('button', { name: /^Analyze$/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('does not exist');
  });

  it('runs an analysis, polls it, and shows the report', async () => {
    let polls = 0;
    const fetchMock = serve({
      'POST /api/analyze': () => ({ status: 202, body: { analysisId: ID, status: 'pending' } }),
      [`GET /api/analysis/${ID}`]: () => ({ body: polls++ === 0 ? { ...summary, status: 'analyzing_code', statusLabel: 'Reading code' } : finished }),
      'GET /api/analyses': () => ({ body: [summary] }),
    });
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /Try the demo repo/ }));
    expect(await screen.findByText(/Reading code/, undefined, { timeout: 4_000 })).toBeTruthy();
    expect(await screen.findByRole('img', { name: `Grade ${demo.healthScore.grade}` }, { timeout: 4_000 })).toBeTruthy();
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ repositoryPath: './demo-repository', runTests: false });
    expect(window.location.search).toBe(`?analysis=${ID}`);
  }, 12_000);

  it('opens a shared link and renders every section from real data', async () => {
    window.history.replaceState(null, '', `/?analysis=${ID}&tab=testing`);
    serve({ [`GET /api/analysis/${ID}`]: () => ({ body: finished }), 'GET /api/analyses': () => ({ body: [summary] }) });
    render(<App />);
    expect(await screen.findByText('/api/auth/change-password')).toBeTruthy();

    const open = async (name: string): Promise<void> => { await userEvent.click(within(screen.getByRole('navigation', { name: 'Report sections' })).getByRole('button', { name })); };
    await open('Overview');
    const plan = demo.fixPlan!;
    expect(screen.getByText(`${plan.stepsToNextGrade} fixes to grade ${plan.steps[plan.stepsToNextGrade! - 1].gradeAfter}`)).toBeTruthy();
    await open('ConfigDoctor');
    expect(screen.getByText(/after skipping devDependencies/)).toBeTruthy();
    await open('Validation');
    expect(screen.getByRole('button', { name: 'Validation' }).getAttribute('aria-current')).toBe('page');
    await open('Report');
    expect(screen.getByText('Give it to your coding agent')).toBeTruthy();
    expect(window.location.search).toContain('tab=report');
  });

  it('says so when a shared link points to an analysis that is gone', async () => {
    window.history.replaceState(null, '', '/?analysis=gone');
    serve({ 'GET /api/analysis/gone': () => ({ status: 404, body: { error: 'Analysis not found' } }) });
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain('Analysis not found');
  });

  it('downloads a Markdown report with the fix plan in it', async () => {
    window.history.replaceState(null, '', `/?analysis=${ID}&tab=report`);
    serve({ [`GET /api/analysis/${ID}`]: () => ({ body: finished }), 'GET /api/analyses': () => ({ body: [summary] }) });
    const blobs: Blob[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blobs.push(b); return 'blob:x'; }, revokeObjectURL: () => undefined }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Markdown' }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const text = await new Promise<string>((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(blobs[0]); });
    expect(text).toContain('### Fastest way up');
    expect(text).toContain(demo.fixPlan!.steps[0].title);
    click.mockRestore();
  });
});
