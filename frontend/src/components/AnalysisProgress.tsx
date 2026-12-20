import { CheckCircle2, ScanLine, Code2, FlaskConical, Settings2, BarChart3 } from 'lucide-react';
import type { AnalysisStatus } from '../types';

interface Props {
  status: AnalysisStatus;
  statusLabel: string;
}

const STEPS: { id: AnalysisStatus; label: string; sub: string; Icon: typeof ScanLine }[] = [
  { id: 'scanning',         label: 'Scan',         sub: 'Files and stack',              Icon: ScanLine },
  { id: 'analyzing_code',   label: 'Parse',        sub: 'Symbols and routes',           Icon: Code2 },
  { id: 'analyzing_tests',  label: 'TestPilot',    sub: 'Tests and history',            Icon: FlaskConical },
  { id: 'analyzing_config', label: 'ConfigDoctor', sub: 'Config, deps, CI',             Icon: Settings2 },
  { id: 'prioritizing',     label: 'Score',        sub: 'Rank and explain',             Icon: BarChart3 },
];

const PERCENT: Partial<Record<AnalysisStatus, number>> = {
  pending: 5, scanning: 18, analyzing_code: 38, analyzing_tests: 58, analyzing_config: 78, prioritizing: 92, complete: 100,
};

export default function AnalysisProgress({ status, statusLabel }: Props) {
  if (status === 'complete' || status === 'error') return null;
  const pct = PERCENT[status] ?? 10;
  const currentIdx = STEPS.findIndex((s) => s.id === status);

  return (
    <section className="nb-card nb-rise" aria-live="polite" aria-busy="true">
      <div className="p-5 sm:p-6">
        <div className="flex items-end justify-between gap-4 mb-4">
          <div>
            <p className="nb-label text-muted">Examining</p>
            <p className="text-xl sm:text-2xl font-black tracking-tight text-ink mt-1">{statusLabel || 'Starting the analysis…'}</p>
          </div>
          <span className="text-4xl font-black font-mono tabular text-ink">{pct}%</span>
        </div>
        <div className="h-6 border-3 border-ink bg-card overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-med border-r-3 border-ink relative transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }}>
            <div className="absolute inset-0 nb-stripes opacity-15" />
          </div>
        </div>
      </div>

      <ol className="grid grid-cols-5 border-t-3 border-ink">
        {STEPS.map(({ id, label, sub, Icon }, idx) => {
          const done = currentIdx >= 0 && idx < currentIdx;
          const current = idx === currentIdx;
          return (
            <li key={id} className={`p-3 sm:p-4 border-ink ${idx > 0 ? 'border-l-3' : ''} ${done ? 'bg-ok' : current ? 'bg-med' : 'bg-card'}`}>
              {done ? <CheckCircle2 className="w-5 h-5 text-ink" strokeWidth={2.5} /> : <Icon className={`w-5 h-5 ${current ? 'text-ink' : 'text-faint'}`} strokeWidth={2.5} />}
              <p className={`text-sm font-extrabold mt-2 ${done || current ? 'text-ink' : 'text-faint'}`}>{label}</p>
              <p className={`text-xs mt-0.5 hidden sm:block ${done || current ? 'text-ink' : 'text-faint'}`}>{sub}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
