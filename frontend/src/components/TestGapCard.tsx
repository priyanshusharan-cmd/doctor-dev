import { useState } from 'react';
import { FileCode2, ChevronDown, CheckCircle2, Lightbulb } from 'lucide-react';
import { severityBadgeClass, GAP_CATEGORY_LABELS, shortPath, confidencePct } from '../lib/utils';
import { Callout } from './ui';
import type { TestGap } from '../types';

export default function TestGapCard({ gap }: { gap: TestGap }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article className={`bg-card border-3 border-ink transition-[transform,box-shadow] duration-100 ${expanded ? 'shadow-nb' : 'shadow-nb-sm hover:shadow-nb hover:-translate-x-px hover:-translate-y-px'}`}>
      <button className="w-full flex items-start gap-3 p-4 text-left" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className={severityBadgeClass(gap.severity)}>{gap.severity}</span>
            <span className="nb-badge bg-pilot/40 normal-case tracking-normal font-bold">{GAP_CATEGORY_LABELS[gap.category] ?? gap.category}</span>
            <span className="ml-auto text-xs font-bold text-muted tabular">{confidencePct(gap.confidence)} sure</span>
          </div>
          <p className="text-base font-extrabold text-ink leading-snug">{gap.title}</p>
          <p className="flex items-center gap-1.5 mt-1.5 text-xs font-mono text-muted">
            <FileCode2 className="w-3.5 h-3.5" strokeWidth={2.5} />{shortPath(gap.filePath)}{gap.lineStart ? `:${gap.lineStart}` : ''}
          </p>
        </div>
        <ChevronDown className={`w-5 h-5 mt-0.5 shrink-0 text-ink transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`} strokeWidth={3} />
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-3 border-t-2 border-ink pt-4">
          <p className="text-sm text-ink leading-relaxed">{gap.description}</p>
          <Callout label="Why this matters" tone="med">{gap.reason}</Callout>

          {(gap.whyDoctorDevBelievesThis || gap.whyUncertain) && (
            <div className="grid sm:grid-cols-2 gap-3">
              {gap.whyDoctorDevBelievesThis && <Callout label="Why Doctor Dev believes this" tone="info">{gap.whyDoctorDevBelievesThis}</Callout>}
              {gap.whyUncertain && <Callout label="Why it might be wrong" tone="pilot">{gap.whyUncertain}</Callout>}
            </div>
          )}

          {gap.evidence.length > 0 && (
            <div>
              <p className="nb-label mb-1.5">Evidence</p>
              <ul className="border-2 border-ink divide-y-2 divide-ink/15 bg-paper">
                {gap.evidence.map((e, i) => <li key={i} className="px-3 py-1.5 text-xs font-mono text-ink break-all">{e}</li>)}
              </ul>
            </div>
          )}

          {gap.existingTests.length > 0 && (
            <div>
              <p className="nb-label mb-1.5 flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2.5} /> Existing tests</p>
              <div className="flex flex-wrap gap-1.5">{gap.existingTests.map((t) => <span key={t} className="nb-mono-chip bg-ok/40">{shortPath(t)}</span>)}</div>
            </div>
          )}

          {gap.recommendedTests.length > 0 && (
            <div>
              <p className="nb-label mb-1.5 flex items-center gap-1.5"><Lightbulb className="w-3.5 h-3.5" strokeWidth={2.5} /> Tests to add</p>
              <pre className="nb-code">{gap.recommendedTests.map((t) => `it('${t}', async () => { /* … */ });`).join('\n')}</pre>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
