import { useState } from 'react';
import {
  FileCode2, ChevronDown, KeyRound, Container, Workflow, Network, ShieldAlert, BookOpen, ScrollText, Cpu, Package,
  Boxes, Link2, FlaskConical, Pill, type LucideIcon,
} from 'lucide-react';
import { severityBadgeClass, ISSUE_CATEGORY_LABELS, shortPath, confidencePct } from '../lib/utils';
import InlineCode from './InlineCode';
import { Callout, CopyButton } from './ui';
import type { ConfigIssue, IssueCategory } from '../types';

const CATEGORY_ICONS: Record<IssueCategory, LucideIcon> = {
  environment: KeyRound, docker: Container, ci: Workflow, ports: Network, security: ShieldAlert, documentation: BookOpen,
  scripts: ScrollText, runtime: Cpu, package: Package, dependencies: Boxes, supply_chain: Link2, tests: FlaskConical,
};

export default function ConfigIssueCard({ issue }: { issue: ConfigIssue }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = CATEGORY_ICONS[issue.category] ?? Package;

  return (
    <article className={`bg-card border-3 border-ink transition-[transform,box-shadow] duration-100 ${expanded ? 'shadow-nb' : 'shadow-nb-sm hover:shadow-nb hover:-translate-x-px hover:-translate-y-px'}`}>
      <button className="w-full flex items-start gap-3 p-4 text-left" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className={severityBadgeClass(issue.severity)}>{issue.severity}</span>
            <span className="nb-badge bg-card normal-case tracking-normal font-bold"><Icon className="w-3 h-3" strokeWidth={2.5} />{ISSUE_CATEGORY_LABELS[issue.category] ?? issue.category}</span>
            {issue.fix && <span className="nb-badge bg-act normal-case tracking-normal font-bold"><Pill className="w-3 h-3" strokeWidth={2.5} />Quick fix</span>}
            <span className="ml-auto text-xs font-bold text-muted tabular">{confidencePct(issue.confidence)} sure</span>
          </div>
          <p className="text-base font-extrabold text-ink leading-snug"><InlineCode text={issue.title} /></p>
          {issue.filePath && (
            <p className="flex items-center gap-1.5 mt-1.5 text-xs font-mono text-muted">
              <FileCode2 className="w-3.5 h-3.5" strokeWidth={2.5} />{shortPath(issue.filePath)}{issue.line ? `:${issue.line}` : ''}
            </p>
          )}
        </div>
        <ChevronDown className={`w-5 h-5 mt-0.5 shrink-0 text-ink transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`} strokeWidth={3} />
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-3 border-t-2 border-ink pt-4">
          <p className="text-sm text-ink leading-relaxed"><InlineCode text={issue.description} /></p>

          <Callout label="Recommended fix" tone="ok"><InlineCode text={issue.recommendedFix} /></Callout>

          {issue.fix && (
            <div className="border-3 border-ink">
              <div className="flex items-center gap-2 px-3 py-2 bg-act border-b-3 border-ink">
                <Pill className="w-4 h-4" strokeWidth={2.5} />
                <span className="text-sm font-extrabold">Rx · {issue.fix.label}</span>
                {issue.fix.path && <span className="text-xs font-mono font-bold truncate">{issue.fix.path}</span>}
                <CopyButton text={issue.fix.content} label={`Copy fix: ${issue.fix.label}`} className="ml-auto" />
              </div>
              <pre className="nb-code whitespace-pre">{issue.fix.content}</pre>
            </div>
          )}

          {(issue.whyDoctorDevBelievesThis || issue.whyUncertain) && (
            <div className="grid sm:grid-cols-2 gap-3">
              {issue.whyDoctorDevBelievesThis && <Callout label="Why Doctor Dev believes this" tone="info"><InlineCode text={issue.whyDoctorDevBelievesThis} /></Callout>}
              {issue.whyUncertain && <Callout label="Why it might be wrong" tone="pilot"><InlineCode text={issue.whyUncertain} /></Callout>}
            </div>
          )}

          {issue.evidence.length > 0 && (
            <div>
              <p className="nb-label mb-1.5">Evidence</p>
              <ul className="border-2 border-ink divide-y-2 divide-ink/15 bg-paper">
                {issue.evidence.map((e, i) => <li key={i} className="px-3 py-1.5 text-xs font-mono text-ink break-all">{e}</li>)}
              </ul>
            </div>
          )}

          {issue.affectedFiles && issue.affectedFiles.length > 1 && (
            <div>
              <p className="nb-label mb-1.5">Affected files</p>
              <div className="flex flex-wrap gap-1.5">{issue.affectedFiles.map((f) => <span key={f} className="nb-mono-chip">{shortPath(f)}</span>)}</div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
