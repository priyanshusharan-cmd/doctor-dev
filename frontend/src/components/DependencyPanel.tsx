import { Package, CheckCircle2, Lock, AlertTriangle } from 'lucide-react';
import type { DependencyProblem, DependencyReport } from '../types';

function Group({ title, hint, fill, items }: {
  title: string; hint: string; fill: string; items: Array<{ name: string; detail: string }>;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-sm font-extrabold text-ink">{title} <span className="font-mono text-muted">({items.length})</span></p>
      <p className="text-xs text-muted mb-2">{hint}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.slice(0, 16).map((p) => (
          <span key={`${p.name}-${p.detail}`} title={p.detail} className={`nb-mono-chip ${fill}`}>{p.name}</span>
        ))}
        {items.length > 16 && <span className="text-xs font-bold text-muted self-center">+{items.length - 16} more</span>}
      </div>
    </div>
  );
}

/** Declared dependencies versus what the code imports, and the lockfiles behind installs. */
export default function DependencyPanel({ report }: { report: DependencyReport }) {
  const clean = report.unlisted.length === 0 && report.devOnlyInProduction.length === 0 && report.unused.length === 0;
  const files = (p: DependencyProblem): string => `${p.manifest} · imported in ${p.files.join(', ')}`;

  return (
    <div className="nb-card flex flex-col">
      <div className="nb-band bg-info">
        <Package className="w-4 h-4" strokeWidth={2.5} />
        <h3 className="font-extrabold text-ink">Dependencies</h3>
        <span className="ml-auto text-xs font-bold text-ink tabular">{report.declared} declared · {report.manifests.length === 1 ? report.manifests[0] : `${report.manifests.length} manifests`}</span>
      </div>

      <div className="p-4 space-y-4 flex-1">
        {report.manifests.length === 0 ? (
          <p className="text-sm text-ink">No package.json, pyproject.toml, or requirements file found. Dependency checks cover JavaScript, TypeScript, and Python.</p>
        ) : clean ? (
          <p className="flex items-center gap-2 text-sm font-bold text-ink"><CheckCircle2 className="w-5 h-5 text-ink fill-ok" strokeWidth={2.5} />Every import is declared by the project that ships it.</p>
        ) : (
          <>
            <Group title="Imported but not declared" fill="bg-crit/40"
              hint="Resolve only because another package installs them; can break on a clean install."
              items={report.unlisted.map((p) => ({ name: p.name, detail: files(p) }))} />
            <Group title="Development dependencies used by runtime code" fill="bg-high/50"
              hint="Missing after a production install (npm ci --omit=dev, uv sync --no-dev)."
              items={report.devOnlyInProduction.map((p) => ({ name: p.name, detail: files(p) }))} />
            <Group title="Possibly unused" fill="bg-card"
              hint="Nothing imports or references them. Confirm first: plugins and drivers load by name."
              items={report.unused.map((u) => ({ name: u.name, detail: u.manifest }))} />
          </>
        )}
      </div>

      {report.manifests.length > 0 && (
        <div className={`flex items-start gap-2 px-4 py-2.5 border-t-3 border-ink text-xs font-bold ${report.lockfiles.length > 0 ? 'bg-card' : 'bg-med'}`}>
          {report.lockfiles.length > 0
            ? <><Lock className="w-4 h-4 shrink-0" strokeWidth={2.5} /><span className="font-mono break-all">{report.lockfiles.join(' · ')}</span></>
            : <><AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={2.5} />No lockfile committed: installs are not reproducible.</>}
        </div>
      )}
    </div>
  );
}
