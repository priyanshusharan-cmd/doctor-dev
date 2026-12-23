import type { AnalysisResult, ScoreSummary } from '../types';
import { waitForServer } from './wake';

// The API on the same origin, or a separate server when the dashboard is on static hosting (GitHub Pages).
const BASE = import.meta.env.VITE_API_URL || '/api';
/** The dashboard is hosted apart from its server, which can be asleep and cannot see the visitor's folders. */
export const HOSTED = Boolean(import.meta.env.VITE_API_URL);

let awake: Promise<void> | null = null;

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    // Spread after options so caller headers are merged instead of replacing Content-Type.
    headers: { 'Content-Type': 'application/json', ...options?.headers },
  });
  // Proxies and cold-starting hosts can answer with HTML; report the status instead of a JSON parse error.
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status} ${res.statusText}`.trim() }));
  if (!res.ok) throw new Error(body.detail ?? body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export interface StartAnalysisResponse {
  analysisId: string;
  status: string;
}

export interface AnalysisPollResponse {
  id: string;
  status: string;
  statusLabel: string;
  repositoryPath: string;
  createdAt: string;
  error?: string;
  /** Present in lists, for finished analyses */
  scores?: ScoreSummary;
  result?: AnalysisResult;
}

/** Start waking the server and resolve once it answers. A failed attempt can be repeated. */
export function wakeServer(): Promise<void> {
  if (!HOSTED) return Promise.resolve();
  awake ??= waitForServer(() => api.health()).catch((err: unknown) => {
    awake = null;
    throw err;
  });
  return awake;
}

export const api = {
  health: () =>
    request<{ status: string; service: string; version: string }>('/health'),

  startAnalysis: (repositoryPath: string, opts?: { runTests?: boolean; generateTests?: boolean; checkVulnerabilities?: boolean }) =>
    request<StartAnalysisResponse>('/analyze', {
      method: 'POST',
      body: JSON.stringify({ repositoryPath, ...opts }),
    }),

  getAnalysis: (analysisId: string) =>
    request<AnalysisPollResponse>(`/analysis/${analysisId}`),

  /** URL of a server-side export: sarif, markdown, badge.json, or badge.svg */
  exportUrl: (analysisId: string, format: 'sarif' | 'markdown' | 'badge.json' | 'badge.svg') =>
    `${BASE}/analysis/${encodeURIComponent(analysisId)}/export/${format}`,

  listAnalyses: () =>
    request<AnalysisPollResponse[]>('/analyses'),
};
