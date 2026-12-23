import { FolderOpen, Play, FlaskConical, Loader2, AlertTriangle, Github, Sparkles, ShieldAlert, TerminalSquare } from 'lucide-react';
import { useState, useCallback, useId } from 'react';
import { HOSTED } from '../api/client';

export interface AnalyzeOptions {
  runTests: boolean;
  generateTests: boolean;
  checkVulnerabilities: boolean;
}

interface Props {
  onAnalyze: (repoPath: string, opts: AnalyzeOptions) => void;
  onDemo: () => void;
  isLoading: boolean;
  error: string | null;
  /** Shrinks to a single row once a report is on screen */
  compact?: boolean;
}

/** Detect GitHub URLs or shorthand (user/repo) */
function detectInputType(value: string): 'github' | 'local' | 'empty' {
  const v = value.trim();
  if (!v) return 'empty';
  if (/^https?:\/\/github\.com\//i.test(v) || /^git@github\.com:/i.test(v) || /^[a-zA-Z0-9-]+\/[\w.-]+$/.test(v)) return 'github';
  return 'local';
}

const EXAMPLES = ['expressjs/express', 'koajs/koa', 'https://github.com/fastify/fastify'];

function Switch({ checked, onChange, disabled, label, hint, Icon }: {
  checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string; hint: string; Icon: typeof Play;
}) {
  const id = useId();
  return (
    <div className={`flex items-start gap-2.5 ${disabled ? 'opacity-50' : ''}`}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-hint`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 w-10 h-6 shrink-0 border-2 border-ink transition-colors duration-100 disabled:cursor-not-allowed ${checked ? 'bg-ok' : 'bg-card'}`}
      >
        <span aria-hidden="true" className={`absolute top-0.5 w-4 h-4 bg-ink transition-[left] duration-100 ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
      <span className="leading-tight">
        <label htmlFor={id} className={`flex items-center gap-1.5 text-sm font-extrabold text-ink ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
          <Icon className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden="true" />{label}
        </label>
        <span id={`${id}-hint`} className="block text-xs text-muted mt-0.5">{hint}</span>
      </span>
    </div>
  );
}

export default function RepoSelector({ onAnalyze, onDemo, isLoading, error, compact = false }: Props) {
  const [repoPath, setRepoPath] = useState('');
  const [runTests, setRunTests] = useState(false);
  const [generateTests, setGenerateTests] = useState(true);
  const [checkVulnerabilities, setCheckVulnerabilities] = useState(false);

  const isGitHub = detectInputType(repoPath) === 'github';

  const handleSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    if (!repoPath.trim()) return;
    onAnalyze(repoPath.trim(), { runTests: isGitHub ? false : runTests, generateTests, checkVulnerabilities });
  }, [repoPath, runTests, generateTests, checkVulnerabilities, onAnalyze, isGitHub]);

  return (
    <section className="nb-card no-print" aria-label="Analyze a repository">
      <form onSubmit={handleSubmit} className={compact ? 'p-3 sm:p-4' : 'p-4 sm:p-6'}>
        {!compact && (
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-ink leading-none">Check a repository</h2>
              <p className="text-sm text-muted mt-2">{HOSTED ? 'A public GitHub repo, as a URL or owner/name. Analysis is read-only. For private code, run Doctor Dev on your own computer.' : 'A public GitHub repo (URL or owner/name) or a folder on this machine. Analysis is read-only.'}</p>
            </div>
            <button type="button" onClick={onDemo} disabled={isLoading} className="nb-btn nb-btn-sm bg-pilot">
              <FlaskConical className="w-3.5 h-3.5" strokeWidth={2.5} /> Try the demo repo
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink pointer-events-none">
              {isGitHub ? <Github className="w-5 h-5" strokeWidth={2.5} /> : <FolderOpen className="w-5 h-5" strokeWidth={2.5} />}
            </span>
            <label htmlFor="repo-path-input" className="sr-only">Repository URL or path</label>
            <input
              id="repo-path-input"
              type="text"
              value={repoPath}
              onChange={(e) => setRepoPath(e.target.value)}
              placeholder={HOSTED ? 'expressjs/express' : 'expressjs/express  or  /path/to/your/project'}
              disabled={isLoading}
              autoComplete="off"
              spellCheck={false}
              className="nb-input pl-11 py-3 text-base font-mono"
            />
          </div>
          <button id="analyze-btn" type="submit" disabled={isLoading || !repoPath.trim()} className="nb-btn-primary text-base px-6">
            {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5 fill-ink" strokeWidth={2.5} />}
            {isLoading ? (isGitHub ? 'Cloning…' : 'Analyzing…') : 'Analyze'}
          </button>
        </div>

        {!compact && (
          <>
            <div className="flex flex-wrap items-center gap-2 mt-3 text-xs">
              <span className="font-bold text-muted">Try:</span>
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" onClick={() => setRepoPath(ex)} className="nb-mono-chip hover:bg-med transition-colors duration-100">{ex}</button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5 pt-5 border-t-3 border-ink">
              <Switch checked={generateTests} onChange={setGenerateTests} disabled={isLoading} Icon={Sparkles}
                label="Test skeletons" hint="Starter tests for the riskiest gaps" />
              <Switch checked={runTests && !isGitHub} onChange={setRunTests} disabled={isLoading || isGitHub || HOSTED} Icon={TerminalSquare}
                label="Run the test suite" hint={HOSTED ? 'Only when you run Doctor Dev yourself' : isGitHub ? 'Local folders only' : 'Runs the detected test script'} />
              <Switch checked={checkVulnerabilities} onChange={setCheckVulnerabilities} disabled={isLoading} Icon={ShieldAlert}
                label="Known vulnerabilities" hint="Sends package names and versions to osv.dev" />
            </div>
          </>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-3 mt-4 p-3 bg-crit border-3 border-ink shadow-nb-sm">
            <AlertTriangle className="w-5 h-5 shrink-0 text-ink" strokeWidth={2.5} />
            <span className="text-sm font-bold text-ink leading-relaxed">{error}</span>
          </div>
        )}
      </form>
    </section>
  );
}
