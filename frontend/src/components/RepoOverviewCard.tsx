import { GitBranch, FileCode2, FlaskConical, Package, Terminal, Globe, Check, X } from 'lucide-react';
import type { RepositoryProfile } from '../types';

function Row({ Icon, label, children }: { Icon: typeof Package; label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-3 items-start px-4 py-3">
      <dt className="flex items-center gap-2 nb-label pt-1"><Icon className="w-4 h-4" strokeWidth={2.5} />{label}</dt>
      <dd className="flex flex-wrap items-center gap-1.5 min-w-0">{children}</dd>
    </div>
  );
}

function Flag({ label, on }: { label: string; on: boolean }) {
  return (
    <span className={`nb-chip ${on ? 'bg-ok' : 'bg-card text-muted'}`}>
      {on ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : <X className="w-3.5 h-3.5" strokeWidth={3} />}{label}
    </span>
  );
}

export default function RepoOverviewCard({ meta }: { meta: RepositoryProfile }) {
  const depCount = Object.keys(meta.dependencies).length;
  const devDepCount = Object.keys(meta.devDependencies).length;
  const frameworks = meta.testFrameworks.filter((f) => f !== 'unknown');

  return (
    <div className="nb-card h-full flex flex-col">
      <div className="nb-band bg-info items-start">
        <div className="min-w-0">
          <h2 className="text-2xl font-black tracking-tight text-ink truncate">{meta.name}</h2>
          {meta.description && <p className="text-sm text-ink/80 mt-0.5 line-clamp-2">{meta.description}</p>}
        </div>
        <span className="ml-auto nb-badge bg-card">{meta.language}</span>
      </div>

      <dl className="flex-1 divide-y-2 divide-ink/10">
        <Row Icon={FileCode2} label="Files">
          <span className="nb-mono-chip">{meta.sourceFiles.length} source</span>
          <span className="nb-mono-chip bg-pilot/40">{meta.testFiles.length} test</span>
          <span className="nb-mono-chip">{meta.totalFiles} total</span>
        </Row>
        <Row Icon={FlaskConical} label="Tests">
          {frameworks.length > 0 ? (
            <>
              {frameworks.map((f) => <span key={f} className="nb-mono-chip bg-pilot/40">{f}</span>)}
              {meta.testFrameworkEvidence && meta.testFrameworkEvidence.confidence > 0 && (
                <span className="text-xs text-muted">{Math.round(meta.testFrameworkEvidence.confidence * 100)}% sure, {meta.testFrameworkEvidence.executionModel.replace('_', ' ')}</span>
              )}
            </>
          ) : <span className="text-sm font-bold text-ink">None detected</span>}
        </Row>
        <Row Icon={Package} label="Packages">
          <span className="nb-mono-chip bg-info/40">{meta.packageManager}</span>
          <span className="nb-mono-chip">{depCount} prod</span>
          <span className="nb-mono-chip">{devDepCount} dev</span>
        </Row>
        {meta.framework && <Row Icon={Globe} label="Framework"><span className="nb-mono-chip bg-ok/40">{meta.framework}</span></Row>}
        {meta.nodeVersion && <Row Icon={Terminal} label="Node"><span className="nb-mono-chip">{meta.nodeVersion}</span></Row>}
        {meta.gitRemote && <Row Icon={GitBranch} label="Remote"><span className="text-xs font-mono text-ink truncate">{meta.gitRemote}</span></Row>}
      </dl>

      <div className="flex flex-wrap gap-2 px-4 py-3 border-t-3 border-ink">
        <Flag label="Git" on={meta.isGitRepo} />
        <Flag label="TypeScript" on={meta.hasTypes} />
        <Flag label="Monorepo" on={meta.isMonorepo} />
      </div>
    </div>
  );
}
