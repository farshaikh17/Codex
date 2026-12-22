// The drafts of one job, for a signed-in person: write, start from their own facts, save and copy. Nothing is sent from here.
import React, { useEffect, useState } from 'react';
import { Drafts, Kit, fetchDrafts, fetchKit, saveDraft } from '../workspaceApi';
import { Job } from '../types';
import { btnPlain, btnPrimary, btnChosen } from './JobCard';
import { buildApplicationBrief, buildOutreachNote } from '../jobHelpers';

const first = (d: Drafts, kind: string) => d.drafts.find((x) => x.kind === kind);
export const DraftsPanel: React.FC<{ job: Job; company: string; have: string[]; missing: string[] }> = ({ job, company, have, missing }) => {
  const [data, setData] = useState<Drafts | null>(null);
  const [kit, setKit] = useState<Kit | null>(null);
  const [kind, setKind] = useState('cover_note');
  const [typed, setTyped] = useState<Record<string, string>>({});   // unsaved text per kind, kept while switching
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true; setData(null); setTyped({}); setSay('');
    Promise.all([fetchDrafts(job.id), fetchKit()]).then(([d, k]) => { if (live) { setData(d); setKit(k); } }).catch((e) => { if (live) setSay(e.message); });
    return () => { live = false; };
  }, [job.id]);
  if (!data) return <p role="status" className="text-base text-slate-600">{say || 'Loading your drafts…'}</p>;
  const saved = first(data, kind), text = typed[kind] ?? saved?.body ?? '', changed = text.trim() !== (saved?.body ?? '');
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); setSay(`${what} copied`); } catch { setSay('Could not copy. Select the text and copy it yourself.'); } };
  const save = async () => { setBusy(true); try { const d = await saveDraft(job.id, kind, text); setData({ ...data, drafts: d.drafts }); setTyped((t) => { const n = { ...t }; delete n[kind]; return n; }); setSay(text.trim() ? 'Draft saved' : 'Draft removed'); } catch (e: any) { setSay(e.message); } setBusy(false); };
  const about = kit?.answers.find((a) => /about yourself/i.test(a.question))?.answer, why = kit?.answers.find((a) => /^why/i.test(a.question))?.answer;
  const starts: Record<string, () => string> = {
    cover_note: () => ['Hello,', `I am applying for the ${job.title} role${company ? ` at ${company}` : ''}.`, about || '[Two sentences about you and your work]', have.length ? `The posting asks for ${have.slice(0, 4).join(', ')}, which I have worked with. [Add one result you are proud of]` : '[One result that fits this job]', why || '[Why this job]', 'Thank you for your time.', '[Your name]'].join('\n\n'),
    message: () => buildOutreachNote(job, company, have),
    interview: () => buildApplicationBrief(job, company, have, missing),
    cv_changes: () => [have.length ? `Put near the top, because the posting names them:\n${have.map((s) => `- ${s}`).join('\n')}` : '', missing.length ? `Add only if you have done them:\n${missing.map((s) => `- ${s}`).join('\n')}` : ''].filter(Boolean).join('\n\n') || 'The posting names no skills we could match. Read it and list what to change.',
    answers: () => (kit?.answers || []).map((a) => `${a.question}\n${a.answer}`).join('\n\n') || '[Add your usual answers in My profile, then start again here]',
  };
  return (
    <div className="space-y-3" data-testid="drafts">
      <div role="group" aria-label="Which draft" className="flex flex-wrap gap-2">{Object.entries(data.kinds).map(([k, l]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setSay(''); }} className={kind === k ? btnChosen : btnPlain}>{l}{first(data, k) ? ' ✓' : ''}</button>)}</div>
      <textarea aria-label={data.kinds[kind]} rows={9} maxLength={12000} value={text} onChange={(e) => setTyped({ ...typed, [kind]: e.target.value })} placeholder="Nothing here yet." className="block w-full rounded-xl border border-slate-300 p-3 text-base bg-white" />
      {saved?.written_by === 'assistant' && !changed && data.assistant && <p className="text-sm text-amber-950 bg-amber-50 border border-amber-200 rounded-xl p-3">{data.assistant.written}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !changed} onClick={save} className={`${btnPrimary} disabled:opacity-60`}>Save draft</button>
        <button type="button" disabled={!text.trim()} onClick={() => copy(text, 'Draft')} className={`${btnPlain} disabled:opacity-60`}>Copy</button>
        {!text.trim() && <button type="button" onClick={() => setTyped({ ...typed, [kind]: starts[kind]?.() || '' })} className={btnPlain}>Start one for me</button>}
        <span role="status" className="text-sm text-slate-700">{say}</span>
      </div>
      {data.assistant && <div className="border-t border-stone-200 pt-3 space-y-2">
        <p className="text-sm text-slate-700">Connected {data.assistant.name}? Copy this request and paste it there. The drafts appear here.</p>
        <button type="button" className={btnPlain} onClick={() => copy(data.assistant!.prompt.replace('{job}', job.id).replace('{title}', job.title), 'Request')}>{data.assistant.ask}</button></div>}
      {!!kit?.answers.length && <details className="border-t border-stone-200 pt-1"><summary className="cursor-pointer min-h-[44px] flex items-center text-sm font-semibold">Your usual answers ({kit.answers.length})</summary>
        <ul className="space-y-3">{kit.answers.map((a) => <li key={a.question} className="flex items-start justify-between gap-3"><span className="text-base min-w-0 break-words"><b className="block text-sm">{a.question}</b>{a.answer}</span>
          <button type="button" aria-label={`Copy: ${a.question}`} className={btnPlain} onClick={() => copy(a.answer, 'Answer')}>Copy</button></li>)}</ul></details>}
    </div>
  );
};
