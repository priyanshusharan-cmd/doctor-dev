import { useState, useCallback, useRef, useEffect } from 'react';
import Header from './components/Header';
import RepoSelector, { type AnalyzeOptions } from './components/RepoSelector';
import AnalysisProgress from './components/AnalysisProgress';
import EmptyDashboard from './pages/EmptyDashboard';
import OverviewPage from './pages/OverviewPage';
import TestingPage from './pages/TestingPage';
import ConfigurationPage from './pages/ConfigurationPage';
import ValidationPage from './pages/ValidationPage';
import ReportPage from './pages/ReportPage';
import HistoryDrawer from './components/HistoryDrawer';
import { api, wakeServer } from './api/client';
import type { ActiveTab, AnalysisStatus, AnalysisResult } from './types';

const MAX_POLL_FAILURES = 4;
const TABS: ActiveTab[] = ['overview', 'testing', 'configuration', 'validation', 'report'];

/** Report state lives in the URL (?analysis=…&tab=…) so a refresh or a shared link reopens it. */
function readUrlState(): { analysis: string | null; tab: ActiveTab | null } {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab') as ActiveTab | null;
  return { analysis: params.get('analysis'), tab: tab && TABS.includes(tab) ? tab : null };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [analysisId, setAnalysisId] = useState<string | null>(null);
  const [status, setStatus] = useState<AnalysisStatus>('pending');
  const [statusLabel, setStatusLabel] = useState<string>('');
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [repositoryPath, setRepositoryPath] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // The analysis the UI is showing; responses for any other id are stale and ignored.
  const activeIdRef = useRef<string | null>(null);
  const pollFailuresRef = useRef(0);

  const stopPolling = useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);

  const startPolling = useCallback((id: string) => {
    stopPolling();
    activeIdRef.current = id;
    pollFailuresRef.current = 0;
    let inFlight = false;
    pollRef.current = setInterval(async () => {
      if (inFlight) return; // never stack requests on a slow server
      inFlight = true;
      try {
        const data = await api.getAnalysis(id);
        if (activeIdRef.current !== id) return;
        pollFailuresRef.current = 0;
        setStatus(data.status as AnalysisStatus);
        setStatusLabel(data.statusLabel);
        if (data.error) setError(data.error);

        if (data.status === 'complete' && data.result) {
          stopPolling();
          setRepositoryPath(data.repositoryPath);
          setResult(data.result);
          setActiveTab('overview');
        } else if (data.status === 'error') {
          stopPolling();
        }
      } catch (err) {
        if (activeIdRef.current !== id) return;
        // Tolerate brief network blips; give up after several consecutive failures.
        pollFailuresRef.current += 1;
        if (pollFailuresRef.current >= MAX_POLL_FAILURES) {
          stopPolling();
          setError(err instanceof Error ? err.message : 'Polling failed');
          setStatus('error');
        }
      } finally {
        inFlight = false;
      }
    }, 1200);
  }, [stopPolling]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  // A sleeping server starts waking while the visitor is still reading
  useEffect(() => { wakeServer().catch(() => undefined); }, []);

  // Open the report named in the URL once, on first load
  const initialUrl = useRef(readUrlState());
  useEffect(() => {
    if (initialUrl.current.analysis) void handleLoadAnalysis(initialUrl.current.analysis, initialUrl.current.tab ?? 'overview');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the URL in step with what is on screen
  useEffect(() => {
    const params = new URLSearchParams();
    if (analysisId) params.set('analysis', analysisId);
    if (analysisId && activeTab !== 'overview') params.set('tab', activeTab);
    const next = params.toString() ? `?${params}` : window.location.pathname;
    if (next !== window.location.search && !(next === window.location.pathname && !window.location.search)) {
      window.history.replaceState(null, '', next);
    }
  }, [analysisId, activeTab]);

  async function handleAnalyze(repositoryPath: string, opts: AnalyzeOptions) {
    setError(null);
    setResult(null);
    setActiveTab('overview');
    setStatus('pending');
    setIsStarting(true);

    try {
      setStatusLabel('Waking up the server. This can take a minute…');
      await wakeServer();
      setStatusLabel('');
      const res = await api.startAnalysis(repositoryPath, opts);
      setAnalysisId(res.analysisId);
      setStatus('scanning');
      startPolling(res.analysisId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start analysis');
      setStatus('error');
    } finally {
      setIsStarting(false);
    }
  }

  async function handleDemo() {
    await handleAnalyze('./demo-repository', { runTests: false, generateTests: true, checkVulnerabilities: false });
  }

  async function handleLoadAnalysis(id: string, tab: ActiveTab = 'overview') {
    stopPolling();
    activeIdRef.current = id;
    setError(null);
    setStatus('pending');
    try {
      await wakeServer();
      const data = await api.getAnalysis(id);
      setAnalysisId(data.id);
      setStatus(data.status as AnalysisStatus);
      setStatusLabel(data.statusLabel);
      if (data.error) setError(data.error);
      
      if (data.status === 'complete' && data.result) {
        setRepositoryPath(data.repositoryPath);
        setResult(data.result);
        setActiveTab(tab);
      } else if (data.status === 'pending' || data.status === 'scanning' || data.status === 'analyzing_code' || data.status === 'analyzing_tests' || data.status === 'analyzing_config' || data.status === 'prioritizing') {
        startPolling(data.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analysis');
      setStatus('error');
    }
  }

  function handleGoHome() {
    stopPolling();
    activeIdRef.current = null;
    setAnalysisId(null);
    setStatus('pending');
    setStatusLabel('');
    setResult(null);
    setError(null);
    setActiveTab('overview');
  }

  const isRunning = status !== 'pending' && status !== 'complete' && status !== 'error' && analysisId !== null;
  const hasResult = result !== null;

  function renderContent() {
    if (isRunning || isStarting) {
      return <AnalysisProgress status={status} statusLabel={statusLabel || 'Connecting to server...'} />;
    }
    if (!hasResult) return <EmptyDashboard />;

    switch (activeTab) {
      case 'overview':
        return <OverviewPage result={result} onTabChange={(tab) => setActiveTab(tab)} repositoryPath={repositoryPath} onOpenAnalysis={(id) => void handleLoadAnalysis(id)} />;
      case 'testing':
        return <TestingPage result={result} />;
      case 'configuration':
        return <ConfigurationPage result={result} />;
      case 'validation':
        return <ValidationPage result={result} />;
      case 'report':
        return <ReportPage result={result} />;
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 nb-btn">Skip to content</a>
      <Header 
        activeTab={activeTab} 
        onTabChange={setActiveTab} 
        hasResult={hasResult} 
        onHistoryClick={() => setHistoryOpen(true)}
        onLogoClick={handleGoHome}
      />
      <HistoryDrawer 
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onSelect={handleLoadAnalysis}
      />
      <main id="main" className="flex-1 max-w-screen-xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <RepoSelector
          onAnalyze={handleAnalyze}
          onDemo={handleDemo}
          isLoading={isRunning || isStarting}
          error={error}
          compact={hasResult}
        />
        <div>{renderContent()}</div>
      </main>
      <footer className="border-t-3 border-ink bg-card mt-10 no-print">
        <div className="max-w-screen-xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-sm font-bold text-ink">
          <span>Doctor Dev · find what will break before your users do</span>
          <a href="https://github.com/priyanshusharan-cmd/doctor-dev" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
        </div>
      </footer>
    </div>
  );
}
