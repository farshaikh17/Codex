// "How it is going" (My applications), the first steps for a new person (Today), and "Something wrong? Tell us".
import React, { useEffect, useState } from 'react';
import { Progress, fetchProgress, saveKit, sendFeedback } from '../workspaceApi';
import { btnPlain, btnPrimary } from './JobCard';
import { View } from './route';

const card = 'bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-5 shadow-sm space-y-3';
export const useProgress = (on: boolean, refreshKey: number) => {
  const [p, setP] = useState<Progress | null>(null);
  useEffect(() => { if (!on) return; let live = true; fetchProgress().then((d) => { if (live) setP(d); }).catch(() => {}); return () => { live = false; }; }, [on, refreshKey]);
  return p;
};
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const ProgressCard: React.FC<{ p: Progress; onOpen: (jobId: string) => void }> = ({ p, onOpen }) => {
  const top = Math.max(p.goal, ...p.weeks.map((w) => w.applied), 1), left = p.goal - p.this_week;
  return (
    <section className={card} aria-label="How it is going" data-testid="progress">
      <div><h3 className="text-lg font-bold">This week: {p.this_week} of {p.goal} applications</h3>
        <p className="text-base text-slate-700">{left <= 0 ? 'You reached your goal this week.' : `${left} more to reach your goal.`}</p></div>
      <div role="img" aria-label={`Applications per week: ${p.weeks.map((w) => `week of ${day(w.week)} ${w.applied}`).join(', ')}`} className="relative pt-1">
        <div className="absolute inset-x-0 border-t border-dashed border-slate-400" style={{ bottom: `${20 + (p.goal / top) * 64}px` }} />
        <div className="flex items-end gap-2 min-h-[104px]">{p.weeks.map((w, i) => <div key={w.week} className="flex-1 min-w-0 flex flex-col items-center" title={`Week of ${day(w.week)}: ${w.applied}`}>
          <span className="text-xs text-slate-700">{w.applied || ''}</span><div className={`w-full max-w-[36px] rounded-t ${i === 7 ? 'bg-slate-900' : 'bg-slate-400'}`} style={{ height: `${Math.max(w.applied ? 4 : 1, (w.applied / top) * 64)}px` }} />
          <span className="h-5 text-xs text-slate-600 whitespace-nowrap">{i % 2 ? day(w.week) : ''}</span></div>)}</div>
      </div>
      <p className="text-sm text-slate-600">The dashed line is your goal. Applications without a date are not in the chart.</p>
      <dl className="grid grid-cols-4 gap-2 text-center">{([['Sent', p.sent], ['Replies', p.replies], ['Interviews', p.interviews], ['Offers', p.offers]] as const).map(([k, n]) => <div key={k} className="bg-stone-50 rounded-xl py-2"><dt className="text-xs sm:text-sm text-slate-700">{k}</dt><dd className="text-xl font-bold">{n}</dd></div>)}</dl>
      {p.quiet_count > 0 && <div data-testid="quiet"><p className="text-base font-semibold">No news for {p.quiet_days} days or more ({p.quiet_count})</p><p className="text-sm text-slate-700">Send a short follow-up, or set a follow-up date.</p>
        <ul className="mt-1">{p.quiet.slice(0, 5).map((q) => <li key={q.job_id}><button type="button" onClick={() => onOpen(q.job_id)} className="min-h-[44px] text-left text-base underline underline-offset-2 break-words">{q.title || 'Job'}{q.company ? ` · ${q.company}` : ''}</button></li>)}</ul></div>}
    </section>
  );
};
export const FirstSteps: React.FC<{ p: Progress; go: (view: View) => void }> = ({ p, go }) => {
  const [gone, setGone] = useState(false);
  if (gone || p.steps.hidden) return null;
  const to: Record<string, View> = { search: 'profile', kit: 'profile', app: 'privacy' };
  return (
    <section className={`${card} mb-4`} aria-label="First steps" data-testid="first-steps">
      <div className="flex items-start justify-between gap-3"><h3 className="text-lg font-bold">First steps ({p.steps.list.filter((s) => s.done).length} of {p.steps.list.length} done)</h3>
        <button type="button" className={btnPlain} onClick={() => { setGone(true); saveKit({ steps_hidden: true }).catch(() => {}); }}>Hide</button></div>
      <ul>{p.steps.list.map((s) => <li key={s.key} className="flex items-center gap-3 min-h-[44px] text-base"><span aria-hidden="true" className={`w-6 h-6 shrink-0 rounded-full border text-sm flex items-center justify-center ${s.done ? 'bg-emerald-700 border-emerald-700 text-white' : 'border-slate-400'}`}>{s.done ? '✓' : ''}</span>
        {s.done ? <span className="text-slate-600">{s.label}<span className="sr-only"> (done)</span></span> : to[s.key] ? <button type="button" className="min-h-[44px] text-left underline underline-offset-2 font-medium" onClick={() => go(to[s.key])}>{s.label}</button> : <span>{s.label}</span>}</li>)}</ul>
    </section>
  );
};
export const TellUs: React.FC<{ page: string; toast: (m: string) => void }> = ({ page, toast }) => {
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  if (!open) return <button type="button" className={btnPlain} onClick={() => setOpen(true)}>Something wrong? Tell us</button>;
  return (
    <form className={`${card} w-full max-w-2xl`} data-testid="tell-us" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await sendFeedback(text, page); setText(''); setOpen(false); toast('Sent. Thank you.'); } catch (x: any) { setError(x.message); } setBusy(false); }}>
      <label className="block text-base font-semibold">What is wrong, missing or confusing?<textarea autoFocus rows={4} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="mt-2 block w-full rounded-xl border border-slate-300 p-3 text-base font-normal" /></label>
      {error && <p role="alert" className="text-base text-rose-900">{error}</p>}
      <div className="flex gap-3"><button type="submit" disabled={busy || text.trim().length < 3} className={`${btnPrimary} disabled:opacity-60`}>Send</button><button type="button" className={btnPlain} onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
};
