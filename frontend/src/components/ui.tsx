import { useState, type ReactNode } from 'react';
import { Check, Copy, type LucideIcon } from 'lucide-react';

/** Copy text to the clipboard; shows "Copied" for a moment. Clipboard is unavailable on plain-http LAN hosts. */
export function CopyButton({ text, label = 'Copy', className = '' }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }).catch(() => undefined);
      }}
      aria-label={label}
      className={`nb-btn nb-btn-sm ${copied ? 'bg-ok' : ''} ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : <Copy className="w-3.5 h-3.5" strokeWidth={2.5} />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/** A labelled block inside an expanded finding. */
export function Callout({ label, tone = 'card', children }: { label: string; tone?: 'card' | 'info' | 'pilot' | 'med' | 'ok'; children: ReactNode }) {
  const fill = { card: 'bg-card', info: 'bg-info/25', pilot: 'bg-pilot/25', med: 'bg-med/30', ok: 'bg-ok/30' }[tone];
  return (
    <div className={`border-2 border-ink ${fill} p-3`}>
      <p className="nb-label mb-1">{label}</p>
      <div className="text-sm text-ink leading-relaxed">{children}</div>
    </div>
  );
}

/** Heading for a page section, with an optional count and right-hand slot. */
export function SectionHeading({ Icon, title, count, hint, tone = 'bg-card', children }: {
  Icon: LucideIcon; title: string; count?: number | string; hint?: string; tone?: string; children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3">
      <span className={`w-8 h-8 ${tone} border-2 border-ink flex items-center justify-center shrink-0`}>
        <Icon className="w-4 h-4 text-ink" strokeWidth={2.5} />
      </span>
      <h3 className="text-lg font-black tracking-tight text-ink">
        {title}{count !== undefined && <span className="ml-1.5 font-mono text-base font-bold text-muted tabular">({count})</span>}
      </h3>
      {hint && <span className="text-sm text-muted">{hint}</span>}
      {children && <div className="ml-auto flex items-center gap-2">{children}</div>}
    </div>
  );
}

/** A big number with a label, for metric rows. */
export function Stat({ label, value, sub, fill = 'bg-card', onClick }: { label: string; value: ReactNode; sub?: string; fill?: string; onClick?: () => void }) {
  const body = (
    <>
      <p className="nb-label">{label}</p>
      <p className="text-4xl font-black tracking-tightest text-ink tabular leading-none mt-2">{value}</p>
      {sub && <p className="text-sm font-medium text-ink/80 mt-1.5">{sub}</p>}
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={`nb-btn gap-0 ${fill} flex-col items-start justify-start text-left p-4 h-full w-full`}>{body}</button>
  ) : (
    <div className={`nb-card ${fill} p-4 h-full`}>{body}</div>
  );
}

/** A friendly empty or all-clear state. */
export function EmptyState({ Icon, title, children, fill = 'bg-ok' }: { Icon: LucideIcon; title: string; children?: ReactNode; fill?: string }) {
  return (
    <div className="nb-card p-6 flex items-start gap-4">
      <span className={`w-12 h-12 ${fill} border-3 border-ink flex items-center justify-center shrink-0`}>
        <Icon className="w-6 h-6 text-ink" strokeWidth={2.5} />
      </span>
      <div>
        <p className="text-lg font-black text-ink">{title}</p>
        {children && <div className="text-sm text-muted mt-1">{children}</div>}
      </div>
    </div>
  );
}
