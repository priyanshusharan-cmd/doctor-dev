import { resolveRepoPath } from '../utils/security';
import { createAnalysis, getAnalysis, listAnalyses, setStatus, setResult, setError } from '../models/analysisStore';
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

  runInBackground(id, localPath ?? rawPath, isGitHub, opts).catch((err: unknown) => {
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

async function runInBackground(
  id: string,
  rawPath: string,
  isGitHub: boolean,
  opts: AnalysisOptions,
): Promise<void> {
  let clonedTmpDir: string | null = null;
  try {
    if (isGitHub) {
      setStatus(id, 'scanning', 'Cloning GitHub repository…');
      clonedTmpDir = await cloneGitHubRepo(rawPath);
    }
    const result = await runAnalysisPipeline(clonedTmpDir ?? rawPath, {
      analysisId: id,
      runTests: opts.runTests,
      generateTests: opts.generateTests,
      checkVulnerabilities: opts.checkVulnerabilities,
      isRemote: isGitHub,
      onStatus: (status, label) => setStatus(id, status, label),
      onWarning: (stage, error) => {
        process.stderr.write(`${JSON.stringify({ service: 'doctor-dev', event: 'stage_failed', analysisId: id, stage, error })}\n`);
      },
    });
    // Compare with the most recent earlier scan of the same repository held by this server
    const target = getAnalysis(id)?.repositoryPath;
    const previous = listAnalyses().find((a) => a.id !== id && a.status === 'complete' && a.result && a.repositoryPath === target);
    if (previous?.result) result.comparison = compareScans(previous.result, result);
    setResult(id, result);
  } finally {
    // Always clean up cloned repos
    if (clonedTmpDir) cleanupClone(clonedTmpDir);
  }
}
