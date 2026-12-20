import { describe, expect, it } from 'vitest';
import { formatDuration, gradeFill, isUntested, scoreFill, severityBadgeClass, shortPath } from './utils';

describe('presentation helpers', () => {
  it('maps severities and grades to one shared colour scale', () => {
    expect(severityBadgeClass('critical')).toBe('nb-badge-critical');
    expect(severityBadgeClass('info')).toBe('nb-badge-info');
    expect(severityBadgeClass('low')).toBe('nb-badge-low');
    expect(['A', 'B', 'C', 'D', 'F'].map((g) => gradeFill(g as 'A'))).toEqual(['bg-ok', 'bg-info', 'bg-med', 'bg-high', 'bg-crit']);
    // Score bands line up with the grade cut-offs
    expect([95, 85, 75, 65, 10].map(scoreFill)).toEqual(['bg-ok', 'bg-info', 'bg-med', 'bg-high', 'bg-crit']);
  });

  it('treats missing evidence as untested', () => {
    expect(isUntested('NOT_TESTED')).toBe(true);
    expect(isUntested('NOT_ENOUGH_EVIDENCE')).toBe(true);
    expect(isUntested('INDIRECTLY_TESTED')).toBe(false);
  });

  it('shortens paths and formats durations', () => {
    expect(shortPath('a/b/c/d/e.ts')).toBe('…/c/d/e.ts');
    expect(shortPath('src/a.ts')).toBe('src/a.ts');
    expect(formatDuration(850)).toBe('850ms');
    expect(formatDuration(1500)).toBe('1.5s');
    expect(formatDuration(125_000)).toBe('2m 5s');
  });
});
