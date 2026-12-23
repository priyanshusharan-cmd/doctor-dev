import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import InlineCode from './InlineCode';
import ConfigIssueCard from './ConfigIssueCard';
import HotspotsTable from './HotspotsTable';
import RepoSelector from './RepoSelector';
import ComparisonPanel from './ComparisonPanel';
import FixPlanPanel from './FixPlanPanel';
import HealthScoreCard from './HealthScoreCard';
import HistoryDrawer from './HistoryDrawer';
import RoutesPanel from './RoutesPanel';
import ScoreTrend, { trendPoints } from './ScoreTrend';
import { api, type AnalysisPollResponse } from '../api/client';
import type { ChangeHotspot, ConfigIssue, FixStep, HealthScore, RouteInfo } from '../types';

const score = (over: Partial<HealthScore>): HealthScore => ({ overall: 80, testing: 70, configuration: 85, security: 90, grade: 'B', state: 'healthy', factors: [], ...over });

afterEach(cleanup);

const issue: ConfigIssue = {
  id: '1', severity: 'high', confidence: 0.8, category: 'dependencies',
  title: '`morgan` is imported but not declared in package.json',
  description: 'It only resolves through hoisting.',
  recommendedFix: 'Add `morgan` to dependencies.',
  filePath: 'src/server.ts', line: 3, evidence: ['Imported in src/server.ts'],
  fix: { label: 'Declare it', language: 'bash', content: 'npm install morgan' },
};

const hot = (filePath: string, coverageStatus: ChangeHotspot['coverageStatus'], commits: number): ChangeHotspot => ({
  filePath, commits, authors: 1, lastChanged: '2026-12-01T00:00:00Z', importance: 'medium', coverageStatus, risk: 0.5,
});

describe('InlineCode', () => {
  it('renders backticked spans as code and leaves unmatched backticks alone', () => {
    const { container, rerender } = render(<InlineCode text="Use `npm ci` not `npm install`" />);
    expect([...container.querySelectorAll('code')].map((c) => c.textContent)).toEqual(['npm ci', 'npm install']);
    rerender(<InlineCode text="a ` stray backtick" />);
    expect(container.querySelector('code')).toBeNull();
    expect(container.textContent).toBe('a ` stray backtick');
  });
});

describe('ConfigIssueCard', () => {
  it('is collapsed until opened, then shows the fix, evidence, and quick fix', () => {
    render(<ConfigIssueCard issue={issue} />);
    expect(screen.queryByText('npm install morgan')).toBeNull();
    const toggle = screen.getByRole('button', { expanded: false });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('npm install morgan')).toBeTruthy();
    expect(screen.getByText('Imported in src/server.ts')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy fix: Declare it' })).toBeTruthy();
  });
});

describe('HotspotsTable', () => {
  const rows = [hot('src/a.ts', 'NOT_TESTED', 9), hot('src/b.ts', 'DIRECTLY_TESTED', 7)];

  it('lists every hotspot in full mode and only untested ones in compact mode', () => {
    const { rerender } = render(<HotspotsTable hotspots={rows} />);
    expect(screen.getByText('9 commits')).toBeTruthy();
    expect(screen.getByText('7 commits')).toBeTruthy();
    rerender(<HotspotsTable hotspots={rows} compact />);
    expect(screen.queryByText('7 commits')).toBeNull();
  });

  it('shows an all-clear state when every busy file is tested', () => {
    render(<HotspotsTable hotspots={[rows[1]]} compact />);
    expect(screen.getByText('Every frequently changed file has tests')).toBeTruthy();
  });
});

describe('RepoSelector', () => {
  it('submits the path with the chosen options', () => {
    const onAnalyze = vi.fn();
    render(<RepoSelector onAnalyze={onAnalyze} onDemo={() => undefined} isLoading={false} error={null} />);
    fireEvent.change(screen.getByLabelText('Repository URL or path'), { target: { value: ' /work/app ' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Known vulnerabilities' }));
    fireEvent.click(screen.getByRole('button', { name: /Analyze/ }));
    expect(onAnalyze).toHaveBeenCalledWith('/work/app', { runTests: false, generateTests: true, checkVulnerabilities: true });
  });

  it('never runs tests for GitHub repositories', () => {
    const onAnalyze = vi.fn();
    render(<RepoSelector onAnalyze={onAnalyze} onDemo={() => undefined} isLoading={false} error={null} />);
    fireEvent.change(screen.getByLabelText('Repository URL or path'), { target: { value: 'expressjs/express' } });
    expect((screen.getByRole('switch', { name: 'Run the test suite' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Analyze/ }));
    expect(onAnalyze.mock.calls[0][1].runTests).toBe(false);
  });

  it('shows errors as an alert', () => {
    render(<RepoSelector onAnalyze={() => undefined} onDemo={() => undefined} isLoading={false} error="Repository path does not exist" />);
    expect(screen.getByRole('alert').textContent).toContain('Repository path does not exist');
  });
});

describe('ComparisonPanel', () => {
  it('shows the grade change and new versus fixed findings', () => {
    render(<ComparisonPanel comparison={{
      previousScannedAt: new Date(Date.now() - 3_600_000).toISOString(), scoreBefore: 63, gradeBefore: 'D', scoreAfter: 81, gradeAfter: 'B',
      newFindings: [], fixedFindings: [{ key: 'k', kind: 'issue', title: '`npm ci` will fail', severity: 'high' }], unchanged: 4,
    }} />);
    expect(screen.getByText('+18')).toBeTruthy();
    expect(screen.getByText('npm ci will fail')).toBeTruthy();
    expect(screen.getByText('None.')).toBeTruthy();
  });
});

describe('FixPlanPanel', () => {
  const step = (over: Partial<FixStep>): FixStep => ({ title: 'Commit a lockfile', action: 'Run npm install', dimension: 'configuration', quickFix: true, gain: 4.2, scoreAfter: 58, gradeAfter: 'F', ...over });

  it('names the grade the plan reaches, and what each fix adds', () => {
    render(<FixPlanPanel score={score({ overall: 54, grade: 'F' })} plan={{ stepsToNextGrade: 2, steps: [step({}), step({ title: 'Test `POST /login`', gain: 3, scoreAfter: 61, gradeAfter: 'D', quickFix: false })] }} />);
    expect(screen.getByText('2 fixes to grade D')).toBeTruthy();
    expect(screen.getByText('+4.2')).toBeTruthy();
    expect(screen.getByLabelText('Score after this fix: 61, grade D')).toBeTruthy();
    expect(screen.getAllByText('quick fix')).toHaveLength(1);
  });
});

describe('HealthScoreCard', () => {
  it('says so when testing was not scored, instead of showing a perfect bar', () => {
    render(<HealthScoreCard score={score({ testing: 100, notScored: ['testing'] })} />);
    expect(screen.getByText(/not scored/)).toBeTruthy();
    expect(screen.queryByText('100')).toBeNull();
  });
});

describe('RoutesPanel', () => {
  const route = (method: string, path: string, tested?: boolean): RouteInfo => ({ method, path, tested, filePath: 'src/r.ts', line: 1 });

  it('opens on untested routes and can show the rest', () => {
    render(<RoutesPanel routes={[route('GET', '/a', true), route('POST', '/b', false), route('GET', '/example')]} />);
    expect(screen.getByText('/b')).toBeTruthy();
    expect(screen.queryByText('/a')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /All/ }));
    expect(screen.getByText('/a')).toBeTruthy();
    // Routes in example code carry no verdict and are left out
    expect(screen.queryByText('/example')).toBeNull();
  });
});

describe('ScoreTrend', () => {
  const scan = (id: string, day: number, repositoryPath = '/app', overall = 70): AnalysisPollResponse => ({
    id, status: 'complete', statusLabel: '', repositoryPath, createdAt: `2026-12-0${day}T00:00:00Z`,
    scores: { overall, testing: 60, configuration: 80, security: 90, grade: 'C', issues: 1, gaps: 2 },
  });
  afterEach(() => vi.restoreAllMocks());

  it('keeps finished scans of the same repository, oldest first', () => {
    const running = { ...scan('x', 5), status: 'scanning', scores: undefined };
    expect(trendPoints([scan('c', 3), running, scan('other', 1, '/other'), scan('a', 1)], '/app').map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('draws a bar per scan and opens an earlier report', async () => {
    vi.spyOn(api, 'listAnalyses').mockResolvedValue([scan('c', 3, '/app', 82), scan('b', 2), scan('a', 1)]);
    const onOpen = vi.fn();
    render(<ScoreTrend repositoryPath="/app" analysisId="c" onOpen={onOpen} />);
    const bars = await screen.findAllByRole('button');
    expect(bars).toHaveLength(3);
    expect((bars[2] as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(bars[0]);
    expect(onOpen).toHaveBeenCalledWith('a');
    // The line below the chart follows the bar in focus, and starts on this report
    expect(screen.getByText(/this report/)).toBeTruthy();
    fireEvent.focus(bars[0]);
    expect(screen.queryByText(/\(this report\)/)).toBeNull();
  });

  it('hides a trend that never moved', async () => {
    const list = vi.spyOn(api, 'listAnalyses').mockResolvedValue([scan('c', 3), scan('b', 2), scan('a', 1)]);
    const { container } = render(<ScoreTrend repositoryPath="/app" analysisId="c" onOpen={() => undefined} />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
  });

  it('stays out of the way with too little history, or when it cannot be loaded', async () => {
    const list = vi.spyOn(api, 'listAnalyses').mockResolvedValue([scan('b', 2), scan('a', 1)]);
    const { container, rerender } = render(<ScoreTrend repositoryPath="/app" analysisId="b" onOpen={() => undefined} />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(container.innerHTML).toBe('');
    list.mockRejectedValue(new Error('offline'));
    rerender(<ScoreTrend repositoryPath="/app" analysisId="z" onOpen={() => undefined} />);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(container.innerHTML).toBe('');
  });
});

describe('HistoryDrawer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('lists scans with their grade and opens the chosen one', async () => {
    vi.spyOn(api, 'listAnalyses').mockResolvedValue([{
      id: 'a', status: 'complete', statusLabel: '', repositoryPath: '/work/app', createdAt: new Date().toISOString(),
      scores: { overall: 88, testing: 80, configuration: 90, security: 95, grade: 'B', issues: 3, gaps: 4 },
    }]);
    const onSelect = vi.fn();
    render(<HistoryDrawer isOpen onClose={() => undefined} onSelect={onSelect} />);
    expect(await screen.findByLabelText('Grade B, 88 out of 100')).toBeTruthy();
    fireEvent.click(screen.getByText('/work/app'));
    expect(onSelect).toHaveBeenCalledWith('a');
  });

  it('shows an error instead of an empty list when history cannot be loaded', async () => {
    vi.spyOn(api, 'listAnalyses').mockRejectedValue(new Error('Server is down'));
    render(<HistoryDrawer isOpen onClose={() => undefined} onSelect={() => undefined} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Server is down');
  });
});
