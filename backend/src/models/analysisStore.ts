import { randomUUID } from 'node:crypto';
import type { AnalysisArchive } from './analysisArchive';
import type { Analysis, AnalysisStatus, AnalysisResult, AnalysisSummary } from '../types';

/** Finished analyses kept; the oldest finished ones are evicted first. */
const MAX_STORED_ANALYSES = 50;

interface Entry extends Analysis { summary?: AnalysisSummary['scores'] }

const store = new Map<string, Entry>();
let archive: AnalysisArchive | null = null;

function isFinished(a: Analysis): boolean {
  return a.status === 'complete' || a.status === 'error';
}

function log(event: string, error: unknown): void {
  process.stderr.write(`${JSON.stringify({ service: 'doctor-dev', event, error: error instanceof Error ? error.message : String(error) })}\n`);
}

/** Drop the oldest finished analyses so results cannot grow without bound. */
function evictOldAnalyses(): void {
  if (store.size <= MAX_STORED_ANALYSES) return;
  // Map iteration follows insertion order, so the first finished entries are the oldest.
  for (const [id, a] of store) {
    if (store.size <= MAX_STORED_ANALYSES) break;
    if (!isFinished(a)) continue;
    store.delete(id);
    try { archive?.remove(id); } catch (err: unknown) { log('archive_remove_failed', err); }
  }
}

/** Keep finished analyses in `next`, and bring back the ones it already holds. */
export function useArchive(next: AnalysisArchive | null): void {
  archive = next;
  for (const s of next?.summaries() ?? []) {
    if (store.has(s.id)) continue;
    store.set(s.id, {
      id: s.id, status: 'complete', statusLabel: 'Analysis complete', repositoryPath: s.repositoryPath,
      createdAt: s.createdAt, completedAt: s.completedAt, summary: s.scores,
    });
  }
  evictOldAnalyses();
}

/** Forget every analysis held in memory. The archive's files are left alone. */
export function clearStore(): void {
  store.clear();
}

/** Number of analyses that are still running. */
export function countActiveAnalyses(): number {
  let active = 0;
  for (const a of store.values()) if (!isFinished(a)) active++;
  return active;
}

export function createAnalysis(repositoryPath: string): Analysis {
  const analysis: Analysis = {
    id: randomUUID(),
    status: 'pending',
    statusLabel: 'Waiting to start',
    repositoryPath,
    createdAt: new Date().toISOString(),
  };
  store.set(analysis.id, analysis);
  evictOldAnalyses();
  return analysis;
}

/** An analysis with its result, read from the archive when it is not in memory. */
export function getAnalysis(id: string): Analysis | undefined {
  const entry = store.get(id);
  if (!entry) return undefined;
  const { summary: _summary, ...analysis } = entry;
  if (analysis.status !== 'complete' || analysis.result) return analysis;
  const result = archive?.load(id);
  // The file was deleted or damaged since startup
  if (!result) { store.delete(id); return undefined; }
  return { ...analysis, result };
}

const newestFirst = (a: Analysis, b: Analysis): number => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

/** Every known analysis without its result, newest first. */
export function listAnalyses(): Array<Omit<Analysis, 'result'> & { scores?: AnalysisSummary['scores'] }> {
  return Array.from(store.values()).sort(newestFirst).map(({ result: _result, summary, ...a }) => ({ ...a, scores: summary }));
}

/** The latest finished analysis of the same repository, other than `id`. */
export function previousAnalysis(id: string): Analysis | undefined {
  const target = store.get(id)?.repositoryPath;
  const previous = listAnalyses().find((a) => a.id !== id && a.status === 'complete' && a.repositoryPath === target);
  return previous && getAnalysis(previous.id);
}

export function setStatus(id: string, status: AnalysisStatus, label?: string): void {
  const a = store.get(id);
  if (a) {
    a.status = status;
    if (label !== undefined) a.statusLabel = label;
  }
}

/** Counts and scores of a result, for history lists and trends. */
export function summarizeScores(result: AnalysisResult): AnalysisSummary['scores'] {
  const { overall, testing, configuration, security, grade, notScored } = result.healthScore;
  return {
    overall, testing, configuration, security, grade, ...(notScored ? { notScored } : {}),
    issues: result.configHealth.issues.filter((i) => i.severity !== 'info').length,
    gaps: result.testGaps.length,
  };
}

export function setResult(id: string, result: AnalysisResult): void {
  const a = store.get(id);
  if (!a) return;
  a.status = 'complete';
  a.statusLabel = 'Analysis complete';
  a.completedAt = new Date().toISOString();
  a.summary = summarizeScores(result);
  a.result = result;
  if (!archive) return;
  try {
    archive.save(a, { id, repositoryPath: a.repositoryPath, createdAt: a.createdAt, completedAt: a.completedAt, scores: a.summary });
    delete a.result; // read back from disk when someone opens it
  } catch (err: unknown) {
    log('archive_save_failed', err); // a full or read-only disk: keep the result in memory
  }
}

export function setError(id: string, error: string): void {
  const a = store.get(id);
  if (!a) return;
  a.status = 'error';
  a.statusLabel = 'Analysis failed';
  a.error = error;
  a.completedAt = new Date().toISOString();
}
