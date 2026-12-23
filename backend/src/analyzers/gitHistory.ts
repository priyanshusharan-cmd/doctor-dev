import { createHash } from 'node:crypto';
import execa from 'execa';
import { IMPORTANCE_WEIGHT, maxImportance } from './importance';
import type { ChangeHotspot, CodeSymbol, CoverageStatus, GitActivity, SymbolImportance, TestMapping } from '../types';

// Change hotspots, after CodeScene and "Your Code as a Crime Scene": files that change
// often are where bugs are introduced. A hotspot with no test evidence is a release risk.
// Author names are hashed as soon as they are read and never leave this module.

/** Commits read from history; enough to rank churn without slowing down large repos. */
const MAX_COMMITS = 1_000;
const RECORD = '\x1e';
const FIELD = '\x1f';

export interface FileChurn {
  commits: number;
  authors: number;
  lastChanged: string;
}

export interface GitHistory {
  activity: GitActivity;
  churn: Map<string, FileChurn>;
  /** Files changed by each commit, newest first (for change coupling) */
  commits?: string[][];
  /** Commits per anonymous author key, per file (for the bus factor) */
  fileAuthors?: Map<string, Map<string, number>>;
}

const authorKey = (name: string): string => createHash('sha256').update(name).digest('hex').slice(0, 12);

/** Parse `git log --format=<RS>%H<FS>%an<FS>%aI --name-only` output. Author names are hashed away immediately. */
export function parseGitLog(output: string): GitHistory {
  const fileAuthors = new Map<string, Map<string, number>>();
  const lastChanged = new Map<string, string>();
  const commitCounts = new Map<string, number>();
  const commits: string[][] = [];
  let first: string | undefined;
  let last: string | undefined;
  for (const record of output.split(RECORD)) {
    const [header, ...lines] = record.split('\n');
    const [hash, author, date] = header.split(FIELD);
    if (!hash || !date) continue;
    last ??= date; // log is newest first
    first = date;
    const key = authorKey(author ?? '');
    const files = [...new Set(lines.map((l) => l.trim()).filter(Boolean))];
    commits.push(files);
    for (const file of files) {
      commitCounts.set(file, (commitCounts.get(file) ?? 0) + 1);
      if (!lastChanged.has(file)) lastChanged.set(file, date);
      const authors = fileAuthors.get(file) ?? new Map<string, number>();
      authors.set(key, (authors.get(key) ?? 0) + 1);
      fileAuthors.set(file, authors);
    }
  }
  const churn = new Map<string, FileChurn>();
  for (const [file, n] of commitCounts) churn.set(file, { commits: n, authors: fileAuthors.get(file)?.size ?? 0, lastChanged: lastChanged.get(file)! });
  return {
    activity: { commitsAnalyzed: commits.length, firstCommitDate: first, lastCommitDate: last, truncated: commits.length >= MAX_COMMITS },
    churn,
    commits,
    fileAuthors,
  };
}

/** Read recent history with git (no shell). Null when the folder is not a git repository. */
export async function readGitHistory(repoPath: string): Promise<GitHistory | null> {
  try {
    const { stdout } = await execa('git', [
      '-C', repoPath, 'log', '--no-merges', '--no-renames', `-n${MAX_COMMITS}`,
      // --relative + `-- .`: paths relative to the analysed folder, even inside a larger repository
      `--format=${RECORD}%H${FIELD}%an${FIELD}%aI`, '--name-only', '--relative', '--', '.',
    ], { timeout: 30_000, maxBuffer: 64 * 1024 * 1024,
      // A partial clone must never go back to the network for file contents
      env: { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' } });
    const history = parseGitLog(stdout);
    if (history.activity.commitsAnalyzed === 0) return null;
    const { stdout: shallow } = await execa('git', ['-C', repoPath, 'rev-parse', '--is-shallow-repository'], { timeout: 10_000 }).catch(() => ({ stdout: 'false' }));
    if (shallow.trim() === 'true') history.activity.truncated = true;
    return history;
  } catch {
    return null;
  }
}

const UNTESTED: ReadonlySet<CoverageStatus> = new Set<CoverageStatus>(['NOT_TESTED', 'NOT_ENOUGH_EVIDENCE']);
const EVIDENCE_GAP: Record<CoverageStatus, number> = {
  NOT_TESTED: 1, NOT_ENOUGH_EVIDENCE: 0.85, PARTIALLY_TESTED: 0.5, INDIRECTLY_TESTED: 0.25, DIRECTLY_TESTED: 0.1,
};
/** Complexity at which a file counts as fully "complex" in the risk score. */
const COMPLEXITY_CAP = 20;

/**
 * Rank production files by release risk: how often they change, how important and how
 * complex their code is, and how little test evidence they have. Only files changed at
 * least twice qualify.
 */
export function findHotspots(history: GitHistory, mappings: TestMapping[], symbols: CodeSymbol[], limit = 15): ChangeHotspot[] {
  const importance = new Map<string, SymbolImportance>();
  const complexity = new Map<string, number>();
  for (const s of symbols) {
    if (s.sourceType !== 'production') continue;
    importance.set(s.filePath, maxImportance(importance.get(s.filePath) ?? 'low', s.importance));
    if (s.complexity !== undefined) complexity.set(s.filePath, Math.max(complexity.get(s.filePath) ?? 0, s.complexity));
  }
  const candidates = mappings
    .map((m) => ({ m, churn: history.churn.get(m.sourceFile) }))
    .filter((c): c is { m: TestMapping; churn: FileChurn } => c.churn !== undefined && c.churn.commits >= 2);
  const maxCommits = Math.max(1, ...candidates.map((c) => c.churn.commits));
  const maxWeight = Math.max(...Object.values(IMPORTANCE_WEIGHT));

  return candidates
    .map(({ m, churn }): ChangeHotspot => {
      const imp = importance.get(m.sourceFile) ?? 'low';
      const cx = complexity.get(m.sourceFile);
      // Square root keeps one very busy file from flattening every other score.
      const frequency = Math.sqrt(churn.commits / maxCommits);
      const weight = 0.4 + 0.6 * (IMPORTANCE_WEIGHT[imp] / maxWeight);
      // Unknown complexity (non-JS files) is neutral rather than a discount
      const complexityFactor = cx === undefined ? 0.85 : 0.7 + 0.3 * Math.min(1, cx / COMPLEXITY_CAP);
      return {
        filePath: m.sourceFile, commits: churn.commits, authors: churn.authors, lastChanged: churn.lastChanged,
        importance: imp, coverageStatus: m.coverageStatus, complexity: cx,
        risk: Math.round(frequency * weight * complexityFactor * EVIDENCE_GAP[m.coverageStatus] * 100) / 100,
      };
    })
    .sort((a, b) => b.risk - a.risk || b.commits - a.commits)
    .slice(0, limit);
}

/** Two commits are a file being written and corrected; three are the start of a pattern. */
const MIN_RISKY_COMMITS = 3;

/** Hotspots with no test evidence: the files most likely to ship a regression. */
export function riskyHotspots(hotspots: ChangeHotspot[]): ChangeHotspot[] {
  return hotspots.filter((h) => UNTESTED.has(h.coverageStatus) && h.risk >= 0.2 && h.commits >= MIN_RISKY_COMMITS);
}
