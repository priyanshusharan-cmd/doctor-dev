import { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { api, type AnalysisPollResponse } from '../api/client';
import { gradeFill } from '../lib/utils';
import { SectionHeading } from './ui';

const MAX_BARS = 20;

type Point = AnalysisPollResponse & { scores: NonNullable<AnalysisPollResponse['scores']> };

/** Finished scans of one repository, oldest first. */
export function trendPoints(analyses: AnalysisPollResponse[], repositoryPath: string): Point[] {
  return analyses
    .filter((a): a is Point => a.repositoryPath === repositoryPath && a.status === 'complete' && a.scores !== undefined)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-MAX_BARS);
}

/** Overall score of each scan of this repository. Shown once there are three scans and the score has moved. */
export default function ScoreTrend({ repositoryPath, analysisId, onOpen }: { repositoryPath: string; analysisId: string; onOpen: (id: string) => void }) {
  const [points, setPoints] = useState<Point[]>([]);
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    // The trend is an extra: when history cannot be loaded, the report is still complete without it
    api.listAnalyses().then((all) => { if (mounted) setPoints(trendPoints(all, repositoryPath)); }).catch(() => undefined);
    return () => { mounted = false; };
  }, [repositoryPath, analysisId]);

  if (points.length < 3 || new Set(points.map((p) => p.scores.overall)).size < 2) return null;
  const detail = points.find((p) => p.id === focused) ?? points.find((p) => p.id === analysisId) ?? points[points.length - 1];
  const when = (p: Point): string => new Date(p.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <section>
      <SectionHeading Icon={BarChart3} title="Score over time" hint={`last ${points.length} scans, out of 100`} tone="bg-med" />
      <div className="nb-card">
        <div className="px-4 pt-4 overflow-x-auto">
          <ol className="flex items-end border-b-3 border-ink" aria-label="Overall score of each scan, oldest first">
            {points.map((p) => {
              const current = p.id === analysisId;
              return (
                <li key={p.id} className="flex-1 min-w-[2.25rem] max-w-[5rem]" onMouseEnter={() => setFocused(p.id)} onMouseLeave={() => setFocused(null)}>
                  <button type="button" onClick={() => onOpen(p.id)} disabled={current} aria-current={current ? 'true' : undefined}
                    onFocus={() => setFocused(p.id)} onBlur={() => setFocused(null)}
                    aria-label={`${when(p)}: ${p.scores.overall} out of 100, grade ${p.scores.grade}${current ? ', this report' : '. Open this report'}`}
                    className="flex flex-col items-center justify-end w-full h-32 px-1 focus-visible:outline-offset-[-3px]">
                    <span className="text-xs font-black tabular mb-1">{p.scores.grade} <span className="font-mono font-bold">{p.scores.overall}</span></span>
                    <span className={`w-full border-2 border-b-0 border-ink ${gradeFill(p.scores.grade)}`} style={{ height: `${Math.max(3, p.scores.overall)}px` }} />
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        <p className="px-4 py-2.5 text-xs text-ink" aria-live="off">
          <strong>{when(detail)}</strong>{detail.id === analysisId ? ' (this report)' : ''} · testing {detail.scores.notScored?.includes('testing') ? 'n/a' : detail.scores.testing}
          {' '}· configuration {detail.scores.configuration} · security {detail.scores.security} · {detail.scores.gaps} gaps, {detail.scores.issues} issues
        </p>
      </div>
    </section>
  );
}
