import React, { useCallback, useEffect, useState } from 'react';
import { disconnectApp, fetchMyAccess, signOutPerson, type AccessSummary } from '../api';
import { eventText } from './access';

const card = 'bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-6 shadow-sm space-y-3';
const plain = 'min-h-[44px] px-4 rounded-xl border border-stone-300 bg-white text-base font-semibold hover:bg-stone-50 inline-flex items-center disabled:opacity-60';
const when = (s: number) => new Date(s * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** What a signed-in person can see and do about their own privacy: their devices, recent sign-ins, their data, signing out. */
export const PrivacyView: React.FC = () => {
  const [data, setData] = useState<AccessSummary | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setError(''); fetchMyAccess().then(setData).catch((e) => setError(e.message)); }, []);
  useEffect(load, [load]);
  const out = async (everywhere: boolean) => {
    if (!window.confirm(everywhere ? 'Sign out on every device and disconnect every app? You need your personal link and PIN to sign in again.' : 'Sign out on this device? You need your personal link and PIN to sign in again.')) return;
    setBusy(true); setError('');
    try { await signOutPerson(everywhere); window.location.replace('/app'); }
    catch (e: any) { setError(e.message); setBusy(false); }
  };
  const drop = async (id: string) => {
    if (!window.confirm('Disconnect it? It can no longer see your jobs. You can connect it again later.')) return;
    setBusy(true); setError('');
    try { await disconnectApp(id); load(); } catch (e: any) { setError(e.message); }
    setBusy(false);
  };
  return (
    <div className="max-w-2xl mx-auto space-y-4" data-testid="privacy-view">
      <h2 className="text-2xl font-bold">Privacy</h2>
      {error && <div role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-base space-y-2"><p>{error}</p><button type="button" className={plain} onClick={load}>Try again</button></div>}
      <section className={card}>
        <h3 className="text-lg font-bold">Who can see this page</h3>
        <p className="text-base text-slate-700">You, with your link and PIN, and the person who runs this service. They can see your jobs, applications and notes, but not your PIN. Your CV, answers and drafts are not shown on their pages, but they are stored in the database they manage. They can also make a view-only link for someone you agree on; it never shows your notes. Employers see nothing from here.</p>
      </section>
      <section className={card}>
        <h3 className="text-lg font-bold">Signed-in devices</h3>
        {!data ? !error && <p role="status" className="text-base text-slate-600">Loading…</p> : (
          <ul className="divide-y divide-stone-200">{data.devices.map((d, i) => (
            <li key={i} className="py-2 text-base"><b>{d.device}</b>{d.this_device && ' (this device)'}<div className="text-sm text-slate-600">Signed in {when(d.signed_in_at)} · last used {when(d.seen_at)}</div></li>))}
          </ul>)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={plain} disabled={busy} onClick={() => out(false)}>Sign out</button>
          <button type="button" className={plain} disabled={busy} onClick={() => out(true)}>Sign out everywhere</button>
        </div>
      </section>
      {data && <section className={card} data-testid="connected-apps">
        <h3 className="text-lg font-bold">{data.connect.title}</h3>
        {data.apps.length > 0 && <ul className="divide-y divide-stone-200">{data.apps.map((a) => (
          <li key={a.id} className="py-2 text-base flex flex-wrap items-center justify-between gap-2"><span><b>{a.app}</b><span className="block text-sm text-slate-600">Connected {when(a.created_at)} · last used {when(a.seen_at)}</span></span>
            <button type="button" className={plain} disabled={busy} aria-label={`Disconnect ${a.app}`} onClick={() => drop(a.id)}>Disconnect</button></li>))}</ul>}
        <p className="text-base text-slate-700">{data.connect.how}</p>
        <p className="text-sm font-mono break-all bg-stone-50 border border-stone-200 rounded-xl p-3 select-all">{window.location.origin}/mcp</p>
      </section>}
      {data && <section className={card}>
        <h3 className="text-lg font-bold">Recent activity</h3>
        <ul className="space-y-1">{data.events.map((e, i) => <li key={i} className="text-base">{eventText(e.event)}<span className="text-sm text-slate-600"> · {when(e.at)}{e.device ? ` · ${e.device}` : ''}</span></li>)}</ul>
        <p className="text-sm text-slate-600">Something you don't recognise? Sign out everywhere, then ask for a new link.</p>
      </section>}
      <section className={card}>
        <h3 className="text-lg font-bold">Your data</h3>
        <p className="text-base text-slate-700">Your profile, CV, drafts, applications, notes and sign-ins in one file. To have everything deleted, ask the person who runs this service.</p>
        <a className={plain} href="/api/session/export" download>Download my data</a>
      </section>
    </div>
  );
};
