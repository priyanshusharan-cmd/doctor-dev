import type { IssueSeverity } from '../types';

export type OutputFormat = 'pretty' | 'json' | 'markdown' | 'sarif';
export type FailLevel = Exclude<IssueSeverity, 'info'>;

export interface CliOptions {
  target: string;
  format: OutputFormat;
  json?: string;
  sarif?: string;
  markdown?: string;
  badge?: string;
  failUnder?: number;
  failOn?: FailLevel;
  /** Previous `--json` output to compare against */
  baseline?: string;
  /** Gates count only findings that are new since the baseline */
  newOnly: boolean;
  /** Review only what changed since this git revision */
  since?: string;
  vulns: boolean;
  maxItems: number;
  generateTests: boolean;
  quiet: boolean;
  color: boolean;
  help: boolean;
  version: boolean;
}

export const USAGE = `Usage: doctor-dev [path | github-url | owner/repo] [options]
       doctor-dev mcp     Serve scans to coding agents over the Model Context Protocol

Scan a repository for untested code, configuration drift, dependency problems,
and CI supply-chain risks. Analysis is read-only.

Output
  --format <pretty|json|markdown|sarif>  What to print to stdout (default: pretty)
  --json <file>         Write the full result as JSON
  --sarif <file>        Write SARIF 2.1.0 for GitHub code scanning
  --markdown <file>     Write a Markdown summary
  --badge <file>        Write a README badge (.svg image or .json shields.io endpoint)
  --max-items <n>       Findings listed per section in pretty output (default: 8)

Quality gates (exit code 1 when they fail)
  --fail-under <score>  Fail when the overall score is below <score> (0-100)
  --fail-on <level>     Fail on any finding at or above <critical|high|medium|low>
  --baseline <file>     Compare with an earlier --json result: new and fixed findings
  --new-only            With --baseline, --fail-on counts only new findings
  --since <git-ref>     Review what changed since a branch, tag, or commit, including
                        uncommitted work; --fail-on counts only findings in those files

Checks
  --vulns               Match lockfile versions against osv.dev (sends package
                        names and versions to the OSV API)

Other
  --generate-tests      Also generate test skeletons for the top gaps (JSON output)
  --quiet               No progress output
  --no-color            Disable colors (also honours NO_COLOR)
  -v, --version         Print the version
  -h, --help            Show this help

Defaults for these flags can live in .doctordev.json (ignore, disable,
failUnder, failOn, vulnerabilities).

Inside GitHub Actions, findings are also annotated on the changed files and a
summary is added to the job page.

Exit codes: 0 passed · 1 a quality gate failed · 2 the scan could not run`;

const FORMATS: OutputFormat[] = ['pretty', 'json', 'markdown', 'sarif'];
const LEVELS: FailLevel[] = ['critical', 'high', 'medium', 'low'];

/** Parse CLI arguments. Throws an Error with a user-facing message on bad input. */
export function parseArgs(argv: string[], env: NodeJS.ProcessEnv = process.env, isTty = false): CliOptions {
  const opts: CliOptions = {
    target: '.', format: 'pretty', maxItems: 8, generateTests: false, quiet: false, newOnly: false, vulns: false,
    color: isTty && !env.NO_COLOR && env.TERM !== 'dumb', help: false, version: false,
  };
  const positional: string[] = [];
  const value = (i: number, flag: string): string => {
    const v = argv[i + 1];
    if (v === undefined || (v.startsWith('-') && v !== '-')) throw new Error(`${flag} needs a value`);
    return v;
  };

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    const [flag, inline] = raw.startsWith('--') && raw.includes('=') ? [raw.slice(0, raw.indexOf('=')), raw.slice(raw.indexOf('=') + 1)] : [raw, undefined];
    const take = (): string => {
      if (inline !== undefined) return inline;
      const v = value(i, flag);
      i++;
      return v;
    };
    switch (flag) {
      case '-h': case '--help': opts.help = true; break;
      case '-v': case '--version': opts.version = true; break;
      case '--quiet': case '-q': opts.quiet = true; break;
      case '--no-color': opts.color = false; break;
      case '--color': opts.color = true; break;
      case '--generate-tests': opts.generateTests = true; break;
      case '--vulns': opts.vulns = true; break;
      case '--new-only': opts.newOnly = true; break;
      case '--baseline': opts.baseline = take(); break;
      case '--since': opts.since = take(); break;
      case '--json': opts.json = take(); break;
      case '--sarif': opts.sarif = take(); break;
      case '--markdown': opts.markdown = take(); break;
      case '--badge': {
        opts.badge = take();
        if (!/\.(svg|json)$/i.test(opts.badge)) throw new Error('--badge file must end in .svg or .json');
        break;
      }
      case '--format': {
        const f = take() as OutputFormat;
        if (!FORMATS.includes(f)) throw new Error(`--format must be one of ${FORMATS.join(', ')}`);
        opts.format = f;
        break;
      }
      case '--fail-under': {
        const n = Number(take());
        if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error('--fail-under must be a number from 0 to 100');
        opts.failUnder = n;
        break;
      }
      case '--fail-on': {
        const l = take() as FailLevel;
        if (!LEVELS.includes(l)) throw new Error(`--fail-on must be one of ${LEVELS.join(', ')}`);
        opts.failOn = l;
        break;
      }
      case '--max-items': {
        const n = parseInt(take(), 10);
        if (!Number.isInteger(n) || n < 1) throw new Error('--max-items must be a positive whole number');
        opts.maxItems = n;
        break;
      }
      default:
        if (flag.startsWith('-')) throw new Error(`Unknown option: ${flag}`);
        positional.push(raw);
    }
  }
  if (opts.newOnly && !opts.baseline) throw new Error('--new-only needs --baseline');
  if (positional.length > 1) throw new Error(`Expected one repository, got ${positional.length}: ${positional.join(' ')}`);
  if (positional[0]) opts.target = positional[0];
  return opts;
}
