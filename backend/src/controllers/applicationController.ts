import type { Request, Response } from 'express';
import { VERSION } from '../version';

/** Respond to readiness checks without starting any background requests. */
export function healthHandler(_req: Request, res: Response): void {
  res.json({
    status: 'ok',
    service: 'doctor-dev',
    version: VERSION,
    timestamp: new Date().toISOString(),
  });
}

/** Identify the backend when running locally without a frontend build. */
export function backendInfoHandler(_req: Request, res: Response): void {
  res.json({ status: 'ok', message: 'Doctor Dev backend is running' });
}
