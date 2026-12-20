import { Router } from 'express';
import {
  analyzeHandler,
  getAnalysisHandler,
  listAnalysesHandler,
  exportAnalysisHandler,
} from '../controllers/analysisController';

export const analysisRouter = Router();

// POST /api/analyze — start a new analysis
analysisRouter.post('/analyze', analyzeHandler);

// GET /api/analysis/:analysisId — get status + result
analysisRouter.get('/analysis/:analysisId', getAnalysisHandler);

// GET /api/analysis/:analysisId/export/:format — sarif | markdown | badge.json | badge.svg
analysisRouter.get('/analysis/:analysisId/export/:format', exportAnalysisHandler);

// GET /api/analyses — list all analyses
analysisRouter.get('/analyses', listAnalysesHandler);
