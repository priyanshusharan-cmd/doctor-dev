import path from 'node:path';
import { repoGlob } from '../utils/repoFiles';
import { parseJsonSafe, readFileSafe } from '../utils/security';
import { issue } from './issue';
import type { ConfigIssue } from '../types';

// One project, many places that name its runtime: engines, .nvmrc, the Docker base image,
// the README. Each is valid alone; together they decide whether the code that passed on a
// laptop is running on the same version in production.

type Runtime = 'node' | 'python';
interface Declared { runtime: Runtime; version: string; file: string; line?: number; where: string }

const LABEL: Record<Runtime, string> = { node: 'Node.js', python: 'Python' };
const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/vendor/**', '**/{fixtures,__fixtures__,examples,test,tests,__tests__}/**'];

/** End of life of each release line (nodejs/release schedule, devguide.python.org/versions). */
const END_OF_LIFE: Record<Runtime, Record<string, string>> = {
  node: { 10: '2021-04-30', 12: '2022-04-30', 14: '2023-04-30', 16: '2023-09-11', 17: '2022-06-01', 18: '2025-04-30', 19: '2023-06-01', 20: '2026-04-30', 21: '2024-06-01', 22: '2027-04-30', 23: '2025-06-01', 24: '2028-04-30' },
  python: { '2.7': '2020-01-01', '3.6': '2021-12-23', '3.7': '2023-06-27', '3.8': '2024-10-07', '3.9': '2025-10-31', '3.10': '2026-10-31', '3.11': '2027-10-31', '3.12': '2028-10-31', '3.13': '2029-10-31' },
};

/** Release line of a version: Node counts majors, Python counts minors. */
function releaseLine(runtime: Runtime, version: string): string | null {
  const m = version.match(/(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  if (runtime === 'node') return m[1];
  return m[2] === undefined ? null : `${m[1]}.${m[2]}`;
}

const rank = (line: string): number => { const [a, b = '0'] = line.split('.'); return parseInt(a, 10) * 1_000 + parseInt(b, 10); };

/** Whether a release line can satisfy a range such as `>=18`, `^20 || ^22`, or `>=3.10,<3.13`. */
export function lineSatisfies(runtime: Runtime, range: string, line: string): boolean {
  const have = rank(line);
  return range.split('||').some((alternative) => {
    const parts = alternative.trim().split(/\s*,\s*|\s+(?=[<>=^~!])/).filter(Boolean);
    return parts.every((part) => {
      const m = part.trim().match(/^(>=|<=|>|<|\^|~=?|={1,3}|!=)?\s*v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?/);
      if (!m) return true; // `*`, `lts/*`, or syntax not understood
      const minor = m[3] && /^\d+$/.test(m[3]) ? m[3] : '0';
      const want = rank(runtime === 'node' ? m[2] : `${m[2]}.${minor}`);
      switch (m[1]) {
        case '>=': return have >= want;
        case '>': return have >= want; // `>18.0.0` still admits later 18.x releases
        case '<=': return have <= want;
        case '<': return have < want || (runtime === 'node' && have === want && minor !== '0');
        case '!=': return true;
        case '^': case '~=': return runtime === 'node' ? have === want : have >= want && Math.floor(have / 1_000) === Math.floor(want / 1_000);
        default: return have === want || (runtime === 'python' && m[3] === undefined && Math.floor(have / 1_000) === parseInt(m[2], 10));
      }
    });
  });
}

const lineOf = (text: string, index: number): number => text.slice(0, index).split('\n').length;

/** Base images of a Dockerfile's final stage and the stages it builds on, with ARG defaults filled in. */
function dockerRuntimes(file: string, text: string): Declared[] {
  const args = new Map([...text.matchAll(/^[ \t]*ARG\s+(\w+)\s*=\s*["']?([^\s"']+)/gim)].map((m) => [m[1], m[2]]));
  return [...text.matchAll(/^[ \t]*FROM\s+(?:--platform=\S+\s+)?(\S+)/gim)].flatMap((m): Declared[] => {
    const image = m[1].replace(/\$\{?(\w+)(?::-([^}]*))?\}?/g, (_all, name: string, fallback?: string) => args.get(name) ?? fallback ?? '');
    const hit = image.match(/(?:^|\/)(node|python):v?(\d+(?:\.\d+)?)/);
    return hit ? [{ runtime: hit[1] as Runtime, version: hit[2], file, line: lineOf(text, m.index ?? 0) + (m[0].startsWith('\n') ? 1 : 0), where: `FROM ${image}` }] : [];
  });
}

/** Compare every place that names a runtime version with the range the project requires. */
export async function analyzeRuntimeVersions(repoPath: string, now = new Date()): Promise<ConfigIssue[]> {
  const read = (rel: string): string => readFileSafe(path.join(repoPath, rel), 500_000) ?? '';
  const files = await repoGlob(['package.json', 'pyproject.toml', '.nvmrc', '.node-version', '.python-version', '.tool-versions', '*.md', '**/Dockerfile*'],
    { cwd: repoPath, dot: true, deep: 4, ignore: IGNORE });

  const pkg = parseJsonSafe<{ engines?: { node?: unknown } }>(read('package.json'));
  const required: Partial<Record<Runtime, { range: string; source: string }>> = {};
  if (typeof pkg?.engines?.node === 'string') required.node = { range: pkg.engines.node, source: 'package.json engines' };
  const requiresPython = read('pyproject.toml').match(/^[ \t]*requires-python\s*=\s*["']([^"']+)["']/m)?.[1];
  if (requiresPython) required.python = { range: requiresPython, source: 'pyproject.toml requires-python' };

  const pinned: Declared[] = [];
  const deployed: Declared[] = [];
  for (const file of files) {
    const base = path.posix.basename(file);
    const text = read(file);
    if (/^Dockerfile/i.test(base)) deployed.push(...dockerRuntimes(file, text));
    else if (base === '.nvmrc' || base === '.node-version') pinned.push({ runtime: 'node', version: text.trim(), file, line: 1, where: text.trim().slice(0, 20) });
    else if (base === '.python-version') pinned.push({ runtime: 'python', version: text.trim().split('\n')[0], file, line: 1, where: text.trim().split('\n')[0].slice(0, 20) });
    else if (base === '.tool-versions') {
      for (const m of text.matchAll(/^(nodejs|node|python)\s+(\S+)/gm)) pinned.push({ runtime: m[1] === 'python' ? 'python' : 'node', version: m[2], file, line: lineOf(text, m.index ?? 0), where: m[0] });
    }
  }

  const issues: ConfigIssue[] = [];
  const reported = new Set<string>();
  for (const d of [...deployed, ...pinned]) {
    const line = releaseLine(d.runtime, d.version);
    const need = required[d.runtime];
    if (!line || !need || lineSatisfies(d.runtime, need.range, line) || reported.has(`${d.file}|${line}`)) continue;
    reported.add(`${d.file}|${line}`);
    const inDocker = deployed.includes(d);
    issues.push(issue(
      inDocker ? 'high' : 'medium', 0.9, 'runtime',
      `${d.file} uses ${LABEL[d.runtime]} ${line}, but the project requires ${need.range}`,
      inDocker
        ? `The image is built from \`${d.where}\`, while ${need.source} asks for \`${need.range}\`. The container runs the code on a version the project says it does not support.`
        : `\`${d.file}\` selects ${LABEL[d.runtime]} ${line} for every contributor, while ${need.source} asks for \`${need.range}\`.`,
      `Change \`${d.file}\` to a version that satisfies \`${need.range}\`, or relax the requirement if ${line} really is supported.`,
      { filePath: d.file, line: d.line, evidence: [`${d.file}: ${d.where}`, `${need.source}: ${need.range}`] },
    ));
  }

  const today = now.toISOString().slice(0, 10);
  const expired = deployed.filter((d) => {
    const end = END_OF_LIFE[d.runtime][releaseLine(d.runtime, d.version) ?? ''];
    return end !== undefined && end < today;
  });
  for (const file of new Set(expired.map((d) => d.file))) {
    const d = expired.find((e) => e.file === file)!;
    const line = releaseLine(d.runtime, d.version)!;
    issues.push(issue(
      'medium', 0.9, 'security',
      `${file} is built on ${LABEL[d.runtime]} ${line}, which is past end of life`,
      `${LABEL[d.runtime]} ${line} stopped receiving security fixes on ${END_OF_LIFE[d.runtime][line]}. Vulnerabilities found since then stay open in this image.`,
      `Move the base image to a supported ${LABEL[d.runtime]} release and rebuild.`,
      { filePath: file, line: d.line, evidence: [`${file}: ${d.where}`, `End of life: ${END_OF_LIFE[d.runtime][line]}`] },
    ));
  }

  // The README promises one minimum version, engines enforces another
  const readme = files.find((f) => /^readme\.md$/i.test(f));
  const promised = readme && read(readme).match(/\bnode(?:\.?js)?(?:\s+version)?[\s*_`:]{1,4}(?:>=\s*)?v?(\d{2})(?:\.\d+)*(?:\+|\s+(?:or|and)\s+(?:newer|later|above|higher|up))/i);
  if (readme && promised && required.node) {
    const minimum = required.node.range.match(/^\s*>=\s*v?(\d+)/)?.[1];
    if (minimum && minimum !== promised[1]) {
      issues.push(issue(
        'low', 0.75, 'documentation',
        `README asks for Node.js ${promised[1]}+, but package.json allows ${required.node.range}`,
        `Someone who follows package.json installs a version the README says is ${parseInt(promised[1], 10) > parseInt(minimum, 10) ? 'too old' : 'newer than needed'}, and npm will not warn them.`,
        `Set \`engines.node\` and the README to the same minimum.`,
        { filePath: readme, line: lineOf(read(readme), promised.index ?? 0), evidence: [`${readme}: "${promised[0].trim()}"`, `package.json engines.node: ${required.node.range}`] },
      ));
    }
  }
  return issues;
}
