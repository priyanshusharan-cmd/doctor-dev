import { useState } from 'react';
import { Check, ChevronDown, Route, X } from 'lucide-react';
import type { RouteInfo } from '../types';
import { shortPath } from '../lib/utils';
import { SectionHeading } from './ui';

const PREVIEW = 12;
const METHOD_FILL: Record<string, string> = { GET: 'bg-ok', POST: 'bg-info', PUT: 'bg-med', PATCH: 'bg-high', DELETE: 'bg-crit' };

type Filter = 'untested' | 'tested' | 'all';

/** Every API route the application serves, at its full path, and whether a test calls it. */
export default function RoutesPanel({ routes }: { routes: RouteInfo[] }) {
  const known = routes.filter((r) => r.tested !== undefined);
  const untested = known.filter((r) => !r.tested).length;
  const [filter, setFilter] = useState<Filter>(untested > 0 ? 'untested' : 'all');
  const [expanded, setExpanded] = useState(false);
  if (known.length === 0) return null;

  const shown = known.filter((r) => filter === 'all' || (filter === 'tested') === r.tested);
  const counts: Record<Filter, number> = { untested, tested: known.length - untested, all: known.length };
  const labels: Record<Filter, string> = { untested: 'No test calls it', tested: 'Tested', all: 'All' };

  return (
    <section>
      <SectionHeading Icon={Route} title="API routes" count={`${counts.tested} of ${known.length} tested`} tone={untested > 0 ? 'bg-high' : 'bg-ok'} />
      <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter routes">
        {(['untested', 'tested', 'all'] as const).filter((f) => counts[f] > 0).map((f) => (
          <button key={f} type="button" onClick={() => { setFilter(f); setExpanded(false); }} aria-pressed={filter === f}
            className={`nb-btn nb-btn-sm ${filter === f ? 'bg-ink text-card' : ''}`}>{labels[f]} <span className="font-mono">{counts[f]}</span></button>
        ))}
      </div>
      <ul className="nb-card divide-y-2 divide-ink/10">
        {(expanded ? shown : shown.slice(0, PREVIEW)).map((r) => (
          <li key={`${r.filePath}:${r.line}:${r.method}:${r.path}`} className="flex items-center gap-3 px-4 py-2.5">
            <span className={`nb-badge w-16 justify-center shrink-0 ${METHOD_FILL[r.method] ?? 'bg-card'}`}>{r.method}</span>
            <span className="font-mono text-sm font-bold text-ink flex-1 min-w-0 truncate" title={r.path}>{r.path}</span>
            <span className="text-xs font-mono text-muted hidden md:block truncate max-w-[40%]" title={`${r.filePath}:${r.line}`}>{shortPath(r.filePath)}:{r.line}</span>
            {r.tested ? <Check className="w-4 h-4 shrink-0" strokeWidth={3} aria-label="tested" /> : <X className="w-4 h-4 shrink-0" strokeWidth={3} aria-label="not tested" />}
          </li>
        ))}
      </ul>
      {shown.length > PREVIEW && (
        <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="nb-btn mt-4 w-full">
          <ChevronDown className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} strokeWidth={3} />
          {expanded ? 'Show fewer' : `Show all ${shown.length} routes`}
        </button>
      )}
    </section>
  );
}
