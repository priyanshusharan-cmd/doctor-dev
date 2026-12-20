import { Users, Link2, User, ArrowLeftRight } from 'lucide-react';
import type { ChangeCoupling, KnowledgeRisk } from '../types';
import { shortPath } from '../lib/utils';
import { SectionHeading } from './ui';

/** Knowledge risk (bus factor) and change coupling, both read from git history. */
export default function TeamHistoryPanel({ knowledge, coupling }: { knowledge?: KnowledgeRisk; coupling?: ChangeCoupling[] }) {
  const pairs = (coupling ?? []).slice(0, 6);
  if (!knowledge && pairs.length === 0) return null;
  const solo = knowledge && knowledge.authors <= 1;

  return (
    <section>
      <SectionHeading Icon={Users} title="Team & history" hint="who knows the code, and what changes together" tone="bg-pilot" />
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {knowledge && (
          <div className="nb-card lg:col-span-2 flex flex-col">
            <div className="nb-band bg-card"><span className="nb-label">Bus factor</span></div>
            <div className="p-4 flex items-center gap-4">
              <span className={`w-20 h-20 shrink-0 border-3 border-ink flex items-center justify-center text-5xl font-black tabular ${knowledge.busFactor <= 1 && !solo ? 'bg-crit' : knowledge.busFactor <= 2 ? 'bg-med' : 'bg-ok'}`}>
                {knowledge.busFactor}
              </span>
              <p className="text-sm text-ink leading-relaxed">
                {solo
                  ? 'One person has written all of the analysed history: a solo project, so this is expected.'
                  : <>Losing <strong>{knowledge.busFactor}</strong> of {knowledge.authors} authors would leave over half of {knowledge.filesAnalyzed} files without anyone who has worked on them.</>}
              </p>
            </div>
            {knowledge.soloHotFiles.length > 0 && !solo && (
              <div className="px-4 pb-4">
                <p className="nb-label mb-1.5 flex items-center gap-1.5"><User className="w-3.5 h-3.5" strokeWidth={2.5} />Busy files only one person has touched</p>
                <ul className="border-2 border-ink divide-y-2 divide-ink/10">
                  {knowledge.soloHotFiles.slice(0, 5).map((f) => (
                    <li key={f.filePath} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                      <span className="font-mono truncate" title={f.filePath}>{shortPath(f.filePath)}</span>
                      <span className="font-mono font-bold tabular shrink-0">{f.commits} commits</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className={`nb-card flex flex-col ${knowledge ? 'lg:col-span-3' : 'lg:col-span-5'}`}>
          <div className="nb-band bg-card"><Link2 className="w-4 h-4" strokeWidth={2.5} /><span className="nb-label">Change coupling</span></div>
          {pairs.length === 0 ? (
            <p className="p-4 text-sm text-ink">No files keep changing together. Changes stay local.</p>
          ) : (
            <ul className="divide-y-2 divide-ink/10">
              {pairs.map((c) => (
                <li key={`${c.a}|${c.b}`} className="px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className="nb-mono-chip" title={c.a}>{shortPath(c.a, 2)}</span>
                    <ArrowLeftRight className="w-4 h-4 shrink-0" strokeWidth={2.5} aria-label="changes with" />
                    <span className="nb-mono-chip" title={c.b}>{shortPath(c.b, 2)}</span>
                    {c.hidden && <span className="nb-badge bg-high">No import</span>}
                  </div>
                  <p className="text-xs text-muted mt-1.5">
                    Changed together in <strong className="text-ink">{c.together}</strong> commits, {Math.round(c.degree * 100)}% of the time
                    {c.hidden ? ' — neither imports the other, so the link is invisible in the code.' : '.'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
