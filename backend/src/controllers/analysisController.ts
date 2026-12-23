import { Request, Response } from 'express';
import { z } from 'zod';
import { startAnalysis } from '../services/analysisService';
import { countActiveAnalyses, getAnalysis, listAnalyses } from '../models/analysisStore';
import { serializeResult } from '../services/serialize';
import { toSarif } from '../services/sarif';
import { toBadgeSvg, toShieldsEndpoint } from '../services/badge';
import { toMarkdown } from '../services/markdown';
import type { Analysis, ApiError } from '../types';

/** Analyses that may run at once; each one can clone a repository and parse its AST. */
const MAX_CONCURRENT_ANALYSES = Math.max(1, parseInt(process.env.DOCTOR_DEV_MAX_CONCURRENT ?? '3', 10) || 3);

const analyzeSchema = z.object({
  repositoryPath: z
    .string()
    .min(1, 'repositoryPath is required')
    .max(800, 'repositoryPath is too long')
    .transform((p) => p.trim())
    .refine((p) => !p.includes('\0'), 'repositoryPath contains invalid characters'),
  runTests: z.boolean().optional().default(false),
  generateTests: z.boolean().optional().default(true),
  checkVulnerabilities: z.boolean().optional().default(false),
});

/**
 * POST /api/analyze
 */
export async function analyzeHandler(req: Request, res: Response): Promise<void> {
  const parsed = analyzeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid request body',
      detail: parsed.error.issues.map((e) => e.message).join('; '),
    } satisfies ApiError);
    return;
  }

  if (countActiveAnalyses() >= MAX_CONCURRENT_ANALYSES) {
    res.status(429).json({
      error: 'Too many analyses in progress',
      detail: `Doctor Dev runs at most ${MAX_CONCURRENT_ANALYSES} analyses at once. Try again shortly.`,
    } satisfies ApiError);
    return;
  }

  try {
    const analysisId = await startAnalysis(parsed.data.repositoryPath, {
      runTests: parsed.data.runTests,
      generateTests: parsed.data.generateTests,
      checkVulnerabilities: parsed.data.checkVulnerabilities,
    });
    res.status(202).json({ analysisId, status: 'pending' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(400).json({ error: message } satisfies ApiError);
  }
}

/** Serialize analysis result safely — convert Set to Array. */
function serializeAnalysis(analysis: Analysis | undefined) {
  if (!analysis) return null;
  if (!analysis.result) return analysis;
  return { ...analysis, result: serializeResult(analysis.result) };
}

/** The finished analysis for an export route, or a JSON error already sent. */
function completedAnalysis(req: Request, res: Response): Analysis | null {
  const analysis = getAnalysis(req.params.analysisId);
  if (!analysis) {
    res.status(404).json({ error: 'Analysis not found' } satisfies ApiError);
    return null;
  }
  if (!analysis.result) {
    res.status(409).json({ error: 'Analysis is not complete', detail: analysis.statusLabel } satisfies ApiError);
    return null;
  }
  return analysis;
}

/**
 * GET /api/analysis/:analysisId/export/:format — sarif, markdown, badge.json, badge.svg
 */
export function exportAnalysisHandler(req: Request, res: Response): void {
  const analysis = completedAnalysis(req, res);
  if (!analysis?.result) return;
  const result = analysis.result;
  switch (req.params.format) {
    case 'sarif':
      res.type('application/sarif+json').send(JSON.stringify(toSarif(result), null, 2));
      return;
    case 'markdown':
      res.type('text/markdown').send(toMarkdown(result));
      return;
    case 'badge.json':
      res.json(toShieldsEndpoint(result.healthScore));
      return;
    case 'badge.svg':
      res.type('image/svg+xml').set('Cache-Control', 'no-cache').send(toBadgeSvg(result.healthScore));
      return;
    default:
      res.status(404).json({ error: 'Unknown export format', detail: 'Use sarif, markdown, badge.json, or badge.svg' } satisfies ApiError);
  }
}

/**
 * GET /api/analysis/:analysisId
 */
export function getAnalysisHandler(req: Request, res: Response): void {
  const analysis = getAnalysis(req.params.analysisId);
  if (!analysis) {
    res.status(404).json({ error: 'Analysis not found' } satisfies ApiError);
    return;
  }
  res.json(serializeAnalysis(analysis));
}

/**
 * GET /api/analyses
 */
export function listAnalysesHandler(_req: Request, res: Response): void {
  const all = listAnalyses().map(({ id, status, statusLabel, repositoryPath, createdAt, completedAt, error, scores }) => ({
    id,
    status,
    statusLabel,
    repositoryPath,
    createdAt,
    completedAt,
    error,
    scores,
  }));
  res.json(all);
}
