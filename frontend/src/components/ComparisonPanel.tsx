import { ArrowRight, History } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import type { ScanComparison } from '../types';
import { gradeFill, severityBadgeClass } from '../lib/utils';
import { SectionHeading } from './ui';

/** What changed since the previous scan of this repository on this server. */
export default function ComparisonPanel({ comparison: c }: { comparison: ScanComparison }) {
  const delta = c.scoreAfter - c.scoreBefore;
  return (
    <section>
      <SectionHeading Icon={History} title="Since the last scan" hint={formatDistanceToNow(new Date(c.previousScannedAt), { addSuffix: true })} tone="bg-info" />
      <div className="nb-card grid grid-cols-1 md:grid-cols-[auto_1fr_1fr]">
        <div className="p-4 flex items-center gap-3 border-b-3 md:border-b-0 md:border-r-3 border-ink">
          <span className={`w-12 h-12 ${gradeFill(c.gradeBefore)} border-3 border-ink flex items-center justify-center text-2xl font-black`}>{c.gradeBefore}</span>
          <ArrowRight className="w-6 h-6" strokeWidth={3} />
          <span className={`w-12 h-12 ${gradeFill(c.gradeAfter)} border-3 border-ink flex items-center justify-center text-2xl font-black`}>{c.gradeAfter}</span>
          <span className={`ml-2 px-2 py-1 border-2 border-ink font-mono font-black tabular ${delta > 0 ? 'bg-ok' : delta < 0 ? 'bg-crit' : 'bg-card'}`}>
            {delta > 0 ? `+${delta}` : delta}
          </span>
        </div>
        {[{ label: 'New findings', items: c.newFindings, fill: c.newFindings.length ? 'bg-crit' : 'bg-ok' },
          { label: 'Fixed', items: c.fixedFindings, fill: 'bg-ok' }].map(({ label, items, fill }, i) => (
          <div key={label} className={`p-4 ${i === 0 ? 'border-b-3 md:border-b-0 md:border-r-3 border-ink' : ''}`}>
            <p className="flex items-center gap-2 nb-label mb-2"><span className={`px-1.5 border-2 border-ink font-mono ${fill}`}>{items.length}</span>{label}</p>
            {items.length === 0 ? <p className="text-sm text-muted">None.</p> : (
              <ul className="space-y-1.5">
                {items.slice(0, 4).map((f) => (
                  <li key={f.key} className="flex items-start gap-2 text-sm">
                    <span className={`${severityBadgeClass(f.severity)} mt-0.5`}>{f.severity}</span>
                    <span className="text-ink leading-snug">{f.title.replace(/`/g, '')}</span>
                  </li>
                ))}
                {items.length > 4 && <li className="text-xs font-bold text-muted">+{items.length - 4} more</li>}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
