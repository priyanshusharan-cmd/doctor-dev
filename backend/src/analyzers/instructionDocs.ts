import path from 'node:path';
import execa from 'execa';
import { repoGlob } from '../utils/repoFiles';
import { readFileSafe } from '../utils/security';
import { issue } from './issue';
import type { ConfigIssue } from '../types';

// AGENTS.md and files like it tell coding agents and new contributors where things are.
// People notice a wrong path and look around; an agent believes it, on every task. This
// check finds files and folders these documents name that no longer exist.

const DOC_GLOBS = ['**/*.md', '.github/copilot-instructions.md', '.github/instructions/*.md', '.cursor/rules/**/*.{md,mdc}', '.cursorrules', '.windsurfrules', '.clinerules'];
const IGNORE = ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**', '**/vendor/**', '**/{fixtures,__fixtures__,examples,templates,test,tests}/**'];
/** Upper-case documents that record history, policy, or plans rather than give instructions. */
const NOT_INSTRUCTIONS_RE = /^(?:README|CHANGE|HISTORY|LICEN[CS]E|NOTICE|SECURITY|CODE_OF_CONDUCT|AUTHORS|CONTRIBUTORS|MAINTAINERS|OWNERS|RELEAS|UPGRAD|MIGRAT|ROADMAP|TODO|BACKERS|SPONSORS|GOVERNANCE|SUPPORT|CITATION|ISSUE|PULL_REQUEST|PRIVACY|TERMS|NEWS|THIRD|CREDITS|SKILL|PLAN|SPEC|PROPOSAL|RFC|FAQ|DESIGN|REPORT|SUMMARY|NOTES)/;

/** A document whose reader is expected to act on it: AGENTS.md, CONTRIBUTING.md, editor rules. */
export function isInstructionDoc(file: string): boolean {
  if (/^\.(?:cursor\/rules|github\/instructions)\/|^\.github\/copilot-instructions\.md$|^\.(?:cursor|windsurf|cline)rules$/.test(file)) return true;
  const base = path.posix.basename(file);
  return /^[A-Z][A-Z_-]{3,}\.md$/.test(base) && !NOT_INSTRUCTIONS_RE.test(base);
}

/** Every instruction document, including the ones in package folders. */
export async function findInstructionDocs(repoPath: string): Promise<string[]> {
  const found = await repoGlob(DOC_GLOBS, { cwd: repoPath, dot: true, deep: 5, ignore: IGNORE });
  return [...new Set(found)].filter(isInstructionDoc).sort().slice(0, 40);
}

/** Folders that exist only after a build or install. */
const OUTPUT_RE = /(?:^|\/)(?:dist|build|out|output|coverage|node_modules|target|tmp|temp|logs?|\.next|\.venv|venv|vendor|generated|__pycache__)(?:\/|$)/;
/** A line that names a file to be made, a pattern to follow, or something that is gone on purpose. */
const HYPOTHETICAL_RE = /\b(?:creat\w*|add(?:s|ing)?|sav(?:e|es|ing)|put|copy|paste|place|new|generat\w*|outputs?|writ(?:e|es|ing|ten)|produc\w*|e\.g|example|such as|like|for instance|would|should be named|named?|naming|rename\w*|remov\w*|delet\w*|deprecated|legacy|old|previously|formerly|no longer|instead of|rather than|else|unless|exists?|never|don'?t|do not|optional\w*|if (?:it|they|you|present)|gitignored?|ignored|upstream|external)\b/i;
const FILE_EXTENSION_RE = /\.(?:[mc]?[jt]sx?|vue|svelte|py|rb|php|go|rs|java|kt|cs|swift|c|h|cpp|hpp|sh|sql|prisma|graphql|proto|css|scss|html|json|ya?ml|toml|md|mdc|rst)$/;
const PATH_RE = /^(?:\.\/)?[\w@.-]+(?:\/[\w@.+-]+)+\/?$/;

interface PathMention { path: string; line: number }

/** Repository paths written as inline code or link targets, leaving out patterns, URLs, and packages. */
export function pathMentions(markdown: string): PathMention[] {
  const mentions: PathMention[] = [];
  let fenced = false;
  markdown.split('\n').forEach((text, i) => {
    if (/^\s*(?:```|~~~)/.test(text)) { fenced = !fenced; return; }
    if (fenced || HYPOTHETICAL_RE.test(text)) return;
    const spans = [...[...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]), ...[...text.matchAll(/\]\(([^)\s#]{1,300})(?:#[^)\n]{0,300})?\)/g)].map((m) => m[1])];
    for (const raw of spans) {
      const span = raw.trim().replace(/(?::\d+(?:-\d+)?|#L\d+.*)$/, '');
      if (!PATH_RE.test(span) || span.startsWith('@') || span.includes('..') || /^\w[\w-]*\.(?:com|org|io|dev|net|app|ai)\//.test(span)) continue;
      // `application/json` and `feature/login` have the shape of a path; an extension or a final slash settles it
      if (!FILE_EXTENSION_RE.test(span) && !span.endsWith('/')) continue;
      if (/(?:^|\/)(?:foo|bar|baz|my-?\w*|your-?\w*|some-?\w*|x+|path|name)(?:[./-]|$)/i.test(span) || OUTPUT_RE.test(span)) continue;
      mentions.push({ path: span.replace(/^\.\//, '').replace(/\/$/, ''), line: i + 1 });
    }
  });
  return mentions;
}

/** Paths git ignores are made on each machine (caches, local settings), so their absence means nothing. */
async function gitIgnored(repoPath: string, paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  try {
    const { stdout } = await execa('git', ['-C', repoPath, 'check-ignore', '--no-index', '--', ...paths.flatMap((p) => [p, `${p}/`])], {
      timeout: 10_000, reject: false, env: { GIT_OPTIONAL_LOCKS: '0' },
    });
    return new Set(stdout.split('\n').map((l) => l.trim().replace(/\/$/, '')).filter(Boolean));
  } catch {
    return new Set();
  }
}

/** Find paths in instruction documents that point nowhere. */
export async function analyzeInstructionDocs(repoPath: string): Promise<ConfigIssue[]> {
  const docs = await findInstructionDocs(repoPath);
  if (docs.length === 0) return [];
  const files = await repoGlob(['**'], { cwd: repoPath, dot: true, ignore: ['**/node_modules/**', '**/.git/**'] });
  const known = new Set<string>();
  const byName = new Map<string, string[]>();
  for (const f of files) {
    const parts = f.split('/');
    byName.set(parts[parts.length - 1], [...(byName.get(parts[parts.length - 1]) ?? []), f]);
    // Every trailing piece of a path counts: `src/app.ts` may be short for `packages/web/src/app.ts`
    for (let end = parts.length; end > 0; end--) for (let start = 0; start < end; start++) known.add(parts.slice(start, end).join('/'));
  }

  const issues: ConfigIssue[] = [];
  for (const doc of docs) {
    const text = readFileSafe(path.join(repoPath, doc), 500_000);
    if (!text) continue;
    const dir = path.posix.dirname(doc);
    const stale = new Map<string, number>();
    for (const m of pathMentions(text)) {
      const [first] = m.path.split('/');
      // Only judge paths that start somewhere real; anything else may describe another project
      const starts = known.has(first) && files.some((f) => f.startsWith(`${first}/`) || (dir !== '.' && f.startsWith(`${dir}/${first}/`)));
      if (!starts || known.has(m.path) || known.has(path.posix.join(dir, m.path)) || stale.has(m.path)) continue;
      stale.set(m.path, m.line);
    }
    const ignored = await gitIgnored(repoPath, [...stale.keys()].slice(0, 200));
    for (const p of ignored) stale.delete(p);
    if (stale.size === 0) continue;
    const moved = (p: string): string | undefined => {
      const candidates = byName.get(path.posix.basename(p)) ?? [];
      return candidates.length === 1 ? candidates[0] : undefined;
    };
    const list = [...stale];
    issues.push(issue(
      list.length >= 3 ? 'medium' : 'low', 0.75, 'documentation',
      `${doc} points to ${list.length === 1 ? `\`${list[0][0]}\`, which does not exist` : `${list.length} paths that do not exist`}`,
      `${list.slice(0, 5).map(([p]) => `\`${p}\``).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''} ${list.length === 1 ? 'is' : 'are'} not in the repository. Coding agents read this file before every task and take it literally, so they search for code that has moved, or create it a second time.`,
      `Update ${list.length === 1 ? 'the path' : 'the paths'} in \`${doc}\`, or remove the lines that mention ${list.length === 1 ? 'it' : 'them'}.`,
      { filePath: doc, line: list[0][1],
        evidence: list.slice(0, 10).map(([p, line]) => `${doc}:${line} names ${p}${moved(p) ? `; the only ${path.posix.basename(p)} is at ${moved(p)}` : ''}`),
        whyUncertain: 'The document may describe a file that is created later, or a path in another repository.' },
    ));
  }
  return issues;
}
