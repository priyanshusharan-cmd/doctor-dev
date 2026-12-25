import { resolveRepoPath } from '../utils/security';
import { createAnalysis, previousAnalysis, setStatus, setResult, setError } from '../models/analysisStore';
import { compareScans } from './compare';
import { isGitHubUrl, cloneGitHubRepo, cleanupClone } from './githubService';
import { runAnalysisPipeline } from './pipeline';

/**
 * Start a full analysis.  Returns the analysisId immediately.
 * Analysis runs in the background — poll /api/analysis/:id for status.
 */
export async function startAnalysis(
  rawPath: string,
  opts: AnalysisOptions = {},
): Promise<string> {
  // An existing local directory wins over the GitHub short form, so a relative path such as
  // "packages/api" is analyzed locally instead of being cloned from github.com/packages/api.
  let localPath: string | null = null;
  let localError: unknown;
  try {
    localPath = resolveRepoPath(rawPath);
  } catch (err: unknown) {
    localError = err;
  }
  const isGitHub = localPath === null && isGitHubUrl(rawPath);
  if (localPath === null && !isGitHub) throw localError;

  // For GitHub URLs we create the analysis entry first (with the raw URL as path)
  // and clone inside the background job.
  const analysis = createAnalysis(localPath ?? rawPath.trim());
  const id = analysis.id;

  runInBackground(id, localPath === null ? { github: rawPath } : { folder: localPath }, opts).catch((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${JSON.stringify({ service: 'doctor-dev', event: 'analysis_failed', analysisId: id, error: msg })}\n`);
    setError(id, msg);
  });

  return id;
}

export interface AnalysisOptions {
  runTests?: boolean;
  generateTests?: boolean;
  checkVulnerabilities?: boolean;
}

/** What to analyze: a folder that passed resolveRepoPath, or a GitHub reference still to be cloned. */
type Source = { folder: string } | { github: string };

async function runInBackground(
  id: string,
  source: Source,
  opts: AnalysisOptions,
): Promise<void> {
  let clonedTmpDir: string | null = null;
  try {
    let folder: string;
    if ('github' in source) {
      setStatus(id, 'scanning', 'Cloning GitHub repository…');
      folder = clonedTmpDir = await cloneGitHubRepo(source.github);
    } else {
      folder = source.folder;
    }
    const result = await runAnalysisPipeline(folder, {
      analysisId: id,
      runTests: opts.runTests,
      generateTests: opts.generateTests,
      checkVulnerabilities: opts.checkVulnerabilities,
      isRemote: 'github' in source,
      onStatus: (status, label) => setStatus(id, status, label),
      onWarning: (stage, error) => {
        process.stderr.write(`${JSON.stringify({ service: 'doctor-dev', event: 'stage_failed', analysisId: id, stage, error })}\n`);
      },
    });
    // Compare with the most recent earlier scan of the same repository this server knows about
    const previous = previousAnalysis(id);
    if (previous?.result) result.comparison = compareScans(previous.result, result);
    setResult(id, result);
  } finally {
    // Always clean up cloned repos
    if (clonedTmpDir) cleanupClone(clonedTmpDir);
  }
}
