import { Activity, FlaskConical, Settings2, LayoutGrid, ShieldCheck, FileText, Clock } from 'lucide-react';
import type { ActiveTab } from '../types';

const TABS: { id: ActiveTab; label: string; Icon: typeof Activity }[] = [
  { id: 'overview',      label: 'Overview',     Icon: LayoutGrid },
  { id: 'testing',       label: 'TestPilot',    Icon: FlaskConical },
  { id: 'configuration', label: 'ConfigDoctor', Icon: Settings2 },
  { id: 'validation',    label: 'Validation',   Icon: ShieldCheck },
  { id: 'report',        label: 'Report',       Icon: FileText },
];

interface Props {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  hasResult: boolean;
  onHistoryClick: () => void;
  onLogoClick: () => void;
}

export default function Header({ activeTab, onTabChange, hasResult, onHistoryClick, onLogoClick }: Props) {
  return (
    <header className="sticky top-0 z-40 bg-paper border-b-3 border-ink no-print">
      <div className="max-w-screen-xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between gap-4 h-16">
          <button onClick={onLogoClick} className="flex items-center gap-3 text-left focus-visible:outline-offset-4" aria-label="Doctor Dev home">
            <span className="w-10 h-10 bg-act border-3 border-ink shadow-nb-sm flex items-center justify-center">
              <Activity className="w-5 h-5 text-ink" strokeWidth={3} />
            </span>
            <span className="leading-none">
              <span className="block text-xl font-black tracking-tightest text-ink">DOCTOR DEV</span>
              <span className="hidden sm:block text-[11px] font-bold uppercase tracking-[0.1em] text-muted mt-1">Repository health checker</span>
            </span>
          </button>

          <div className="flex items-center gap-3">
            {hasResult && (
              <span className="hidden md:inline-flex nb-chip bg-ok">
                <span className="w-2 h-2 bg-ink" aria-hidden="true" />
                Report ready
              </span>
            )}
            <button type="button" onClick={onHistoryClick} className="nb-btn nb-btn-sm">
              <Clock className="w-3.5 h-3.5" strokeWidth={2.5} />
              History
            </button>
          </div>
        </div>

        {hasResult && (
          <nav className="flex gap-2 pb-3 overflow-x-auto" aria-label="Report sections">
            {TABS.map(({ id, label, Icon }) => {
              const isActive = id === activeTab;
              return (
                <button
                  key={id}
                  id={`tab-${id}`}
                  onClick={() => onTabChange(id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-2 px-3.5 py-2 text-sm font-extrabold border-3 border-ink whitespace-nowrap transition-[transform,box-shadow] duration-100 ${
                    isActive
                      ? 'bg-ink text-card'
                      : 'bg-card text-ink shadow-nb-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-nb'
                  }`}
                >
                  <Icon className="w-4 h-4" strokeWidth={2.5} />
                  {label}
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </header>
  );
}
