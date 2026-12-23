import type { AnalysisResult } from '../types';
import { severityBadgeClass } from '../lib/utils';
import { Download, Clock, FlaskConical, Settings2, FileText, Printer, Siren, ArrowRight } from 'lucide-react';
import HealthScoreCard, { GradeStamp } from '../components/HealthScoreCard';
import { SectionHeading, Stat } from '../components/ui';
import AgentCard from '../components/AgentCard';
import CiIntegrationCard from '../components/CiIntegrationCard';
import InlineCode from '../components/InlineCode';

interface Props { result: AnalysisResult }

/** Trigger a browser download. The URL is revoked later so Safari/Firefox can finish reading it. */
function downloadFile(content: string, type: string, fileName: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Package names like "@scope/pkg" or "owner/repo" are not valid in file names. */
function safeFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'repository';
}

export default function ReportPage({ result }: Props) {
  const { repositoryProfile: meta, testProfile, configHealth, priorityFindings, healthScore, testGaps } = result;

  function downloadJson() {
    const serializable = {
      ...result,
      testProfile: { ...result.testProfile, coveredFiles: Array.from(result.testProfile.coveredFiles) },
    };
    downloadFile(JSON.stringify(serializable, null, 2), 'application/json',
      `doctor-dev-report-${safeFileName(meta.name)}-${new Date().toISOString().split('T')[0]}.json`);
  }

  function downloadMarkdown() {
    const lines: string[] = [
      `# 🩺 Doctor Dev Health Report — ${meta.name}`,
      ``,
      `> **Generated:** ${new Date(result.scannedAt).toLocaleString()}  `,
      `> **Analysis ID:** \`${result.analysisId}\``,
      ``,
      `---`,
      ``,
      `## 📊 Health Score`,
      ``,
      `| Metric | Value |`,
      `|--------|-------|`,
      `| **Overall** | **${healthScore.overall}/100** |`,
      `| Grade | **${healthScore.grade}** |`,
      `| Testing | ${healthScore.notScored?.includes('testing') ? 'not scored' : `${healthScore.testing}/100`} |`,
      `| Configuration | ${healthScore.configuration}/100 |`,
      `| Security | ${healthScore.security}/100 |`,
      `| State | ${healthScore.state.replace(/_/g, ' ')} |`,
      ``,
      `### Why this score`,
      ``,
      ...(healthScore.factors ?? []).map((f) => `- **${f.dimension}** ${f.points > 0 ? `+${f.points}` : f.points}: ${f.label}${f.detail ? ` — ${f.detail}` : ''}`),
      ``,
      ...(result.fixPlan ? [
        `### Fastest way up`, ``,
        ...result.fixPlan.steps.map((f, i) => `${i + 1}. **+${f.gain.toFixed(1)}** ${f.title} (${f.gradeAfter} ${f.scoreAfter} after). ${f.action}`), ``,
      ] : []),
      `---`,
      ``,
      `## 📁 Repository`,
      ``,
      `| Property | Value |`,
      `|----------|-------|`,
      `| Language | ${meta.language} |`,
      `| Framework | ${meta.framework ?? 'N/A'} |`,
      `| Package Manager | ${meta.packageManager} |`,
      `| Test Frameworks | ${meta.testFrameworks.join(', ') || 'None'} |`,
      `| Source Files | ${meta.sourceFiles.length} |`,
      `| Test Files | ${meta.testFiles.length} |`,
      `| Coverage | ${testProfile.coverage.percentage !== undefined
        ? `${testProfile.coverage.percentage}%`
        : testProfile.coverage.status === 'UNAVAILABLE' ? 'Unavailable' : 'Evidence-based (No numeric percentage available)'} |`,
      ``,
      `---`,
      ``,
      `## 🔬 TestPilot — Testing Gaps (${testGaps.length})`,
      ``,
      ...testGaps.slice(0, 20).map((g) =>
        `### [${g.severity.toUpperCase()}] ${g.title}\n\n- **File:** \`${g.filePath}\`\n- **Reason:** ${g.reason}\n- **Recommended tests:**\n${g.recommendedTests.map((t) => `  - \`it('${t}', ...)\``).join('\n')}\n`
      ),
      `---`,
      ``,
      `## ⚙️ ConfigDoctor — Configuration Issues (${configHealth.issues.length})`,
      ``,
      ...configHealth.issues.slice(0, 20).map((i) =>
        `### [${i.severity.toUpperCase()}] ${i.title}\n\n${i.description}\n\n**Fix:** ${i.recommendedFix}\n`
      ),
      `---`,
      ``,
      ...(result.hotspots && result.hotspots.length > 0 && result.gitActivity ? [
        `## 🔥 Change hotspots (last ${result.gitActivity.commitsAnalyzed} commits)`,
        ``,
        `| File | Commits | Authors | Tests |`,
        `|------|:-:|:-:|------|`,
        ...result.hotspots.slice(0, 10).map((h) => `| \`${h.filePath}\` | ${h.commits} | ${h.authors} | ${h.coverageStatus.replace(/_/g, ' ').toLowerCase()} |`),
        ``,
        `---`,
        ``,
      ] : []),
      ...(result.dependencyReport && result.dependencyReport.manifests.length > 0 ? [
        `## 📦 Dependencies`,
        ``,
        `- **Declared:** ${result.dependencyReport.declared} across ${result.dependencyReport.manifests.length} package.json file(s)`,
        `- **Imported but not declared:** ${result.dependencyReport.unlisted.map((p) => `\`${p.name}\``).join(', ') || 'none'}`,
        `- **devDependencies used by runtime code:** ${result.dependencyReport.devOnlyInProduction.map((p) => `\`${p.name}\``).join(', ') || 'none'}`,
        `- **Possibly unused:** ${result.dependencyReport.unused.map((u) => `\`${u.name}\``).join(', ') || 'none'}`,
        `- **Lockfiles:** ${result.dependencyReport.lockfiles.join(', ') || 'none'}`,
        ``,
        `---`,
        ``,
      ] : []),
      `## 🚨 Priority Findings`,
      ``,
      ...priorityFindings.map((f) =>
        `### ${f.level.toUpperCase()}: ${f.title}\n\n${f.description}\n\n**Recommendation:** ${f.recommendation}\n\n**Impact:** ${f.estimatedImpact}\n`
      ),
      `---`,
      ``,
      `*Report generated by Doctor Dev — Repository Health Checker*`,
    ];

    downloadFile(lines.join('\n'), 'text/markdown',
      `doctor-dev-report-${safeFileName(meta.name)}-${new Date().toISOString().split('T')[0]}.md`);
  }

  const criticalCount = priorityFindings.filter((f) => f.level === 'critical').length;
  const highCount = priorityFindings.filter((f) => f.level === 'high').length;
  const issues = configHealth.issues.filter((i) => i.severity !== 'info');

  return (
    <div className="space-y-8 nb-rise">
      <section className="nb-card">
        <div className="nb-band bg-med flex-wrap gap-y-2">
          <FileText className="w-5 h-5" strokeWidth={2.5} />
          <div className="min-w-0">
            <p className="nb-label">Health report</p>
            <h2 className="text-2xl font-black tracking-tight truncate">{meta.name}</h2>
          </div>
          <div className="ml-auto flex flex-wrap gap-2 no-print">
            <button id="download-md" onClick={downloadMarkdown} className="nb-btn nb-btn-sm"><Download className="w-3.5 h-3.5" strokeWidth={2.5} /> Markdown</button>
            <button id="download-json" onClick={downloadJson} className="nb-btn nb-btn-sm"><Download className="w-3.5 h-3.5" strokeWidth={2.5} /> JSON</button>
            <button onClick={() => window.print()} className="nb-btn nb-btn-sm bg-act"><Printer className="w-3.5 h-3.5" strokeWidth={2.5} /> Save as PDF</button>
          </div>
        </div>
        <p className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-muted">
          <Clock className="w-3.5 h-3.5" strokeWidth={2.5} />{new Date(result.scannedAt).toLocaleString()} · analysis {result.analysisId.slice(0, 8)}
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <div className="lg:col-span-2"><HealthScoreCard score={healthScore} /></div>
        <div className="lg:col-span-3 grid grid-cols-2 sm:grid-cols-3 gap-4 content-start">
          <Stat label="Testing gaps" value={testGaps.length} fill={testGaps.length > 5 ? 'bg-high' : 'bg-card'} />
          <Stat label="Issues" value={issues.length} fill={issues.length > 3 ? 'bg-med' : 'bg-card'} />
          <Stat label="Critical risks" value={criticalCount} fill={criticalCount > 0 ? 'bg-crit' : 'bg-ok'} />
          <Stat label="Test files" value={testProfile.totalTestFiles} fill="bg-pilot" />
          <Stat label="Test cases" value={testProfile.totalTestCount} fill="bg-pilot" />
          <Stat label="High risks" value={highCount} fill={highCount > 0 ? 'bg-high' : 'bg-ok'} />
        </div>
      </div>

      <CiIntegrationCard analysisId={result.analysisId} score={healthScore}
        fileStem={`doctor-dev-${safeFileName(meta.name)}-${new Date().toISOString().split('T')[0]}`} />

      <AgentCard />

      {priorityFindings.length > 0 && (
        <section>
          <SectionHeading Icon={Siren} title="Prioritised findings" count={priorityFindings.length} tone="bg-crit" />
          <div className="space-y-3">
            {priorityFindings.map((f) => (
              <div key={f.id} className="nb-card p-4">
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className={severityBadgeClass(f.level)}>{f.level}</span>
                  <h4 className="text-base font-extrabold"><InlineCode text={f.title} /></h4>
                </div>
                <p className="text-sm leading-relaxed"><InlineCode text={f.description} /></p>
                <p className="flex items-start gap-2 mt-2 text-sm font-bold"><ArrowRight className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={3} /><InlineCode text={f.recommendation} /></p>
                <p className="text-xs text-muted mt-1.5">Impact: {f.estimatedImpact}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[
          { title: 'TestPilot findings', Icon: FlaskConical, tone: 'bg-pilot', rows: testGaps.slice(0, 10).map((g) => ({ id: g.id, sev: g.severity, title: g.title, sub: g.filePath })), total: testGaps.length },
          { title: 'ConfigDoctor findings', Icon: Settings2, tone: 'bg-info', rows: issues.slice(0, 10).map((i) => ({ id: i.id, sev: i.severity, title: i.title, sub: i.filePath ?? i.recommendedFix })), total: issues.length },
        ].map(({ title, Icon, tone, rows, total }) => (
          <section key={title}>
            <SectionHeading Icon={Icon} title={title} count={total} tone={tone} />
            <div className="nb-card divide-y-2 divide-ink/10">
              {rows.length === 0 ? <p className="p-4 text-sm font-bold">Nothing found.</p> : rows.map((r) => (
                <div key={r.id} className="flex items-start gap-3 px-4 py-2.5">
                  <span className={`${severityBadgeClass(r.sev)} mt-0.5`}>{r.sev}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold leading-snug"><InlineCode text={r.title} /></p>
                    <p className="text-xs font-mono text-muted truncate mt-0.5">{r.sub}</p>
                  </div>
                </div>
              ))}
              {total > rows.length && <p className="px-4 py-2 text-xs font-bold text-muted">+{total - rows.length} more in the full Markdown or JSON report</p>}
            </div>
          </section>
        ))}
      </div>

      <section className="nb-card flex flex-col sm:flex-row items-center gap-8 p-8">
        <GradeStamp grade={healthScore.grade} size="xl" />
        <div>
          <p className="nb-label">Final grade</p>
          <p className="text-5xl font-black tracking-tightest tabular mt-1">{healthScore.overall}<span className="text-2xl text-muted">/100</span></p>
          <p className="text-sm mt-2 max-w-[48ch]">Every point is explained under “Why this score” on the Overview, and every finding links to its evidence.</p>
        </div>
      </section>
    </div>
  );
}
