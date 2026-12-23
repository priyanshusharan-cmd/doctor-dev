import { ClipboardCheck, TrendingUp } from 'lucide-react';
import type { FixPlan, HealthScore } from '../types';
import { gradeFill, shortPath } from '../lib/utils';
import InlineCode from './InlineCode';
import { SectionHeading } from './ui';

/** The few fixes that raise the score most, each with the points it adds and the grade it leads to. */
export default function FixPlanPanel({ plan, score }: { plan: FixPlan; score: HealthScore }) {
  const reach = plan.stepsToNextGrade;
  const target = reach ? plan.steps[reach - 1].gradeAfter : undefined;
  return (
    <section>
      <SectionHeading Icon={TrendingUp} title={target ? `${reach} ${reach === 1 ? 'fix' : 'fixes'} to grade ${target}` : 'Fastest way up'} tone="bg-ok"
        hint="ranked by the points each fix adds" />
      <ol className="nb-card">
        {plan.steps.map((step, i) => {
          const before = i === 0 ? score.grade : plan.steps[i - 1].gradeAfter;
          return (
            <li key={`${step.title}-${i}`} className={`grid grid-cols-[3.5rem_1fr_auto] sm:grid-cols-[4.25rem_1fr_auto] items-center gap-x-3 sm:gap-x-4 pr-3 sm:pr-4 ${i > 0 ? 'border-t-2 border-ink/15' : ''}`}>
              <span className="self-stretch flex items-center justify-center border-r-3 border-ink font-mono font-black text-base sm:text-lg tabular">+{step.gain.toFixed(1)}</span>
              <div className="py-3 min-w-0 [overflow-wrap:anywhere]">
                <p className="text-sm font-extrabold text-ink leading-snug"><InlineCode text={step.title} /></p>
                <p className="text-sm text-muted mt-0.5 leading-snug"><InlineCode text={step.action} /></p>
                <p className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
                  <span className="font-bold capitalize">{step.dimension}</span>
                  {step.filePath && <span className="font-mono text-muted truncate" title={step.filePath}>{shortPath(step.filePath)}{step.line ? `:${step.line}` : ''}</span>}
                  {step.quickFix && <span className="nb-badge bg-act"><ClipboardCheck className="w-3 h-3" strokeWidth={3} aria-hidden="true" />quick fix</span>}
                </p>
              </div>
              <span className={`w-14 py-1 text-center border-2 border-ink font-black tabular ${step.gradeAfter !== before ? gradeFill(step.gradeAfter) : 'bg-card'}`}
                aria-label={`Score after this fix: ${step.scoreAfter}, grade ${step.gradeAfter}`}>
                {step.gradeAfter} <span className="font-mono text-sm">{step.scoreAfter}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
