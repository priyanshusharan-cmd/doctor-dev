import { Workflow, CheckCircle2, AlertTriangle, XCircle, MinusCircle } from 'lucide-react';
import type { ConfigIssue, WorkflowReport } from '../types';

type State = 'good' | 'warn' | 'bad' | 'na';
const STATE: Record<State, { Icon: typeof Workflow; fill: string; label: string }> = {
  good: { Icon: CheckCircle2, fill: 'bg-ok', label: 'Passing' },
  warn: { Icon: AlertTriangle, fill: 'bg-med', label: 'Needs attention' },
  bad:  { Icon: XCircle, fill: 'bg-crit', label: 'Failing' },
  na:   { Icon: MinusCircle, fill: 'bg-card', label: 'Not applicable' },
};

function Row({ label, hint, value, state }: { label: string; hint: string; value: string; state: State }) {
  const { Icon, fill, label: stateLabel } = STATE[state];
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className={`w-8 h-8 shrink-0 ${fill} border-2 border-ink flex items-center justify-center`} title={stateLabel}>
        <Icon className="w-4 h-4" strokeWidth={2.5} aria-label={stateLabel} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-extrabold text-ink">{label}</p>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      <span className="text-sm font-mono font-bold tabular text-ink whitespace-nowrap">{value}</span>
    </li>
  );
}

/** GitHub Actions supply-chain posture, after OpenSSF Scorecard's workflow checks. */
export default function WorkflowPanel({ report, issues }: { report: WorkflowReport; issues: ConfigIssue[] }) {
  const n = report.workflows.length;
  const exploitable = issues.filter((i) => i.category === 'security' && i.filePath?.startsWith('.github/workflows/')).length;
  const unpinned = report.thirdPartyActions - report.pinnedActions;

  return (
    <div className="nb-card flex flex-col">
      <div className="nb-band bg-pilot">
        <Workflow className="w-4 h-4" strokeWidth={2.5} />
        <h3 className="font-extrabold text-ink">GitHub Actions</h3>
        <span className="ml-auto text-xs font-bold text-ink">{n === 0 ? 'no workflows' : `${n} workflow${n === 1 ? '' : 's'} · after OpenSSF Scorecard`}</span>
      </div>
      {n === 0 ? (
        <p className="p-4 text-sm text-ink">Nothing in <code className="font-mono">.github/workflows/</code>, so there is no CI supply chain to check.</p>
      ) : (
        <ul className="divide-y-2 divide-ink/10">
          <Row label="No script injection or untrusted checkouts" hint="Issue titles and fork code never run as scripts with secrets."
            value={exploitable === 0 ? 'none' : `${exploitable} found`} state={exploitable === 0 ? 'good' : 'bad'} />
          <Row label="Third-party actions pinned to a commit" hint="Tags and branches can be repointed at malicious code."
            value={report.thirdPartyActions === 0 ? 'none used' : `${report.pinnedActions}/${report.thirdPartyActions}`}
            state={report.thirdPartyActions === 0 ? 'na' : unpinned === 0 ? 'good' : 'warn'} />
          <Row label="Token permissions declared" hint="A top-level permissions block keeps GITHUB_TOKEN least-privilege."
            value={`${report.workflowsWithPermissions}/${n}`} state={report.workflowsWithPermissions === n ? 'good' : 'warn'} />
          <Row label="Automated dependency updates" hint="Dependabot or Renovate keeps dependencies and actions current."
            value={report.hasDependencyUpdateTool ? 'on' : 'missing'} state={report.hasDependencyUpdateTool ? 'good' : 'warn'} />
        </ul>
      )}
    </div>
  );
}
