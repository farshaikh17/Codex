import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { SeekerApp } from './seeker/SeekerApp';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OperatorGate } from './components/OperatorGate';
import { captureShareLink, getShareView } from './api';
import { openForLinkPerson } from './seeker/format';
import './index.css';

const App = React.lazy(() => import('./App').then((m) => ({ default: m.App })));
const LazyApp: React.FC = () => (
  <Suspense fallback={<div className="min-h-screen bg-[#FBF5EA] flex items-center justify-center p-6 text-base text-slate-600">Loading dashboard…</div>}>
    <App />
  </Suspense>
);

// Plan U8: the job seeker's page is the default. The operator screens (overrides, analytics, sources, sync, clients, exports) open only with
// ?operator=1, and (gap fix, 13 Nov) only after the operator key is accepted: without it a plain sign-in prompt is shown. A client's read-only
// share link (#view=...) keeps the dashboard it was made for, without a key.
captureShareLink();
const operator = new URLSearchParams(window.location.search).get('operator') === '1';
const shared = getShareView();
if (shared?.track) openForLinkPerson(shared.candidate);   // the person's own link: the same page as everyone's, showing only them
const Root: React.FC = shared?.track ? SeekerApp : shared ? LazyApp : operator ? () => <OperatorGate>{() => <LazyApp />}</OperatorGate> : SeekerApp;

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </React.StrictMode>
);
