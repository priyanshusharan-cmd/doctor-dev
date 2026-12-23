import { AlertTriangle, ArrowRight, Clock, Layers, Siren, SlidersHorizontal } from 'lucide-react';
import HealthScoreCard from '../components/HealthScoreCard';
import ScoreBreakdown from '../components/ScoreBreakdown';
import RepoOverviewCard from '../components/RepoOverviewCard';
import HotspotsTable, { HotspotsHeading } from '../components/HotspotsTable';
import ComparisonPanel from '../components/ComparisonPanel';
import FixPlanPanel from '../components/FixPlanPanel';
import ScoreTrend from '../components/ScoreTrend';
import InlineCode from '../components/InlineCode';
import { SectionHeading, Stat } from '../components/ui';
import { severityBadgeClass } from '../lib/utils';
import type { AnalysisResult } from '../types';

interface Props {
  result: AnalysisResult;
  onTabChange: (tab: 'testing' | 'configuration') => void;
  /** Path or URL the scan was started with; scans of the same one form the trend */
  repositoryPath?: string;
  onOpenAnalysis?: (id: string) => void;
}

export default function OverviewPage({ result, onTabChange, repositoryPath, onOpenAnalysis }: Props) {
  const { repositoryProfile: meta, testProfile, configHealth, healthScore, priorityFindings, testGaps, routes } = result;
  const criticalGaps = testGaps.filter((g) => g.severity === 'critical').length;
  const issues = configHealth.issues.filter((i) => i.severity !== 'info');
  const criticalIssues = issues.filter((i) => i.severity === 'critical').length;
  const evidence = result.testEvidence;
  const untestedRoutes = evidence?.untestedRoutes ?? testGaps.filter((g) => g.title.startsWith('API route not tested: ')).length;
  const routeTotal = evidence?.routes ?? routes.length;
  const pct = testProfile.coverage.status === 'ACTUAL_COVERAGE' ? testProfile.coverage.percentage : undefined;
  const evidencePct = evidence && evidence.productionFiles > 0 && testProfile.totalTestFiles > 0 ? Math.round(evidence.weightedRatio * 100) : undefined;
  const coverage = pct ?? evidencePct;

  return (
    <div className="space-y-8 nb-rise">
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2"><HealthScoreCard score={healthScore} /></div>
        <div className="lg:col-span-3"><RepoOverviewCard meta={meta} /></div>
      </div>

      {result.warnings && result.warnings.length > 0 && (
        <div role="status" className="flex items-start gap-3 p-4 bg-med border-3 border-ink shadow-nb-sm">
          <AlertTriangle className="w-5 h-5 shrink-0" strokeWidth={2.5} />
          <div className="text-sm">
            <p className="font-extrabold">Read this score with care:</p>
            <ul className="list-disc pl-5 mt-1 space-y-0.5">{result.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        </div>
      )}

      {result.config && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
          <SlidersHorizontal className="w-4 h-4" strokeWidth={2.5} />
          Using <code className="nb-mono-chip">{result.config.file}</code>
          {result.config.ignore.length > 0 && <>ignoring {result.config.ignore.map((g) => <code key={g} className="nb-mono-chip bg-paper">{g}</code>)}</>}
          {result.config.disable.length > 0 && <>with {result.config.disable.join(', ')} switched off</>}
          {result.config.suppressed > 0 && <span className="text-muted">· {result.config.suppressed} finding(s) hidden</span>}
        </p>
      )}

      {result.comparison && <ComparisonPanel comparison={result.comparison} />}
      {repositoryPath && onOpenAnalysis && <ScoreTrend repositoryPath={repositoryPath} analysisId={result.analysisId} onOpen={onOpenAnalysis} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Testing gaps" value={testGaps.length} sub={criticalGaps > 0 ? `${criticalGaps} critical` : 'none critical'}
          fill={criticalGaps > 0 ? 'bg-crit' : testGaps.length > 0 ? 'bg-high' : 'bg-ok'} onClick={() => onTabChange('testing')} />
        <Stat label="Config & security" value={issues.length} sub={criticalIssues > 0 ? `${criticalIssues} critical` : 'none critical'}
          fill={criticalIssues > 0 ? 'bg-crit' : issues.length > 0 ? 'bg-med' : 'bg-ok'} onClick={() => onTabChange('configuration')} />
        <Stat label={pct !== undefined ? 'Line coverage' : 'Test evidence'} value={coverage !== undefined ? `${coverage}%` : 'n/a'}
          sub={pct !== undefined ? 'From a coverage report' : 'Estimate from imports'} fill={(coverage ?? 0) >= 70 ? 'bg-ok' : (coverage ?? 0) >= 40 ? 'bg-med' : 'bg-crit'} />
        <Stat label="Untested routes" value={untestedRoutes} sub={`of ${routeTotal} API routes`} fill={untestedRoutes === 0 ? 'bg-ok' : 'bg-high'} />
      </div>

      {result.fixPlan && <FixPlanPanel plan={result.fixPlan} score={healthScore} />}

      {priorityFindings.length > 0 && (
        <section>
          <SectionHeading Icon={Siren} title="Biggest risks" count={priorityFindings.length} tone="bg-crit" />
          <ol className="space-y-3">
            {priorityFindings.map((f, i) => (
              <li key={f.id} className="nb-card grid grid-cols-[3rem_1fr]">
                <span className="flex items-start justify-center pt-4 border-r-3 border-ink font-black text-2xl tabular">{i + 1}</span>
                <div className="p-4 min-w-0 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <span className={severityBadgeClass(f.level)}>{f.level}</span>
                    <h4 className="text-base font-extrabold text-ink"><InlineCode text={f.title} /></h4>
                  </div>
                  <p className="text-sm text-ink/90 leading-relaxed"><InlineCode text={f.description} /></p>
                  <p className="flex items-start gap-2 mt-2.5 text-sm font-bold text-ink">
                    <ArrowRight className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={3} /><InlineCode text={f.recommendation} />
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}

      {result.hotspots && result.hotspots.length > 0 && (
        <section>
          <HotspotsHeading count={result.hotspots.length} compact />
          <HotspotsTable hotspots={result.hotspots} activity={result.gitActivity} compact />
        </section>
      )}

      <ScoreBreakdown score={healthScore} />

      <p className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs font-bold text-muted">
        <span className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" strokeWidth={2.5} />Analysed {new Date(result.scannedAt).toLocaleString()}</span>
        <span className="flex items-center gap-1.5"><Layers className="w-3.5 h-3.5" strokeWidth={2.5} />{meta.totalFiles} files</span>
      </p>
    </div>
  );
}
