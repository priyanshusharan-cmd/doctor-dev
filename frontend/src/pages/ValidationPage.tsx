import { XCircle, CheckCircle2, Terminal, FileCode2 } from 'lucide-react';
import type { AnalysisResult } from '../types';
import { formatDuration, shortPath } from '../lib/utils';
import { EmptyState, SectionHeading, Stat } from '../components/ui';

export default function ValidationPage({ result }: { result: AnalysisResult }) {
  const run = result.testRunResult;
  const generated = result.generatedTests ?? [];

  return (
    <div className="space-y-8 nb-rise">
      <section>
        <SectionHeading Icon={Terminal} title="Test run" tone="bg-ok"
          hint={result.testProfile.detectedTestScript ? `script: ${result.testProfile.detectedTestScript}` : undefined} />
        {!run || run.status === 'not_run' ? (
          <EmptyState Icon={Terminal} title="The test suite was not run" fill="bg-card">
            Turn on <strong className="text-ink">Run the test suite</strong> (local folders only) and analyze again to see pass/fail results here.
          </EmptyState>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Stat label="Result" value={run.status === 'passed' ? 'Passed' : run.status === 'failed' ? 'Failed' : 'Error'} fill={run.status === 'passed' ? 'bg-ok' : 'bg-crit'} />
              <Stat label="Passed" value={run.passed} fill="bg-ok" />
              <Stat label="Failed" value={run.failed} fill={run.failed > 0 ? 'bg-crit' : 'bg-card'} />
              <Stat label="Duration" value={formatDuration(run.duration)} />
            </div>
            <pre className="nb-code border-3 border-ink">$ {run.command}</pre>

            {run.failures.length > 0 && (
              <div className="space-y-3">
                <p className="nb-label flex items-center gap-1.5"><XCircle className="w-4 h-4" strokeWidth={2.5} /> Failed tests ({run.failures.length})</p>
                {run.failures.map((t, i) => (
                  <div key={i} className="nb-card">
                    <div className="nb-band bg-crit"><span className="font-extrabold text-sm">{t.name}</span>{t.file && <span className="ml-auto text-xs font-mono">{shortPath(t.file)}</span>}</div>
                    <pre className="nb-code whitespace-pre-wrap">{t.error}</pre>
                  </div>
                ))}
              </div>
            )}
            {run.failures.length === 0 && run.status === 'passed' && (
              <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="w-5 h-5 fill-ok" strokeWidth={2.5} /> Every test passed.</p>
            )}

            {run.stdout && (
              <details className="nb-card">
                <summary className="nb-band bg-card cursor-pointer font-extrabold text-sm">Full output</summary>
                <pre className="nb-code max-h-96 whitespace-pre-wrap">{run.stdout}</pre>
              </details>
            )}
          </div>
        )}
      </section>

      <section>
        <SectionHeading Icon={FileCode2} title="Generated test skeletons" count={generated.length} tone="bg-act" />
        {generated.length === 0 ? (
          <EmptyState Icon={FileCode2} title="No skeletons were generated" fill="bg-card">
            Turn on <strong className="text-ink">Test skeletons</strong> and analyze again. Skeletons are written for critical and high gaps only.
          </EmptyState>
        ) : (
          <div className="space-y-4">
            {generated.map((t) => (
              <div key={t.filePath} className="nb-card">
                <div className="nb-band bg-card justify-between">
                  <span className="text-sm font-mono font-bold truncate">{t.filePath}</span>
                  <span className="nb-badge bg-pilot">{t.framework}</span>
                </div>
                <pre className="nb-code max-h-80 whitespace-pre">{t.content}</pre>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
