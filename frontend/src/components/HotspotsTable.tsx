import { Flame, GitCommitHorizontal, ShieldCheck } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import type { ChangeHotspot, GitActivity } from '../types';
import { COVERAGE_STATUS_LABELS, isUntested, shortPath } from '../lib/utils';
import { EmptyState, SectionHeading } from './ui';

interface Props {
  hotspots: ChangeHotspot[];
  activity?: GitActivity;
  /** Overview mode: only the riskiest few */
  compact?: boolean;
}

function TestChip({ status }: { status: ChangeHotspot['coverageStatus'] }) {
  const fill = isUntested(status) ? 'bg-crit' : status === 'PARTIALLY_TESTED' ? 'bg-med' : 'bg-ok';
  return <span className={`nb-badge ${fill} normal-case tracking-normal font-bold`}>{COVERAGE_STATUS_LABELS[status] ?? status}</span>;
}

function relative(date: string): string {
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? '' : `${formatDistanceToNowStrict(d)} ago`;
}

/** Change hotspots: how often each file changes, set against its test evidence. */
export default function HotspotsTable({ hotspots, activity, compact = false }: Props) {
  const rows = compact ? hotspots.filter((h) => isUntested(h.coverageStatus)).slice(0, 5) : hotspots;
  const maxCommits = Math.max(1, ...hotspots.map((h) => h.commits));

  if (compact && rows.length === 0) {
    return (
      <EmptyState Icon={ShieldCheck} title="Every frequently changed file has tests">
        The code most likely to change next is covered.
      </EmptyState>
    );
  }

  return (
    <div className="nb-card overflow-x-auto">
      <table className="nb-table">
        <thead>
          <tr>
            <th>File</th>
            <th className="w-[32%]">Changes</th>
            {!compact && <th className="text-right">Authors</th>}
            {!compact && <th className="text-right hidden md:table-cell">Complexity</th>}
            <th className="hidden md:table-cell">Last change</th>
            <th>Tests</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((h) => {
            const untested = isUntested(h.coverageStatus);
            return (
              <tr key={h.filePath} className={untested ? 'bg-crit/10' : ''}>
                <td className="font-mono text-[13px] text-ink max-w-[22rem] truncate" title={h.filePath}>
                  {shortPath(h.filePath, 3)}
                  {(h.importance === 'critical' || h.importance === 'high') && <span className="ml-2 nb-badge bg-high">{h.importance}</span>}
                </td>
                <td>
                  <div className="flex items-center gap-2.5">
                    <div className="nb-meter flex-1" aria-hidden="true">
                      <div className={`h-full ${untested ? 'bg-crit' : 'bg-info'} border-r-2 border-ink`} style={{ width: `${Math.max(6, (h.commits / maxCommits) * 100)}%` }} />
                    </div>
                    <span className="font-mono font-bold tabular text-ink w-20 text-right whitespace-nowrap">{h.commits} commit{h.commits === 1 ? '' : 's'}</span>
                  </div>
                </td>
                {!compact && <td className="font-mono tabular text-right">{h.authors}</td>}
                {!compact && (
                  <td className="font-mono tabular text-right hidden md:table-cell">
                    {h.complexity === undefined ? '—' : <span className={h.complexity >= 15 ? 'nb-badge bg-high' : ''}>{h.complexity}</span>}
                  </td>
                )}
                <td className="text-muted text-xs font-medium hidden md:table-cell whitespace-nowrap">{relative(h.lastChanged)}</td>
                <td><TestChip status={h.coverageStatus} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!compact && activity && (
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted px-3 py-2 border-t-2 border-ink/15">
          <GitCommitHorizontal className="w-4 h-4" strokeWidth={2.5} />
          Last {activity.commitsAnalyzed} commits{activity.firstCommitDate ? ` since ${new Date(activity.firstCommitDate).toLocaleDateString()}` : ''}
          {activity.truncated ? ' (partial history: shallow clone or commit limit)' : ''}. Complexity is the most complex function in the file. Author names are never stored.
        </p>
      )}
    </div>
  );
}

export function HotspotsHeading({ count, compact }: { count: number; compact?: boolean }) {
  return compact
    ? <SectionHeading Icon={Flame} title="Release risk" hint="files that change most, with no tests" tone="bg-crit" />
    : <SectionHeading Icon={Flame} title="Change hotspots" count={count} hint="churn × importance × complexity, against test evidence" tone="bg-high" />;
}
