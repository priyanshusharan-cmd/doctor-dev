import { useState } from 'react';
import { FlaskConical, Route, FileCode2, GitCommitHorizontal, CheckCircle2, ChevronDown, ListChecks, Target } from 'lucide-react';
import TestGapCard from '../components/TestGapCard';
import HotspotsTable, { HotspotsHeading } from '../components/HotspotsTable';
import TeamHistoryPanel from '../components/TeamHistoryPanel';
import { EmptyState, SectionHeading, Stat } from '../components/ui';
import { shortPath, severityFill } from '../lib/utils';
import type { AnalysisResult, GapSeverity } from '../types';

interface Props { result: AnalysisResult }

type SortBy = 'severity' | 'confidence' | 'category';
const GAPS_PREVIEW = 8;
const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const METHOD_FILL: Record<string, string> = { GET: 'bg-ok', POST: 'bg-info', PUT: 'bg-med', PATCH: 'bg-high', DELETE: 'bg-crit' };

export default function TestingPage({ result }: Props) {
  const { testProfile, testGaps, generatedTests, routes, repositoryProfile } = result;
  const [sortBy, setSortBy] = useState<SortBy>('severity');
  const [severity, setSeverity] = useState<GapSeverity | 'all'>('all');
  const [showGenerated, setShowGenerated] = useState(false);
  const [showSuites, setShowSuites] = useState(false);
  const [showAllGaps, setShowAllGaps] = useState(false);

  const evidence = result.testEvidence;
  const pct = testProfile.coverage.status === 'ACTUAL_COVERAGE' ? testProfile.coverage.percentage : undefined;
  const evidencePct = evidence && evidence.productionFiles > 0 ? Math.round(evidence.weightedRatio * 100) : undefined;

  const untestedRouteKeys = new Set(testGaps.filter((g) => g.title.startsWith('API route not tested: ')).map((g) => `${g.filePath}:${g.lineStart}`));
  const untestedRoutes = routes.filter((r) => untestedRouteKeys.has(`${r.filePath}:${r.line}`));
  const counts = (['critical', 'high', 'medium', 'low'] as const).map((s) => [s, testGaps.filter((g) => g.severity === s).length] as const);

  const shown = testGaps
    .filter((g) => severity === 'all' || g.severity === severity)
    .sort((a, b) => sortBy === 'severity' ? SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
      : sortBy === 'confidence' ? b.confidence - a.confidence : a.category.localeCompare(b.category));
  const hygiene = result.testHygiene;

  return (
    <div className="space-y-8 nb-rise">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Source files" value={repositoryProfile.sourceFiles.length.toLocaleString()} />
        <Stat label="Test files" value={testProfile.totalTestFiles.toLocaleString()} sub={`${testProfile.totalTestCount.toLocaleString()} test cases`} fill="bg-pilot" />
        <Stat label={pct !== undefined ? 'Line coverage' : 'Test evidence'} value={pct !== undefined ? `${pct}%` : evidencePct !== undefined ? `${evidencePct}%` : 'n/a'}
          sub={pct !== undefined ? 'From a coverage report' : 'Importance-weighted estimate'} fill={(pct ?? evidencePct ?? 0) >= 70 ? 'bg-ok' : (pct ?? evidencePct ?? 0) >= 40 ? 'bg-med' : 'bg-crit'} />
        <Stat label="Testing gaps" value={testGaps.length} sub={`${counts[0][1]} critical`} fill={testGaps.length === 0 ? 'bg-ok' : counts[0][1] > 0 ? 'bg-crit' : 'bg-high'} />
      </div>

      {evidence && evidence.productionFiles > 0 && (
        <section>
          <SectionHeading Icon={Target} title="Where the test evidence comes from" hint={`${evidence.productionFiles} production files, traced through imports`} tone="bg-pilot" />
          <div className="nb-card p-4">
            <div className="flex h-10 border-3 border-ink" aria-hidden="true">
              {([['bg-ok', evidence.directlyTested], ['bg-info', evidence.indirectlyTested], ['bg-pilot', evidence.partiallyTested], ['bg-card', evidence.untested]] as const)
                .filter(([, n]) => n > 0)
                .map(([fill, n], i) => <div key={fill} className={`${fill} ${i > 0 ? 'border-l-3 border-ink' : ''}`} style={{ width: `${(n / evidence.productionFiles) * 100}%` }} />)}
            </div>
            <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
              {([['bg-ok', 'Imported by a test', evidence.directlyTested], ['bg-info', 'Loaded indirectly', evidence.indirectlyTested],
                ['bg-pilot', 'Matched by name or URL', evidence.partiallyTested], ['bg-card', 'No evidence', evidence.untested]] as const).map(([fill, label, n]) => (
                <div key={label} className="flex items-center gap-2">
                  <span className={`w-4 h-4 ${fill} border-2 border-ink shrink-0`} />
                  <dt className="text-sm text-ink">{label}</dt>
                  <dd className="ml-auto font-mono font-bold tabular">{n}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted mt-3">
              {testProfile.coverage.reason}
              {testProfile.detectedTestScript && <> Test script: <code className="font-mono font-bold text-ink">{testProfile.detectedTestScript}</code>.</>}
            </p>
          </div>
        </section>
      )}

      {hygiene && (hygiene.focused.length > 0 || hygiene.skipped > 0) && (
        <section>
          <SectionHeading Icon={ListChecks} title="Tests that do not run" tone="bg-crit" />
          <div className="grid sm:grid-cols-2 gap-4">
            <div className={`nb-card p-4 ${hygiene.focused.length > 0 ? 'bg-crit' : 'bg-ok'}`}>
              <p className="nb-label">Focused with .only</p>
              <p className="text-4xl font-black tabular mt-1">{hygiene.focused.length}</p>
              <p className="text-sm text-ink mt-1">{hygiene.focused.length > 0 ? 'Every other test in these files is skipped, and CI still passes.' : 'No focused tests committed.'}</p>
              {hygiene.focused.slice(0, 4).map((f) => <p key={`${f.file}:${f.line}`} className="text-xs font-mono mt-1">{shortPath(f.file)}:{f.line}</p>)}
            </div>
            <div className={`nb-card p-4 ${hygiene.skipped > 0 ? 'bg-med' : 'bg-ok'}`}>
              <p className="nb-label">Skipped</p>
              <p className="text-4xl font-black tabular mt-1">{hygiene.skipped}</p>
              <p className="text-sm text-ink mt-1">{hygiene.skipped > 0 ? `Across ${hygiene.skippedFiles.length} file(s). Each one is coverage on paper only.` : 'No skipped tests.'}</p>
            </div>
          </div>
        </section>
      )}

      <section>
        <SectionHeading Icon={FlaskConical} title="Testing gaps" count={testGaps.length} tone="bg-pilot">
          {testGaps.length > 0 && (
            <label className="flex items-center gap-2 text-sm font-bold">
              Sort
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)} className="nb-input py-1 px-2 w-auto text-sm">
                <option value="severity">by severity</option>
                <option value="confidence">by confidence</option>
                <option value="category">by kind</option>
              </select>
            </label>
          )}
        </SectionHeading>
        {testGaps.length === 0 ? (
          <EmptyState Icon={CheckCircle2} title="No testing gaps found">Every important file and route has test evidence.</EmptyState>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter gaps by severity">
              <button onClick={() => setSeverity('all')} aria-pressed={severity === 'all'} className={`nb-btn nb-btn-sm ${severity === 'all' ? 'bg-ink text-card' : ''}`}>All {testGaps.length}</button>
              {counts.filter(([, n]) => n > 0).map(([s, n]) => (
                <button key={s} onClick={() => setSeverity(s)} aria-pressed={severity === s}
                  className={`nb-btn nb-btn-sm capitalize ${severity === s ? `${severityFill(s)} translate-x-0.5 translate-y-0.5 shadow-none` : ''}`}>{s} <span className="font-mono">{n}</span></button>
              ))}
            </div>
            <div className="space-y-3">{(showAllGaps ? shown : shown.slice(0, GAPS_PREVIEW)).map((gap) => <TestGapCard key={gap.id} gap={gap} />)}</div>
            {shown.length > GAPS_PREVIEW && (
              <button onClick={() => setShowAllGaps(!showAllGaps)} className="nb-btn mt-4 w-full">
                <ChevronDown className={`w-4 h-4 transition-transform ${showAllGaps ? 'rotate-180' : ''}`} strokeWidth={3} />
                {showAllGaps ? 'Show fewer' : `Show all ${shown.length} gaps`}
              </button>
            )}
          </>
        )}
      </section>

      <section>
        {result.hotspots && result.hotspots.length > 0 ? (
          <>
            <HotspotsHeading count={result.hotspots.length} />
            <HotspotsTable hotspots={result.hotspots} activity={result.gitActivity} />
          </>
        ) : (
          <div className="nb-panel px-4 py-3 flex items-center gap-2.5 text-sm text-ink">
            <GitCommitHorizontal className="w-5 h-5 shrink-0" strokeWidth={2.5} />
            {result.gitActivity
              ? 'No file changed more than once in the analysed history, so there are no change hotspots yet.'
              : 'Change hotspots need git history: this folder is not a git repository, or its history could not be read.'}
          </div>
        )}
      </section>

      <TeamHistoryPanel knowledge={result.knowledge} coupling={result.coupling} />

      {untestedRoutes.length > 0 && (
        <section>
          <SectionHeading Icon={Route} title="API routes no test calls" count={`${untestedRoutes.length} of ${routes.length}`} tone="bg-high" />
          <div className="nb-card divide-y-2 divide-ink/10">
            {untestedRoutes.map((route, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                <span className={`nb-badge w-16 justify-center ${METHOD_FILL[route.method] ?? 'bg-card'}`}>{route.method}</span>
                <span className="font-mono text-sm font-bold text-ink flex-1 truncate">{route.path}</span>
                <span className="text-xs font-mono text-muted hidden sm:block">{shortPath(route.filePath)}:{route.line}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {generatedTests.length > 0 && (
        <section>
          <button onClick={() => setShowGenerated(!showGenerated)} aria-expanded={showGenerated} className="w-full text-left">
            <SectionHeading Icon={FileCode2} title="Generated test skeletons" count={generatedTests.length} tone="bg-act">
              <ChevronDown className={`w-5 h-5 transition-transform ${showGenerated ? 'rotate-180' : ''}`} strokeWidth={3} />
            </SectionHeading>
          </button>
          {showGenerated && (
            <div className="space-y-4">
              {generatedTests.map((t) => (
                <div key={t.filePath} className="nb-card">
                  <div className="nb-band bg-card justify-between">
                    <span className="text-sm font-mono font-bold truncate">{t.filePath}</span>
                    <span className="nb-badge bg-pilot">{t.framework}</span>
                  </div>
                  <pre className="nb-code max-h-72 whitespace-pre">{t.content}</pre>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {testProfile.suites.length > 0 && (
        <section>
          <button onClick={() => setShowSuites(!showSuites)} aria-expanded={showSuites} className="w-full text-left">
            <SectionHeading Icon={ListChecks} title="Existing test files" count={testProfile.suites.length} tone="bg-ok">
              <ChevronDown className={`w-5 h-5 transition-transform ${showSuites ? 'rotate-180' : ''}`} strokeWidth={3} />
            </SectionHeading>
          </button>
          {showSuites && (
            <div className="nb-card divide-y-2 divide-ink/10 max-h-80 overflow-y-auto">
              {testProfile.suites.map((s) => (
                <div key={s.filePath} className="flex items-center gap-3 px-4 py-2">
                  <span className="text-sm font-mono text-ink flex-1 truncate">{s.filePath}</span>
                  <span className="text-xs font-bold tabular shrink-0">{s.testCount} test{s.testCount !== 1 ? 's' : ''}</span>
                  <span className="nb-badge bg-pilot/40 hidden sm:inline-flex">{s.framework}{s.inheritedFramework ? ' · repo' : ''}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
