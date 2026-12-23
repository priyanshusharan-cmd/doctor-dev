import { SECURITY_CATEGORIES, TESTING_CATEGORIES } from '../types';
import { gradeOf, ROUTE_GAP_PREFIX, scoreExact, type ScoreInput } from './prioritizationService';
import type { FixPlan, FixStep, ScoreDimension } from '../types';

// Which few fixes raise the score most? Each candidate is scored by removing it from the
// analysis and scoring again, so the gains are the model's own numbers, not guesses.

const MAX_STEPS = 6;
/** Candidates scored in the first round; later rounds only re-score the best of them. */
const MAX_CANDIDATES = 120;
const SHORTLIST = 20;
/** Steps worth less than this are noise. */
const MIN_GAIN = 0.25;

interface Candidate extends Omit<FixStep, 'gain' | 'scoreAfter' | 'gradeAfter'> {
  apply(input: ScoreInput): ScoreInput;
}

function candidates(input: ScoreInput): Candidate[] {
  const out: Candidate[] = [];
  for (const i of input.configIssues) {
    if (i.severity === 'info') continue;
    const dimension: ScoreDimension = SECURITY_CATEGORIES.has(i.category) ? 'security' : TESTING_CATEGORIES.has(i.category) ? 'testing' : 'configuration';
    out.push({
      title: i.title, action: i.recommendedFix, dimension, filePath: i.filePath, line: i.line, quickFix: i.fix !== undefined,
      apply: (s) => ({ ...s, configIssues: s.configIssues.filter((x) => x.id !== i.id) }),
    });
  }

  // One sitting covers a file: its own tests, or all the routes it defines
  const byFile = new Map<string, { routes: Set<string>; untested: boolean; other: Set<string>; names: string[] }>();
  for (const g of input.testGaps) {
    const entry = byFile.get(g.filePath) ?? { routes: new Set(), untested: false, other: new Set(), names: [] };
    if (g.title.startsWith(ROUTE_GAP_PREFIX)) { entry.routes.add(g.id); entry.names.push(g.title.slice(ROUTE_GAP_PREFIX.length)); }
    else if (g.category === 'no_test' || g.category === 'partial_test') entry.untested = true;
    else entry.other.add(g.id);
    byFile.set(g.filePath, entry);
  }
  for (const [filePath, entry] of byFile) {
    if (entry.routes.size > 0) {
      const n = entry.routes.size;
      out.push({
        title: n === 1 ? `Test ${entry.names[0]}` : `Test the ${n} API routes in ${filePath}`, dimension: 'testing', filePath, quickFix: false,
        action: `Call ${entry.names.slice(0, 3).join(', ')}${n > 3 ? ` and ${n - 3} more` : ''} from an integration test, with one success and one failure case each.`,
        apply: (s) => ({ ...s, testGaps: s.testGaps.filter((g) => !entry.routes.has(g.id)) }),
      });
    }
    if (entry.untested) {
      out.push({
        title: `Add a test that loads ${filePath}`, dimension: 'testing', filePath, quickFix: false,
        action: 'Import it in a test and check its main behaviour. TestPilot lists the cases worth covering.',
        apply: (s) => ({
          ...s,
          mappings: s.mappings.map((m) => (m.sourceFile === filePath ? { ...m, coverageStatus: 'DIRECTLY_TESTED' as const } : m)),
          testGaps: s.testGaps.filter((g) => g.filePath !== filePath || entry.routes.has(g.id)),
          testProfile: s.testProfile.totalTestFiles > 0 ? s.testProfile : { ...s.testProfile, totalTestFiles: 1 },
        }),
      });
    }
    if (entry.other.size > 0) {
      out.push({
        title: `Test the failure paths of ${filePath}`, dimension: 'security', filePath, quickFix: false,
        action: 'Assert what happens with missing, wrong, and expired credentials, or a declined payment.',
        apply: (s) => ({ ...s, testGaps: s.testGaps.filter((g) => !entry.other.has(g.id)) }),
      });
    }
  }
  return out.slice(0, MAX_CANDIDATES);
}

/** Choose fixes greedily: at every step the one that raises the score most, given the ones before it. */
export function planFixes(input: ScoreInput): FixPlan | undefined {
  const start = scoreExact(input);
  let pool = candidates(input);
  if (pool.length === 0) return undefined;

  const steps: FixStep[] = [];
  let current = input;
  let score = start;
  while (steps.length < MAX_STEPS && pool.length > 0) {
    const ranked = pool
      .map((c) => ({ c, after: scoreExact(c.apply(current)) }))
      .sort((a, b) => b.after - a.after);
    const [{ c, after }] = ranked;
    if (after - score < MIN_GAIN) break;
    const { apply, ...step } = c;
    steps.push({ ...step, gain: Math.round((after - score) * 10) / 10, scoreAfter: Math.round(after), gradeAfter: gradeOf(Math.round(after)) });
    current = apply(current);
    score = after;
    pool = ranked.slice(1, SHORTLIST + 1).map((r) => r.c);
  }
  if (steps.length === 0) return undefined;
  const from = gradeOf(Math.round(start));
  const better = steps.findIndex((s) => s.gradeAfter !== from);
  return { steps, ...(better >= 0 ? { stepsToNextGrade: better + 1 } : {}) };
}
