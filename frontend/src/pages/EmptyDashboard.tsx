import { FlaskConical, Settings2, Flame, Boxes, Link2, Bug, Users, Terminal } from 'lucide-react';
import { GradeStamp } from '../components/HealthScoreCard';
import { CopyButton } from '../components/ui';

const ENGINES: Array<{ name: string; fill: string; Icon: typeof Flame; checks: Array<{ Icon: typeof Flame; name: string; what: string }> }> = [
  {
    name: 'TestPilot', fill: 'bg-pilot', Icon: FlaskConical, checks: [
      { Icon: FlaskConical, name: 'Test evidence', what: 'Traces every test to the code it really loads, in JavaScript, TypeScript, Python, PHP, Ruby, Go, Java, Kotlin, and Rust, then lists the files and API routes nothing tests.' },
      { Icon: Flame, name: 'Release risk', what: 'Ranks untested files by how often they change and how complex they are, from git history.' },
      { Icon: Users, name: 'Team & history', what: 'Bus factor, files only one person knows, and files that keep changing together without importing each other.' },
    ],
  },
  {
    name: 'ConfigDoctor', fill: 'bg-info', Icon: Settings2, checks: [
      { Icon: Settings2, name: 'Configuration drift', what: 'Cross-checks env vars, Docker, Compose, CI, ports, runtime versions, and every command in the docs against the code.' },
      { Icon: Boxes, name: 'Dependencies', what: 'JavaScript and Python imports nobody declared, development packages in runtime code, unused ones, and lockfiles that will break npm ci.' },
      { Icon: Link2, name: 'CI supply chain', what: 'Script injection, untrusted pull request checkouts, unpinned actions, and over-broad tokens in GitHub Actions.' },
      { Icon: Bug, name: 'Vulnerabilities', what: 'Optional: matches exact lockfile versions against the OSV database (osv.dev).' },
    ],
  },
];

const SAMPLE = [
  { sev: 'nb-badge-critical', label: 'critical', text: 'POST /api/auth/change-password is never called by a test' },
  { sev: 'nb-badge-high', label: 'high', text: 'The Docker build runs tsc after skipping devDependencies' },
  { sev: 'nb-badge-medium', label: 'medium', text: 'The README documents npm run test:unit, which does not exist' },
];

const CLI = 'npm run scan -- expressjs/express --fail-under 75 --sarif doctor-dev.sarif';

export default function EmptyDashboard() {
  return (
    <div className="space-y-8 nb-rise">
      <section className="grid lg:grid-cols-[1.25fr_1fr] gap-6 items-stretch">
        <div className="nb-card p-6 sm:p-8 flex flex-col justify-center">
          <h1 className="font-black text-ink tracking-tightest leading-[0.92] text-[clamp(2.4rem,5.5vw,4.5rem)]">
            Find what will break before your users do.
          </h1>
          <p className="text-lg text-ink mt-5 max-w-[60ch] leading-relaxed">
            Doctor Dev reads a repository the way a careful reviewer would: what the tests actually reach, which config disagrees with the code,
            which dependencies only work by accident, and which busy files have no safety net. Every finding comes with its evidence and a fix.
          </p>
        </div>

        <figure className="nb-card bg-card flex flex-col" aria-label="Example report">
          <div className="nb-band bg-med justify-between">
            <span className="nb-label">Example report</span>
            <span className="text-xs font-bold">rideshare-api · demo data</span>
          </div>
          <div className="p-6 flex items-center gap-6">
            <GradeStamp grade="F" />
            <div>
              <p className="text-5xl font-black tabular tracking-tightest leading-none">53</p>
              <p className="text-sm font-bold text-muted mt-1">out of 100</p>
            </div>
          </div>
          <ul className="mt-auto border-t-3 border-ink divide-y-2 divide-ink/10">
            {SAMPLE.map((s) => (
              <li key={s.text} className="flex items-start gap-2.5 px-4 py-2.5 text-sm">
                <span className={`${s.sev} mt-0.5`}>{s.label}</span>
                <span className="text-ink leading-snug">{s.text}</span>
              </li>
            ))}
          </ul>
        </figure>
      </section>

      <section aria-labelledby="checks-title">
        <h2 id="checks-title" className="text-2xl font-black tracking-tight mb-3">What gets checked</h2>
        <div className="grid lg:grid-cols-2 gap-6">
          {ENGINES.map(({ name, fill, Icon, checks }) => (
            <div key={name} className="nb-card">
              <div className={`nb-band ${fill}`}><Icon className="w-5 h-5" strokeWidth={2.5} /><span className="text-lg font-black">{name}</span></div>
              <ul className="divide-y-2 divide-ink/10">
                {checks.map((c) => (
                  <li key={c.name} className="flex gap-3 px-4 py-3">
                    <c.Icon className="w-5 h-5 mt-0.5 shrink-0" strokeWidth={2.5} />
                    <div>
                      <p className="font-extrabold text-ink">{c.name}</p>
                      <p className="text-sm text-ink/85 leading-relaxed mt-0.5">{c.what}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="nb-card" aria-labelledby="cli-title">
        <div className="nb-band bg-ink text-card justify-between">
          <span id="cli-title" className="flex items-center gap-2 font-extrabold"><Terminal className="w-4 h-4" strokeWidth={2.5} />Same checks in the terminal and CI</span>
          <CopyButton text={CLI} label="Copy command" />
        </div>
        <pre className="nb-code">{`$ ${CLI}`}</pre>
      </section>
    </div>
  );
}
