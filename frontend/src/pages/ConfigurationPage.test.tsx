import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import DependencyPanel from '../components/DependencyPanel';
import demo from '../tests/demo-result.json';
import type { AnalysisResult, DependencyReport, EnvVarInfo } from '../types';
import ConfigurationPage from './ConfigurationPage';

afterEach(cleanup);

const variable = (name: string, over: Partial<EnvVarInfo> = {}): EnvVarInfo => ({ name, category: 'APPLICATION', definedIn: [], usedIn: ['src/a.ts'], hasDefault: false, isSecret: false, ...over });

describe('environment variables', () => {
  it('repeats what the analysis found out, instead of judging again', () => {
    const base = demo as unknown as AnalysisResult;
    const envVars = [variable('MISSING_KEY', { undocumented: true }), variable('MAYBE_KEY', { undocumented: true, optional: true }), variable('ELSEWHERE_KEY'), variable('CODED_KEY', { hasDefault: true })];
    render(<ConfigurationPage result={{ ...base, configHealth: { ...base.configHealth, envVars } }} />);
    const row = (name: string): HTMLElement => screen.getByText(name).closest('tr')!;
    expect(within(row('MISSING_KEY')).getByText('not documented')).toBeTruthy();
    expect(within(row('MAYBE_KEY')).getByText('optional')).toBeTruthy();
    expect(within(row('ELSEWHERE_KEY')).getByText('docs or deploy files')).toBeTruthy();
    expect(within(row('CODED_KEY')).getByText('default in code')).toBeTruthy();
  });
});

describe('DependencyPanel', () => {
  const report: DependencyReport = { manifests: ['pyproject.toml'], declared: 12, unlisted: [], devOnlyInProduction: [], unused: [], lockfiles: ['uv.lock'] };

  it('names a Python manifest and its lockfile', () => {
    render(<DependencyPanel report={report} />);
    expect(screen.getByText('12 declared · pyproject.toml')).toBeTruthy();
    expect(screen.getByText('uv.lock')).toBeTruthy();
    expect(screen.queryByText(/No lockfile committed/)).toBeNull();
  });

  it('says what it covers when there is nothing to check', () => {
    render(<DependencyPanel report={{ ...report, manifests: [], lockfiles: [] }} />);
    expect(screen.getByText(/JavaScript, TypeScript, and Python/)).toBeTruthy();
  });
});
