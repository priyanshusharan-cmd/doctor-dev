import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import InlineCode from './InlineCode';
import ConfigIssueCard from './ConfigIssueCard';
import HotspotsTable from './HotspotsTable';
import RepoSelector from './RepoSelector';
import ComparisonPanel from './ComparisonPanel';
import type { ChangeHotspot, ConfigIssue } from '../types';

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
