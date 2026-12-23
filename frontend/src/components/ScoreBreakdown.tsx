import { FlaskConical, Settings2, ShieldCheck, Scale } from 'lucide-react';
import type { HealthScore, ScoreDimension } from '../types';
import InlineCode from './InlineCode';
import { SectionHeading } from './ui';
import { scoreFill } from '../lib/utils';

const DIMENSIONS: { id: ScoreDimension; label: string; weight: string; Icon: typeof Scale; tone: string }[] = [
  { id: 'testing',       label: 'Testing',       weight: '45%', Icon: FlaskConical, tone: 'bg-pilot' },
  { id: 'configuration', label: 'Configuration', weight: '30%', Icon: Settings2,    tone: 'bg-info' },
  { id: 'security',      label: 'Security',      weight: '25%', Icon: ShieldCheck,  tone: 'bg-ok' },
];

/** Explains a health score: every deduction, grouped by dimension. */
export default function ScoreBreakdown({ score }: { score: HealthScore }) {
  const factors = score.factors ?? [];

  return (
    <section>
      <SectionHeading Icon={Scale} title="Why this score" hint={score.notScored?.includes('testing') ? 'overall = configuration and security only' : 'overall = 45% testing + 30% configuration + 25% security'} tone="bg-med" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {DIMENSIONS.map(({ id, label, weight, Icon, tone }) => {
          const items = factors.filter((f) => f.dimension === id);
          return (
            <div key={id} className="nb-card flex flex-col">
              <div className={`nb-band ${tone}`}>
                <Icon className="w-4 h-4" strokeWidth={2.5} />
                <span className="font-extrabold text-ink">{label}</span>
                <span className="text-xs font-bold text-ink/80">{weight}</span>
                <span className={`ml-auto px-2 py-0.5 border-2 border-ink font-mono font-bold tabular ${score.notScored?.includes(id) ? 'bg-card' : scoreFill(score[id])}`}>
                  {score.notScored?.includes(id) ? 'n/a' : score[id]}
                </span>
              </div>
              {items.length === 0 ? (
                <p className="p-4 text-sm font-bold text-ink">No deductions.</p>
              ) : (
                <ul className="divide-y-2 divide-ink/10">
                  {items.slice(0, 6).map((f, i) => (
                    <li key={`${f.label}-${i}`} className="flex items-start gap-3 px-4 py-2.5 text-sm" title={f.detail}>
                      <span className={`font-mono font-bold tabular w-10 shrink-0 text-right ${f.points < 0 ? 'text-[#C2261F]' : 'text-muted'}`}>
                        {f.points > 0 ? `+${f.points}` : f.points}
                      </span>
                      <span className="text-ink leading-snug">
                        <InlineCode text={f.label} />
                        {f.detail && <span className="block text-xs text-muted mt-0.5">{f.detail}</span>}
                      </span>
                    </li>
                  ))}
                  {items.length > 6 && <li className="px-4 py-2 text-xs font-bold text-muted">+{items.length - 6} smaller deductions</li>}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
