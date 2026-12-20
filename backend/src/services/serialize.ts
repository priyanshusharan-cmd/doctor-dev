import type { AnalysisResult } from '../types';

/** JSON-safe copy of a result: the covered-file Set becomes an array. */
export function serializeResult(result: AnalysisResult): Omit<AnalysisResult, 'testProfile'> & { testProfile: Omit<AnalysisResult['testProfile'], 'coveredFiles'> & { coveredFiles: string[] } } {
  return {
    ...result,
    testProfile: { ...result.testProfile, coveredFiles: Array.from(result.testProfile.coveredFiles) },
  };
}
