import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { PersonGate } from './seeker/PersonGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OperatorGate } from './components/OperatorGate';
import { captureShareLink, getShareView, personalLinkOpened } from './api';
import './index.css';

const App = React.lazy(() => import('./App').then((m) => ({ default: m.App })));
const LazyApp: React.FC = () => (
  <Suspense fallback={<div className="min-h-screen bg-[#FBF5EA] flex items-center justify-center p-6 text-base text-slate-600">Loading dashboard…</div>}>
    <App />
  </Suspense>
);

// Plan U8: the job seeker's page is the default. The operator screens (overrides, analytics, sources, sync, clients, exports) open only with
// ?operator=1, and (gap fix, 13 Nov) only after the operator key is accepted: without it a plain sign-in prompt is shown. A client's read-only
// share link (#view=...) keeps the dashboard it was made for, without a key. A personal link signs its person in with their PIN (PersonGate).
captureShareLink();
// a link pasted into a tab where the page is already open changes only the part after '#': load the page again so it is read
window.addEventListener('hashchange', () => { if (/[#&]view=v1_/.test(window.location.hash)) window.location.reload(); });
const operator = new URLSearchParams(window.location.search).get('operator') === '1';
const shared = getShareView();
const Root: React.FC = personalLinkOpened() ? PersonGate : shared ? LazyApp : operator ? () => <OperatorGate>{() => <LazyApp />}</OperatorGate> : PersonGate;

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </React.StrictMode>
);
