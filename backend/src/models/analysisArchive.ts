import fs from 'node:fs';
import path from 'node:path';
import { serializeResult } from '../services/serialize';
import type { Analysis, AnalysisResult, AnalysisSummary } from '../types';

// Finished analyses on disk, so report links, history, and trends survive a restart. Each
// analysis is a small summary (read at startup) and a full result (read when opened).
// Results never contain secret values, but they do describe private code: files are
// readable by the owner only.

const ID_RE = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;

export interface AnalysisArchive {
  /** Summaries of every stored analysis, oldest first */
  summaries(): AnalysisSummary[];
  save(analysis: Analysis, summary: AnalysisSummary): void;
  load(id: string): AnalysisResult | null;
  remove(id: string): void;
}

/** Write through a temporary file, so a crash never leaves half a report behind. */
function writeAtomic(file: string, content: string): void {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, content, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null; // missing or damaged: treated as not stored
  }
}

/** Open (and create) an archive folder. */
export function openArchive(dir: string): AnalysisArchive {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const summaryFile = (id: string): string => path.join(dir, `${id}.summary.json`);
  const resultFile = (id: string): string => path.join(dir, `${id}.result.json`);
  return {
    summaries: () => fs.readdirSync(dir)
      .filter((f) => f.endsWith('.summary.json'))
      .map((f) => readJson<AnalysisSummary>(path.join(dir, f)))
      .filter((s): s is AnalysisSummary => s !== null && ID_RE.test(s.id ?? '') && typeof s.repositoryPath === 'string' && fs.existsSync(resultFile(s.id)))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    save(analysis, summary) {
      if (!analysis.result || !ID_RE.test(analysis.id)) return;
      // The summary is written last: it is what makes an analysis visible
      writeAtomic(resultFile(analysis.id), JSON.stringify(serializeResult(analysis.result)));
      writeAtomic(summaryFile(analysis.id), JSON.stringify(summary));
    },
    load(id) {
      if (!ID_RE.test(id)) return null;
      const stored = readJson<AnalysisResult>(resultFile(id));
      if (!stored?.testProfile || !stored.healthScore) return null;
      return { ...stored, testProfile: { ...stored.testProfile, coveredFiles: new Set(stored.testProfile.coveredFiles as unknown as string[]) } };
    },
    remove(id) {
      if (!ID_RE.test(id)) return;
      for (const file of [summaryFile(id), resultFile(id)]) fs.rmSync(file, { force: true });
    },
  };
}
