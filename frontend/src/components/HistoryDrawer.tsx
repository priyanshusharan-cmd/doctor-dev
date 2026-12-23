import { useEffect, useState } from 'react';
import { X, Clock, AlertTriangle, CheckCircle2, Loader2, ArrowRight } from 'lucide-react';
import { api, type AnalysisPollResponse } from '../api/client';
import { formatDistanceToNow } from 'date-fns';
import { gradeFill, shortPath } from '../lib/utils';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
}

export default function HistoryDrawer({ isOpen, onClose, onSelect }: Props) {
  const [history, setHistory] = useState<AnalysisPollResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    setLoading(true);
    setError(null);
    api.listAnalyses()
      .then((data) => { if (mounted) setHistory(data); })
      .catch((err: unknown) => { if (mounted) setError(err instanceof Error ? err.message : 'Could not load history'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 bg-ink/40 z-50" onClick={onClose} aria-hidden="true" />
      <aside role="dialog" aria-modal="true" aria-label="Analysis history"
        className="fixed inset-y-0 right-0 w-full sm:w-[26rem] bg-paper border-l-3 border-ink z-50 flex flex-col nb-rise">
        <div className="nb-band bg-med justify-between">
          <span className="flex items-center gap-2 text-lg font-black text-ink"><Clock className="w-5 h-5" strokeWidth={2.5} /> History</span>
          <button onClick={onClose} aria-label="Close history" className="nb-btn nb-btn-sm px-1.5"><X className="w-4 h-4" strokeWidth={3} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading && history.length === 0 ? (
            <div className="flex items-center justify-center h-40"><Loader2 className="w-7 h-7 animate-spin text-ink" /></div>
          ) : error ? (
            <div role="alert" className="p-4 bg-crit border-3 border-ink flex items-start gap-2 text-sm font-bold">
              <AlertTriangle className="w-5 h-5 shrink-0" strokeWidth={2.5} /> {error}
            </div>
          ) : history.length === 0 ? (
            <div className="p-6 text-center border-3 border-dashed border-ink bg-card">
              <p className="text-base font-extrabold text-ink">No analyses yet</p>
              <p className="text-sm text-muted mt-1">Every repository you check on this server shows up here.</p>
            </div>
          ) : (
            history.map((item) => (
              <button
                key={item.id}
                onClick={() => { onSelect(item.id); onClose(); }}
                className="w-full text-left p-3.5 bg-card border-3 border-ink shadow-nb-sm hover:shadow-nb hover:-translate-x-px hover:-translate-y-px transition-[transform,box-shadow] duration-100 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-mono font-bold text-ink truncate" title={item.repositoryPath}>{shortPath(item.repositoryPath, 2)}</span>
                  {item.scores ? (
                    <span className={`shrink-0 px-1.5 border-2 border-ink font-black text-sm tabular ${gradeFill(item.scores.grade)}`} aria-label={`Grade ${item.scores.grade}, ${item.scores.overall} out of 100`}>
                      {item.scores.grade} <span className="font-mono text-xs">{item.scores.overall}</span>
                    </span>
                  ) : item.status === 'complete' ? <CheckCircle2 className="w-5 h-5 shrink-0 text-ink fill-ok" strokeWidth={2.5} />
                    : item.status === 'error' ? <AlertTriangle className="w-5 h-5 shrink-0 text-ink fill-crit" strokeWidth={2.5} />
                    : <Loader2 className="w-5 h-5 shrink-0 animate-spin text-ink" />}
                </div>
                <div className="flex items-center justify-between mt-2 text-xs">
                  <span className="text-muted font-medium">{formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}{item.scores ? ` · ${item.scores.gaps} gaps, ${item.scores.issues} issues` : ''}</span>
                  <span className="font-extrabold text-ink flex items-center gap-1">Open <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" strokeWidth={2.5} /></span>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>
    </>
  );
}
