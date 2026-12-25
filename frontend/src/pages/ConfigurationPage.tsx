import { useState } from 'react';
import { KeyRound, Network, FileText, Container, Workflow, Lock, RefreshCw, Check, X, ListChecks, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import ConfigIssueCard from '../components/ConfigIssueCard';
import DependencyPanel from '../components/DependencyPanel';
import WorkflowPanel from '../components/WorkflowPanel';
import VulnerabilityPanel from '../components/VulnerabilityPanel';
import { EmptyState, SectionHeading, Stat } from '../components/ui';
import { ISSUE_CATEGORY_LABELS, severityFill } from '../lib/utils';
import type { AnalysisResult, IssueCategory } from '../types';

const ENV_FILTERS = ['ALL', 'APPLICATION', 'DATABASE', 'SERVICE', 'OS_SHELL', 'NODE_RUNTIME', 'CI_CD'];

export default function ConfigurationPage({ result }: { result: AnalysisResult }) {
  const { configHealth } = result;
  const { envVars, portMentions } = configHealth;
  const issues = configHealth.issues;
  const [showSecrets, setShowSecrets] = useState(false);
  const [envFilter, setEnvFilter] = useState('ALL');
  const [issueCategory, setIssueCategory] = useState<IssueCategory | 'all'>('all');

  const counts = (['critical', 'high', 'medium', 'low'] as const).map((s) => [s, issues.filter((i) => i.severity === s).length] as const);
  const categoryCounts = issues.reduce<Partial<Record<IssueCategory, number>>>((acc, i) => ({ ...acc, [i.category]: (acc[i.category] ?? 0) + 1 }), {});
  const visibleIssues = issueCategory === 'all' ? issues : issues.filter((i) => i.category === issueCategory);
  const missingVars = envVars.filter((v) => v.undocumented && !v.optional);
  const uniquePorts = new Set(portMentions.filter((p) => p.isServerListen !== false).map((p) => p.port));
  const portConflict = uniquePorts.size > 1;
  const filteredEnv = envFilter === 'ALL' ? envVars : envVars.filter((v) => v.category === envFilter);
  const deps = result.dependencyReport;
  const workflows = result.workflowReport;
  const vulns = result.vulnerabilityReport;
  const quickFixes = issues.filter((i) => i.fix).length;

  const presence = [
    { label: '.env.example', on: configHealth.hasEnvExample, Icon: FileText },
    { label: 'dotenv', on: configHealth.hasDotenv, Icon: KeyRound },
    { label: `${configHealth.dockerfiles.length} Docker file${configHealth.dockerfiles.length === 1 ? '' : 's'}`, on: configHealth.dockerfiles.length > 0, Icon: Container },
    { label: `${configHealth.ciFiles.length} CI file${configHealth.ciFiles.length === 1 ? '' : 's'}`, on: configHealth.ciFiles.length > 0, Icon: Workflow },
    ...(deps && deps.manifests.length > 0 ? [{ label: deps.lockfiles.length > 0 ? `${deps.lockfiles.length} lockfile${deps.lockfiles.length === 1 ? '' : 's'}` : 'lockfile', on: deps.lockfiles.length > 0, Icon: Lock }] : []),
    ...(workflows && workflows.workflows.length > 0 ? [{ label: 'Dependabot / Renovate', on: workflows.hasDependencyUpdateTool, Icon: RefreshCw }] : []),
  ];

  return (
    <div className="space-y-8 nb-rise">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Issues" value={issues.filter((i) => i.severity !== 'info').length} sub={`${counts[0][1]} critical · ${counts[1][1]} high`}
          fill={counts[0][1] > 0 ? 'bg-crit' : counts[1][1] > 0 ? 'bg-high' : issues.length > 0 ? 'bg-med' : 'bg-ok'} />
        <Stat label="Quick fixes" value={quickFixes} sub="copy-paste remedies" fill={quickFixes > 0 ? 'bg-act' : 'bg-card'} />
        <Stat label="Undocumented vars" value={missingVars.length} sub={`of ${envVars.length} env variables`} fill={missingVars.length > 0 ? 'bg-high' : 'bg-ok'} />
        <Stat label="Server ports" value={uniquePorts.size} sub={portConflict ? 'they disagree' : 'consistent'} fill={portConflict ? 'bg-med' : 'bg-card'} />
      </div>

      <div className="flex flex-wrap gap-2" aria-label="Configuration files present">
        {presence.map(({ label, on, Icon }) => (
          <span key={label} className={`nb-chip ${on ? 'bg-ok' : 'bg-card text-muted'}`}>
            <Icon className="w-3.5 h-3.5" strokeWidth={2.5} />{label}
            {on ? <Check className="w-3.5 h-3.5" strokeWidth={3} aria-label="present" /> : <X className="w-3.5 h-3.5" strokeWidth={3} aria-label="missing" />}
          </span>
        ))}
      </div>

      {(deps || workflows) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {deps && <DependencyPanel report={deps} />}
          {workflows && <WorkflowPanel report={workflows} issues={issues} />}
        </div>
      )}

      {vulns?.checked && <VulnerabilityPanel report={vulns} />}

      <section>
        <SectionHeading Icon={ListChecks} title="Issues" count={issueCategory === 'all' ? issues.length : `${visibleIssues.length} of ${issues.length}`} tone="bg-info" />
        {issues.length === 0 ? (
          <EmptyState Icon={ShieldCheck} title="No configuration, dependency, or security issues">Config, CI, Docker, and dependencies agree with the code.</EmptyState>
        ) : (
          <>
            {Object.keys(categoryCounts).length > 1 && (
              <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter issues by category">
                {(['all', ...Object.keys(categoryCounts)] as Array<IssueCategory | 'all'>).map((cat) => (
                  <button key={cat} onClick={() => setIssueCategory(cat)} aria-pressed={issueCategory === cat}
                    className={`nb-btn nb-btn-sm ${issueCategory === cat ? 'bg-ink text-card' : ''}`}>
                    {cat === 'all' ? 'All' : ISSUE_CATEGORY_LABELS[cat] ?? cat}
                    <span className="font-mono">{cat === 'all' ? issues.length : categoryCounts[cat]}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="space-y-3">{visibleIssues.map((issue) => <ConfigIssueCard key={issue.id} issue={issue} />)}</div>
          </>
        )}
      </section>

      {portMentions.length > 0 && (
        <section>
          <SectionHeading Icon={Network} title="Ports" count={portMentions.length} tone={portConflict ? 'bg-med' : 'bg-card'} hint={portConflict ? 'the app, Docker, and docs disagree' : undefined} />
          <div className="nb-card overflow-x-auto">
            <table className="nb-table">
              <thead><tr><th>Port</th><th>Role</th><th>File</th><th className="hidden lg:table-cell">Line</th></tr></thead>
              <tbody>
                {portMentions.map((p, i) => (
                  <tr key={i}>
                    <td><span className={`nb-badge font-mono ${portConflict ? 'bg-med' : 'bg-info'}`}>:{p.port}</span></td>
                    <td className="text-xs font-mono">{p.role ?? '—'}</td>
                    <td className="text-xs font-mono">{p.filePath}</td>
                    <td className="text-xs font-mono text-muted hidden lg:table-cell max-w-xs truncate">{p.context}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {envVars.length > 0 && (
        <section>
          <SectionHeading Icon={KeyRound} title="Environment variables" count={`${filteredEnv.length} of ${envVars.length}`} tone="bg-high">
            <button onClick={() => setShowSecrets(!showSecrets)} className="nb-btn nb-btn-sm">
              {showSecrets ? <EyeOff className="w-3.5 h-3.5" strokeWidth={2.5} /> : <Eye className="w-3.5 h-3.5" strokeWidth={2.5} />}
              {showSecrets ? 'Hide secret flags' : 'Show secret flags'}
            </button>
          </SectionHeading>
          <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filter variables">
            {ENV_FILTERS.map((cat) => (
              <button key={cat} onClick={() => setEnvFilter(cat)} aria-pressed={envFilter === cat}
                className={`nb-btn nb-btn-sm font-mono ${envFilter === cat ? 'bg-ink text-card' : ''}`}>{cat}</button>
            ))}
          </div>
          <div className="nb-card overflow-x-auto">
            <table className="nb-table">
              <thead>
                <tr><th>Name</th><th>Kind</th><th>Defined in</th><th className="text-right">Used in</th><th>Default</th>{showSecrets && <th>Secret</th>}</tr>
              </thead>
              <tbody>
                {filteredEnv.map((v) => {
                  const missing = missingVars.some((m) => m.name === v.name);
                  return (
                    <tr key={v.name} className={missing ? 'bg-high/20' : ''}>
                      <td className="font-mono font-bold text-[13px]">{v.name}</td>
                      <td><span className="nb-badge bg-card">{v.category ?? 'APPLICATION'}</span></td>
                      <td className="text-xs font-mono">{v.definedIn.length > 0 ? v.definedIn.join(', ') : v.undocumented ? <span className={`nb-badge ${severityFill(v.optional ? 'low' : 'high')}`}>not documented</span>
                        : <span className="text-muted">{['APPLICATION', 'DATABASE', 'SERVICE'].includes(v.category ?? '') ? (v.hasDefault ? 'default in code' : 'docs or deploy files') : 'system / runtime'}</span>}</td>
                      <td className="text-right font-mono tabular">{v.usedIn.length}</td>
                      <td>{v.hasDefault ? <Check className="w-4 h-4" strokeWidth={3} aria-label="has a default" /> : <span className="text-muted">{v.optional ? 'optional' : '—'}</span>}</td>
                      {showSecrets && <td>{v.isSecret ? <span className="nb-badge bg-high">secret</span> : <span className="text-muted">—</span>}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
