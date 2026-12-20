import type { ChangeCoupling, KnowledgeRisk } from '../types';
import type { GitHistory } from './gitHistory';

// Two views of git history beyond churn:
//   - knowledge risk: the truck factor (Avelino et al.), simplified to commit counts
//   - change coupling: files that change together (code-maat's temporal coupling)

/** An author counts as a file's main author with at least this share of its top author's commits. */
const MAIN_AUTHOR_SHARE = 0.5;
/** A file changed this often by one person alone is a knowledge silo. */
const SOLO_HOT_COMMITS = 3;

/**
 * Truck factor: remove the most knowledgeable authors one by one until more than half of
 * the files have no main author left. The number removed is the bus factor.
 */
export function analyzeKnowledge(history: GitHistory, files: string[]): KnowledgeRisk | undefined {
  const byFile = history.fileAuthors;
  if (!byFile) return undefined;
  const owners = new Map<string, Set<string>>();
  const allAuthors = new Set<string>();
  for (const file of files) {
    const counts = byFile.get(file);
    if (!counts || counts.size === 0) continue;
    const top = Math.max(...counts.values());
    owners.set(file, new Set([...counts].filter(([, n]) => n >= top * MAIN_AUTHOR_SHARE).map(([a]) => a)));
    for (const a of counts.keys()) allAuthors.add(a);
  }
  if (owners.size === 0) return undefined;

  const remaining = new Map([...owners].map(([f, s]) => [f, new Set(s)]));
  let busFactor = 0;
  const orphaned = (): number => [...remaining.values()].filter((s) => s.size === 0).length;
  while (orphaned() <= owners.size / 2) {
    const reach = new Map<string, number>();
    for (const s of remaining.values()) for (const a of s) reach.set(a, (reach.get(a) ?? 0) + 1);
    if (reach.size === 0) break;
    const [top] = [...reach].sort((x, y) => y[1] - x[1])[0];
    for (const s of remaining.values()) s.delete(top);
    busFactor++;
  }

  const soloHotFiles = files
    .map((filePath) => ({ filePath, counts: byFile.get(filePath) }))
    .filter((f): f is { filePath: string; counts: Map<string, number> } => f.counts !== undefined && f.counts.size === 1)
    .map(({ filePath, counts }) => ({ filePath, commits: [...counts.values()][0] }))
    .filter((f) => f.commits >= SOLO_HOT_COMMITS)
    .sort((a, b) => b.commits - a.commits)
    .slice(0, 10);

  return { busFactor, authors: allAuthors.size, filesAnalyzed: owners.size, soloHotFiles };
}

export interface CouplingOptions {
  /** Shared commits needed to report a pair */
  minTogether?: number;
  minDegree?: number;
  /** Commits touching more files than this are bulk edits (renames, formatting) and are skipped */
  maxFilesPerCommit?: number;
  limit?: number;
}

/**
 * Pairs of files that keep changing in the same commits. A pair where neither file imports
 * the other is a hidden dependency: changing one silently requires changing the other.
 */
export function findCoupling(
  history: GitHistory,
  files: Set<string>,
  imports: (from: string, to: string) => boolean,
  opts: CouplingOptions = {},
): ChangeCoupling[] {
  const { minTogether = 3, minDegree = 0.5, maxFilesPerCommit = 30, limit = 10 } = opts;
  const pairs = new Map<string, number>();
  for (const commit of history.commits ?? []) {
    // Size is judged on the whole commit: a repo-wide reformat says nothing about coupling
    if (commit.length > maxFilesPerCommit) continue;
    const changed = commit.filter((f) => files.has(f)).sort();
    if (changed.length < 2) continue;
    for (let i = 0; i < changed.length; i++) {
      for (let j = i + 1; j < changed.length; j++) {
        const key = `${changed[i]}\u0000${changed[j]}`;
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
    }
  }
  const out: ChangeCoupling[] = [];
  for (const [key, together] of pairs) {
    if (together < minTogether) continue;
    const [a, b] = key.split('\u0000');
    const avg = ((history.churn.get(a)?.commits ?? together) + (history.churn.get(b)?.commits ?? together)) / 2;
    const degree = Math.round(Math.min(1, together / avg) * 100) / 100;
    if (degree < minDegree) continue;
    out.push({ a, b, together, degree, hidden: !imports(a, b) && !imports(b, a) });
  }
  return out
    .sort((x, y) => Number(y.hidden) - Number(x.hidden) || y.together - x.together || y.degree - x.degree)
    .slice(0, limit);
}
