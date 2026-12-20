import type { GapSeverity, IssueSeverity, FindingLevel, HealthScore } from '../types';

export const GAP_CATEGORY_LABELS: Record<string, string> = {
  no_test:                 'No Test Coverage',
  missing_error_test:      'Error Path Not Tested',
  missing_edge_case:       'Edge Cases Missing',
  missing_auth_test:       'Auth Not Tested',
  missing_integration_test:'Integration Test Missing',
  partial_test:            'Partial Coverage',
};

export const ISSUE_CATEGORY_LABELS: Record<string, string> = {
  environment:   'Environment',
  runtime:       'Runtime',
  package:       'Package',
  ports:         'Ports',
  docker:        'Docker',
  ci:            'CI/CD',
  documentation: 'Documentation',
  scripts:       'Scripts',
  security:      'Security',
  dependencies:  'Dependencies',
  supply_chain:  'Supply chain',
  tests:         'Test hygiene',
};

/** True for files with no test evidence (the statuses the score treats as untested). */
export function isUntested(status: string): boolean {
  return status === 'NOT_TESTED' || status === 'NOT_ENOUGH_EVIDENCE';
}

export const COVERAGE_STATUS_LABELS: Record<string, string> = {
  DIRECTLY_TESTED:     'Tested',
  INDIRECTLY_TESTED:   'Tested indirectly',
  PARTIALLY_TESTED:    'Referenced by name',
  NOT_ENOUGH_EVIDENCE: 'No evidence',
  NOT_TESTED:          'No tests',
};

type Severity = GapSeverity | IssueSeverity | FindingLevel;

export function severityBadgeClass(s: Severity): string {
  switch (s) {
    case 'critical': return 'nb-badge-critical';
    case 'high':     return 'nb-badge-high';
    case 'medium':   return 'nb-badge-medium';
    case 'info':     return 'nb-badge-info';
    default:         return 'nb-badge-low';
  }
}

/** Flat fill for a severity (cards, meters, stripes). */
export function severityFill(s: Severity): string {
  switch (s) {
    case 'critical': return 'bg-crit';
    case 'high':     return 'bg-high';
    case 'medium':   return 'bg-med';
    case 'info':     return 'bg-info';
    default:         return 'bg-card';
  }
}

/** Fill colour for a grade: the stamp, the badge, and the score meters share it. */
export function gradeFill(grade: HealthScore['grade']): string {
  switch (grade) {
    case 'A': return 'bg-ok';
    case 'B': return 'bg-info';
    case 'C': return 'bg-med';
    case 'D': return 'bg-high';
    case 'F': return 'bg-crit';
  }
}

/** Fill for a 0–100 score, on the same scale as grades. */
export function scoreFill(score: number): string {
  if (score >= 90) return 'bg-ok';
  if (score >= 80) return 'bg-info';
  if (score >= 70) return 'bg-med';
  if (score >= 60) return 'bg-high';
  return 'bg-crit';
}

export function shortPath(p: string, segments = 3): string {
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length <= segments) return p;
  return '…/' + parts.slice(-segments).join('/');
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
}

export function confidencePct(c: number): string {
  return `${Math.round(c * 100)}%`;
}

export function stateColor(state: string): string {
  switch (state) {
    case 'healthy':          return 'text-green-400';
    case 'needs_attention':  return 'text-yellow-400';
    case 'critical':         return 'text-red-400';
    default:                 return 'text-gray-400';
  }
}

export function stateLabel(state: string): string {
  switch (state) {
    case 'healthy':         return 'Healthy';
    case 'needs_attention': return 'Needs Attention';
    case 'critical':        return 'Critical Issues';
    default:                return 'Unknown';
  }
}
