import { useState } from 'react';
import { Download, GitPullRequest, Loader2 } from 'lucide-react';
import { CopyButton } from './ui';
import { api } from '../api/client';
import type { HealthScore } from '../types';

const WORKFLOW = `name: Doctor Dev
on: [push, pull_request]

permissions:
  contents: read
  security-events: write   # upload findings to code scanning

jobs:
  health:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0     # full history for change hotspots
      - uses: priyanshusharan-cmd/doctor-dev@main   # pin to a commit SHA once adopted
        with:
          fail-on: high
          changed-only: true       # on a pull request, judge only the files it touches
          vulnerabilities: true    # match lockfiles against osv.dev
          sarif: doctor-dev.sarif
      - uses: github/codeql-action/upload-sarif@v3
        if: always()
        with:
          sarif_file: doctor-dev.sarif`;

type Format = 'sarif' | 'badge.svg';

/** Exports that make Doctor Dev part of a team's pipeline: SARIF, a README badge, and a workflow. */
export default function CiIntegrationCard({ analysisId, score, fileStem }: { analysisId: string; score: HealthScore; fileStem: string }) {
  const [busy, setBusy] = useState<Format | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download(format: Format, fileName: string): Promise<void> {
    setBusy(format);
    setError(null);
    try {
      const res = await fetch(api.exportUrl(analysisId, format));
      if (!res.ok) throw new Error(res.status === 404 ? 'This analysis is no longer on the server. Run it again to export.' : `Export failed (HTTP ${res.status}).`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  }

  const badgeMarkdown = `![Doctor Dev: ${score.grade} · ${score.overall}](./doctor-dev-badge.svg)`;
  const Spinner = <Loader2 className="w-3.5 h-3.5 animate-spin" />;

  return (
    <section className="nb-card">
      <div className="nb-band bg-act">
        <GitPullRequest className="w-5 h-5" strokeWidth={2.5} />
        <div>
          <h3 className="text-lg font-black text-ink leading-tight">Run it on every pull request</h3>
          <p className="text-xs font-bold text-ink/80">Judge a pull request by the files it changes, annotate the diff, and track findings in code scanning.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5">
        <div className="lg:col-span-2 p-4 space-y-5 border-b-3 lg:border-b-0 lg:border-r-3 border-ink">
          <div>
            <p className="text-sm font-extrabold text-ink">Code scanning</p>
            <p className="text-xs text-muted mb-2.5">SARIF 2.1.0: every finding as a GitHub alert with its file and line.</p>
            <button onClick={() => void download('sarif', `${fileStem}.sarif`)} disabled={busy !== null} className="nb-btn nb-btn-sm">
              {busy === 'sarif' ? Spinner : <Download className="w-3.5 h-3.5" strokeWidth={2.5} />} Download SARIF
            </button>
          </div>

          <div>
            <p className="text-sm font-extrabold text-ink">README badge</p>
            <div className="flex items-center gap-3 my-2.5">
              <img src={api.exportUrl(analysisId, 'badge.svg')} alt={`Doctor Dev ${score.grade} · ${score.overall}`} height={20} className="h-5" />
              <button onClick={() => void download('badge.svg', 'doctor-dev-badge.svg')} disabled={busy !== null} className="nb-btn nb-btn-sm">
                {busy === 'badge.svg' ? Spinner : <Download className="w-3.5 h-3.5" strokeWidth={2.5} />} SVG
              </button>
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 truncate text-[12px] font-mono text-ink bg-paper border-2 border-ink px-2 py-1">{badgeMarkdown}</code>
              <CopyButton text={badgeMarkdown} label="Copy badge Markdown" />
            </div>
          </div>

          {error && <p role="alert" className="text-sm font-bold bg-crit border-2 border-ink px-2.5 py-1.5">{error}</p>}
        </div>

        <div className="lg:col-span-3 min-w-0 p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-sm font-extrabold text-ink">GitHub Actions <span className="font-mono font-medium text-muted text-xs">.github/workflows/doctor-dev.yml</span></p>
            <CopyButton text={WORKFLOW} label="Copy workflow" />
          </div>
          <pre className="nb-code max-h-80 border-2 border-ink">{WORKFLOW}</pre>
        </div>
      </div>
    </section>
  );
}
