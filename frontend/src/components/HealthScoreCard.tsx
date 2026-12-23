import { gradeFill, scoreFill, stateLabel } from '../lib/utils';
import type { HealthScore } from '../types';

interface Props {
  score: HealthScore;
}

const DIMENSIONS: Array<{ key: 'testing' | 'configuration' | 'security'; label: string; weight: string }> = [
  { key: 'testing', label: 'Testing', weight: '45%' },
  { key: 'configuration', label: 'Configuration', weight: '30%' },
  { key: 'security', label: 'Security', weight: '25%' },
];

/** The report-card stamp: the grade as a tilted, colour-filled block — the page's one signature move. */
export function GradeStamp({ grade, size = 'lg' }: { grade: HealthScore['grade']; size?: 'lg' | 'xl' }) {
  const dims = size === 'xl' ? 'w-40 h-40 text-[7.5rem]' : 'w-28 h-28 text-[5.5rem]';
  return (
    <div className={`nb-stamp nb-stamp-in ${dims} ${gradeFill(grade)} border-4 border-ink shadow-nb-lg flex items-center justify-center shrink-0`}
      role="img" aria-label={`Grade ${grade}`}>
      <span className="font-black leading-none tracking-tightest text-ink -mt-1">{grade}</span>
    </div>
  );
}

export default function HealthScoreCard({ score }: Props) {
  return (
    <div className="nb-card h-full flex flex-col">
      <div className="nb-band bg-card">
        <span className="nb-label">Health score</span>
        <span className={`ml-auto nb-badge ${score.state === 'healthy' ? 'bg-ok' : score.state === 'critical' ? 'bg-crit' : 'bg-med'}`}>
          {stateLabel(score.state)}
        </span>
      </div>
      <div className="flex-1 flex flex-col justify-center gap-6 p-5">
        <div className="flex items-center gap-6">
          <GradeStamp grade={score.grade} />
          <div>
            <p className="text-6xl font-black tracking-tightest text-ink leading-none tabular">{score.overall}</p>
            <p className="text-sm font-bold text-muted mt-1">out of 100</p>
          </div>
        </div>

        <dl className="space-y-3">
          {DIMENSIONS.map(({ key, label, weight }) => score.notScored?.includes(key) ? (
            <div key={key} className="flex items-baseline justify-between">
              <dt className="text-sm font-extrabold text-ink">{label}</dt>
              <dd className="text-sm font-bold text-muted">not scored: no code found</dd>
            </div>
          ) : (
            <div key={key}>
              <div className="flex items-baseline justify-between mb-1">
                <dt className="text-sm font-extrabold text-ink">{label} <span className="font-medium text-faint text-xs">· {weight}</span></dt>
                <dd className="font-mono font-bold tabular text-ink">{score[key]}</dd>
              </div>
              <div className="nb-meter" aria-hidden="true">
                <div className={`h-full ${scoreFill(score[key])} border-r-2 border-ink transition-[width] duration-700 ease-out`} style={{ width: `${Math.max(2, score[key])}%` }} />
              </div>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
