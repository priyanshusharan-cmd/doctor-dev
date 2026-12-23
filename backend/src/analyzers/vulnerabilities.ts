import path from 'node:path';
import { repoGlob } from '../utils/repoFiles';
import { parse as parseYaml } from 'yaml';
import { parseJsonSafe, readFileSafe } from '../utils/security';
import { issue } from './issue';
import type { ConfigIssue, IssueSeverity, VulnerabilityReport, VulnerablePackage } from '../types';

// Known vulnerabilities, after osv-scanner: exact versions from lockfiles are matched
// against the OSV database (osv.dev), which aggregates GitHub, PyPI, RustSec and Go advisories.
// Only package names and versions leave the machine, and only when the scan is requested.

const OSV = 'https://api.osv.dev/v1';
const BATCH = 500;
const MAX_DETAILS = 60;
const TIMEOUT_MS = 15_000;
const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/vendor/**', '**/{fixtures,__fixtures__,test,tests,examples}/**'];

export interface LockedPackage {
  name: string;
  version: string;
  ecosystem: 'npm' | 'PyPI' | 'crates.io' | 'Go';
  direct: boolean;
  /** Installed only for development (npm lockfiles mark these) */
  dev?: boolean;
}

type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

// ─── Lockfile parsing ─────────────────────────────────────────────────────────

/** package-lock.json / npm-shrinkwrap.json, lockfile versions 1–3. */
export function parseNpmLock(text: string, directNames: Set<string>): LockedPackage[] {
  const lock = parseJsonSafe<{ packages?: Record<string, { version?: string; link?: boolean; dev?: boolean; devOptional?: boolean }>; dependencies?: Record<string, unknown> }>(text);
  if (!lock) return [];
  const out: LockedPackage[] = [];
  if (lock.packages) {
    for (const [key, info] of Object.entries(lock.packages)) {
      const at = key.lastIndexOf('node_modules/');
      if (at < 0 || !info?.version || info.link) continue;
      const name = key.slice(at + 'node_modules/'.length);
      out.push({ name, version: info.version, ecosystem: 'npm', direct: directNames.has(name) && !key.slice(0, at).includes('node_modules/'), dev: info.dev === true || info.devOptional === true });
    }
    return out;
  }
  const walk = (deps: Record<string, unknown> | undefined, depth: number): void => {
    for (const [name, raw] of Object.entries(deps ?? {})) {
      const info = raw as { version?: string; dev?: boolean; dependencies?: Record<string, unknown> };
      if (info?.version && !info.version.startsWith('file:')) out.push({ name, version: info.version, ecosystem: 'npm', direct: depth === 0 && directNames.has(name), dev: info.dev === true });
      walk(info?.dependencies, depth + 1);
    }
  };
  walk(lock.dependencies, 0);
  return out;
}

/** yarn.lock, classic (`version "1.2.3"`) and Berry (`version: 1.2.3`). */
export function parseYarnLock(text: string, directNames: Set<string>): LockedPackage[] {
  const out: LockedPackage[] = [];
  let names: string[] = [];
  for (const line of text.split('\n')) {
    if (line && !line.startsWith(' ') && !line.startsWith('#') && line.endsWith(':')) {
      names = line.slice(0, -1).split(',').map((d) => d.trim().replace(/^"|"$/g, ''))
        .map((d) => d.slice(0, d.lastIndexOf('@') > 0 ? d.lastIndexOf('@') : d.length));
      continue;
    }
    const v = line.match(/^\s+version:?\s+"?([^"\s]+)"?/);
    if (v && names[0] && !names[0].startsWith('__metadata')) {
      out.push({ name: names[0], version: v[1], ecosystem: 'npm', direct: directNames.has(names[0]) });
      names = [];
    }
  }
  return out;
}

/** pnpm-lock.yaml: `packages:` keys such as `/lodash@4.17.21`, `lodash@4.17.21`, or `/lodash/4.17.21`. */
export function parsePnpmLock(text: string, directNames: Set<string>): LockedPackage[] {
  let doc: { packages?: Record<string, unknown> };
  try { doc = (parseYaml(text) ?? {}) as { packages?: Record<string, unknown> }; } catch { return []; }
  const out: LockedPackage[] = [];
  for (const key of Object.keys(doc.packages ?? {})) {
    const clean = key.replace(/^\//, '').replace(/[(_].*$/, '');
    const at = clean.lastIndexOf('@');
    const [name, version] = at > 0 ? [clean.slice(0, at), clean.slice(at + 1)] : [clean.slice(0, clean.lastIndexOf('/')), clean.slice(clean.lastIndexOf('/') + 1)];
    if (name && /^\d/.test(version)) out.push({ name, version, ecosystem: 'npm', direct: directNames.has(name) });
  }
  return out;
}

/** Pinned requirements (`name==1.2.3`), the only Python form with an exact version. */
export function parseRequirements(text: string): LockedPackage[] {
  return text.split('\n')
    .map((l) => l.replace(/#.*/, '').trim().match(/^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*==\s*([A-Za-z0-9_.+!-]+)/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ name: m[1], version: m[2], ecosystem: 'PyPI' as const, direct: true }));
}

/** Cargo.lock `[[package]]` entries. */
export function parseCargoLock(text: string): LockedPackage[] {
  return [...text.matchAll(/\[\[package\]\]\s*\nname\s*=\s*"([^"]+)"\s*\nversion\s*=\s*"([^"]+)"/g)]
    .map((m) => ({ name: m[1], version: m[2], ecosystem: 'crates.io' as const, direct: false }));
}

/** go.sum module versions (one per module, ignoring the `/go.mod` hash lines). */
export function parseGoSum(text: string): LockedPackage[] {
  return [...text.matchAll(/^(\S+)\s+(v[^\s/]+)\s+h1:/gm)]
    .map((m) => ({ name: m[1], version: m[2].replace(/\+incompatible$/, ''), ecosystem: 'Go' as const, direct: false }));
}

/** Every exactly-versioned package the repository's lockfiles pin, deduplicated. */
export async function collectLockedPackages(repoPath: string): Promise<{ packages: LockedPackage[]; lockfiles: string[] }> {
  const lockfiles = (await repoGlob(['**/package-lock.json', '**/npm-shrinkwrap.json', '**/yarn.lock', '**/pnpm-lock.yaml', '**/requirements*.txt', '**/Cargo.lock', '**/go.sum'],
    { cwd: repoPath, ignore: IGNORE, deep: 5, suppressErrors: true })).sort();
  const seen = new Map<string, LockedPackage>();
  for (const rel of lockfiles) {
    const text = readFileSafe(path.join(repoPath, rel), 30_000_000) ?? '';
    const manifest = parseJsonSafe<Record<string, Record<string, string> | undefined>>(readFileSafe(path.join(repoPath, path.dirname(rel), 'package.json')) ?? '');
    const direct = new Set(['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap((k) => Object.keys(manifest?.[k] ?? {})));
    const base = path.basename(rel);
    const found = base === 'yarn.lock' ? parseYarnLock(text, direct)
      : base === 'pnpm-lock.yaml' ? parsePnpmLock(text, direct)
      : base.startsWith('requirements') ? parseRequirements(text)
      : base === 'Cargo.lock' ? parseCargoLock(text)
      : base === 'go.sum' ? parseGoSum(text)
      : parseNpmLock(text, direct);
    for (const p of found) {
      const key = `${p.ecosystem}|${p.name}|${p.version}`;
      const prev = seen.get(key);
      // Production use anywhere wins over development-only use elsewhere
      seen.set(key, prev ? { ...prev, direct: prev.direct || p.direct, dev: Boolean(prev.dev && p.dev) } : p);
    }
  }
  return { packages: [...seen.values()], lockfiles };
}

// ─── OSV queries ──────────────────────────────────────────────────────────────

interface OsvVuln {
  id: string;
  summary?: string;
  aliases?: string[];
  database_specific?: { severity?: string };
  affected?: Array<{ package?: { name?: string; ecosystem?: string }; ranges?: Array<{ events?: Array<{ fixed?: string }> }> }>;
}

const SEVERITY: Record<string, IssueSeverity> = { CRITICAL: 'critical', HIGH: 'high', MODERATE: 'medium', MEDIUM: 'medium', LOW: 'low' };
const RANK: Record<IssueSeverity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

async function postJson(fetchImpl: Fetch, url: string, body: unknown): Promise<unknown> {
  const res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`osv.dev answered HTTP ${res.status}`);
  return res.json();
}

/** The fixed version closest to the installed one: same major when the advisory has one. */
function fixedVersion(vuln: OsvVuln, pkg: LockedPackage): string | undefined {
  const fixes = (vuln.affected ?? [])
    .filter((a) => a.package?.name === pkg.name)
    .flatMap((a) => (a.ranges ?? []).flatMap((r) => (r.events ?? []).map((e) => e.fixed).filter((f): f is string => Boolean(f))));
  const major = pkg.version.replace(/^v/, '').split('.')[0];
  return fixes.find((f) => f.replace(/^v/, '').split('.')[0] === major) ?? fixes[0];
}

/** Match locked packages against osv.dev. Network failures are reported, never thrown. */
export async function scanVulnerabilities(repoPath: string, fetchImpl: Fetch = fetch as unknown as Fetch): Promise<{ report: VulnerabilityReport; issues: ConfigIssue[] }> {
  const { packages, lockfiles } = await collectLockedPackages(repoPath);
  const report: VulnerabilityReport = { checked: true, source: 'osv.dev', lockfiles, packagesScanned: packages.length, vulnerable: [] };
  if (packages.length === 0) return { report, issues: [] };

  try {
    const hits = new Map<LockedPackage, string[]>();
    for (let i = 0; i < packages.length; i += BATCH) {
      const chunk = packages.slice(i, i + BATCH);
      const res = await postJson(fetchImpl, `${OSV}/querybatch`, {
        queries: chunk.map((p) => ({ package: { name: p.name, ecosystem: p.ecosystem }, version: p.version })),
      }) as { results?: Array<{ vulns?: Array<{ id: string }> }> };
      (res.results ?? []).forEach((r, j) => { if (r.vulns?.length) hits.set(chunk[j], r.vulns.map((v) => v.id)); });
    }

    const ids = [...new Set([...hits.values()].flat())].slice(0, MAX_DETAILS);
    const details = new Map<string, OsvVuln>();
    for (let i = 0; i < ids.length; i += 8) {
      await Promise.all(ids.slice(i, i + 8).map(async (id) => {
        const res = await fetchImpl(`${OSV}/vulns/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.ok) details.set(id, await res.json() as OsvVuln);
      }));
    }

    for (const [pkg, vulnIds] of hits) {
      const vulns = vulnIds.map((id) => details.get(id) ?? { id });
      const severity = vulns.map((v) => SEVERITY[(v.database_specific?.severity ?? '').toUpperCase()] ?? 'medium')
        .reduce<IssueSeverity>((a, b) => (RANK[b] > RANK[a] ? b : a), 'low');
      report.vulnerable.push({
        name: pkg.name, version: pkg.version, ecosystem: pkg.ecosystem, direct: pkg.direct, dev: Boolean(pkg.dev), severity,
        ids: vulns.map((v) => v.aliases?.find((a) => a.startsWith('CVE-')) ? `${v.id} (${v.aliases.find((a) => a.startsWith('CVE-'))})` : v.id),
        summaries: vulns.map((v) => v.summary).filter((s): s is string => Boolean(s)).slice(0, 3),
        fixedIn: vulns.map((v) => fixedVersion(v, pkg)).find(Boolean),
      });
    }
    report.vulnerable.sort((a, b) => RANK[b.severity] - RANK[a.severity] || Number(b.direct) - Number(a.direct) || b.ids.length - a.ids.length);
  } catch (err: unknown) {
    report.error = err instanceof Error ? err.message : String(err);
  }
  return { report, issues: vulnerabilityIssues(report) };
}

const MAX_ISSUES = 10;
const DEV_SEVERITY: Record<IssueSeverity, IssueSeverity> = { critical: 'high', high: 'medium', medium: 'low', low: 'low', info: 'info' };

function installCommand(p: VulnerablePackage): string | undefined {
  if (!p.fixedIn) return undefined;
  if (p.ecosystem === 'npm') return p.direct ? `npm install ${p.name}@${p.fixedIn}` : `npm update ${p.name}   # or pin it with "overrides": { "${p.name}": "${p.fixedIn}" }`;
  if (p.ecosystem === 'PyPI') return `pip install "${p.name}>=${p.fixedIn}"`;
  if (p.ecosystem === 'crates.io') return `cargo update -p ${p.name} --precise ${p.fixedIn}`;
  return `go get ${p.name}@${p.fixedIn}`;
}

function vulnerabilityIssues(report: VulnerabilityReport): ConfigIssue[] {
  const issues: ConfigIssue[] = report.vulnerable.slice(0, MAX_ISSUES).map((p) => {
    const cmd = installCommand(p);
    // Development-only packages never ship to users: one level lower, like `npm audit --omit=dev`
    return issue(
      p.dev ? DEV_SEVERITY[p.severity] : p.severity, p.dev ? 0.6 : p.direct ? 0.95 : 0.85, 'security',
      `\`${p.name}@${p.version}\` has ${p.ids.length} known vulnerabilit${p.ids.length === 1 ? 'y' : 'ies'}`,
      `${p.direct ? 'A direct' : 'A transitive'} ${p.dev ? 'development-only ' : ''}${p.ecosystem} dependency is pinned to a version with published advisories${p.summaries.length ? `: ${p.summaries.join('; ')}` : ''}.`,
      p.fixedIn ? `Upgrade \`${p.name}\` to ${p.fixedIn} or later.` : `No fixed version is published yet; review the advisories and limit exposure to \`${p.name}\`.`,
      { evidence: p.ids.slice(0, 8), fix: cmd ? { label: 'Upgrade', language: 'bash', content: cmd } : undefined,
        whyDoctorDevBelievesThis: 'The exact version in the lockfile matched advisories in the OSV database (osv.dev).' },
    );
  });
  if (report.vulnerable.length > MAX_ISSUES) {
    const rest = report.vulnerable.slice(MAX_ISSUES);
    issues.push(issue('medium', 0.85, 'security', `${rest.length} more vulnerable package(s)`,
      `Also affected: ${rest.slice(0, 12).map((p) => `\`${p.name}@${p.version}\``).join(', ')}.`,
      'Run your package manager\'s audit fix, then re-scan.', { evidence: rest.slice(0, 12).map((p) => `${p.name}@${p.version}: ${p.ids[0]}`) }));
  }
  return issues;
}
