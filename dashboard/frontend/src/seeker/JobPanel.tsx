// Plan U9: one job, in plain words. On top what a person needs to decide (title, employer, place, why, Open the posting);
// their own progress next; everything else folded under "How this was scored".
import React, { useEffect, useState } from 'react';
import { useDialogFocus } from './useDialogFocus';
import { Job, ApplicationStatus } from '../types';
import { fetchJobFeedback } from '../api';
import { jobPayText, peopleSearchLinks, skillGaps, withoutAutoMark, buildApplicationBrief, buildOutreachNote } from '../jobHelpers';
import { whyText } from '../components/JobTable';
import { placeText, foundText, STAGES, indiaWords, sourceText, employerName, skillLabel } from './format';
import { DraftsPanel } from './DraftsPanel';
import { postingUrl, btn, btnPlain, btnPrimary } from './JobCard';

interface Props {
  job: Job;
  mine?: boolean;   // a signed-in person on their own page: their drafts are shown
  profileSkills?: string[];
  descriptionLoading?: boolean;
  onClose: () => void;
  onPosting: (job: Job) => void;
  onHide: (job: Job) => void;
  onGoodMatch: (job: Job, on: boolean) => Promise<void>;
  onStage: (job: Job, status: ApplicationStatus, notes: string | undefined, clearNotes: boolean) => Promise<boolean>;
  busy?: boolean;   // a write for this job is on its way: the controls wait
}

const levelText = (job: Job) => {
  const s = job.score?.breakdown?.seniority_assessment;
  if (!s || !s.job_seniority || !s.candidate_seniority) return null;
  if (s.job_seniority === s.candidate_seniority) return 'Level: at your level';
  const order = ['ENTRY', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'PRINCIPAL', 'DIRECTOR', 'EXECUTIVE'];
  const a = order.indexOf(String(s.job_seniority).toUpperCase()), b = order.indexOf(String(s.candidate_seniority).toUpperCase());
  if (a < 0 || b < 0) return null;
  return a < b ? 'Level: a bit junior for you' : 'Level: a bit senior for you';
};

// Tenth-man review: the stage saves the moment it is chosen (as in My applications; choosing "I applied" and closing used to save nothing),
// an unsaved job says "Not saved yet", and a note being typed is never replaced by a reload.
export const JobPanel: React.FC<Props> = ({ job, mine = false, profileSkills, descriptionLoading = false, onClose, onPosting, onHide, onGoodMatch, onStage, busy = false }) => {
  const ref = useDialogFocus<HTMLDivElement>(onClose);   // Tab / Shift+Tab stay inside; Escape closes
  const [good, setGood] = useState(false);
  const saved = (job.application?.status as ApplicationStatus) || '';
  const [stage, setStage] = useState<string>(saved);
  const [notes, setNotes] = useState(job.application?.notes || '');
  const [typed, setTyped] = useState(false);
  const [copied, setCopied] = useState<'brief' | 'outreach' | null>(null);
  useEffect(() => { setStage(saved); }, [job.id, saved]);
  useEffect(() => { if (!typed) setNotes(job.application?.notes || ''); }, [job.id, job.application?.notes]);   // eslint-disable-line react-hooks/exhaustive-deps
  const chooseStage = async (next: string) => {
    if (!next || next === saved) return;
    setStage(next);
    const ok = await onStage(job, next as ApplicationStatus, typed ? notes : undefined, false);
    if (ok) setTyped(false); else setStage(saved);
  };
  useEffect(() => {
    let live = true;
    fetchJobFeedback(job.id, job.candidate_id).then((f) => { if (live) setGood(f?.rating === 'UP'); }).catch(() => {});
    return () => { live = false; };
  }, [job.id, job.candidate_id]);

  const url = postingUrl(job);
  const companyName = employerName(job.company, job.original_posting_url || job.source_url);
  const gaps = skillGaps(job.description || '', profileSkills);
  const matchedList = gaps.have.length ? gaps.have : (job.score?.breakdown?.matched_skills || []);
  const people = peopleSearchLinks(companyName);   // the stored name unless a known account name or a hiring-system suffix was cleaned
  const copyText = async (kind: 'brief' | 'outreach', content: string) => {
    try { await navigator.clipboard?.writeText(content); setCopied(kind); window.setTimeout(() => setCopied((c) => (c === kind ? null : c)), 2500); } catch { /* clipboard optional */ }
  };
  const level = levelText(job);
  const hadNote = !!(job.application?.notes || '').trim();
  const score = Math.round(job.score?.overall_score || 0);
  const scoreTone = score >= 80 ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
    : score >= 60 ? 'bg-amber-50 text-amber-900 border-amber-200'
    : 'bg-stone-100 text-slate-700 border-stone-200';
  const wt = String(job.workplace_type || '').toUpperCase();
  const modeLabel = wt.startsWith('REMOTE') ? (job.remote_from_india === 'CONFIRMED' ? 'Remote · India' : 'Remote')
    : wt === 'HYBRID' ? 'Hybrid'
    : wt === 'ONSITE' ? 'On-site'
    : '';
  const canApply = !saved || ['SAVED', 'REVIEWING'].includes(saved);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Job: ${job.title}`} onClick={(e) => e.stopPropagation()}
        className="bg-[#FBF5EA] w-full sm:max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:rounded-2xl overflow-y-auto outline-none shadow-2xl">
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-stone-200 px-5 py-2.5 flex items-center justify-between">
          <span className="text-sm font-medium text-slate-600">{sourceText(job.source_adapter, job.provenance, job.company)}</span>
          <button type="button" aria-label="Close" onClick={onClose} className={`${btnPlain} px-3`}>Close</button>
        </div>
        <div className="p-5 space-y-5">
          <section className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              {score > 0 && <span className={`text-sm font-semibold border rounded-full px-2.5 py-0.5 ${scoreTone}`}>{score}% match</span>}
              {modeLabel && <span className="text-sm font-medium text-sky-900 bg-sky-50 border border-sky-200 rounded-full px-2.5 py-0.5">{modeLabel}</span>}
              {job.role_family && <span className="text-sm text-slate-700 bg-stone-100 border border-stone-200 rounded-full px-2.5 py-0.5">{job.role_family}</span>}
            </div>
            <h2 className="text-xl font-bold text-slate-900 leading-snug break-words">{job.title}</h2>
            <p className="text-base text-slate-700 mt-1 break-words">{employerName(job.company, job.original_posting_url || job.source_url)} · {placeText(job)}</p>
            <p className="text-sm text-slate-600 mt-0.5">{foundText(job.discovered_at)}</p>
            {job.why_line && <p className="text-base text-slate-900 mt-3 bg-stone-50 border-l-2 border-emerald-600 pl-3 py-2 rounded-r-lg" data-testid="panel-why">{job.why_line}</p>}
            <div className="mt-4 flex flex-wrap gap-3">
              {url ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => onPosting(job)} className={btnPrimary}>Open the posting</a>
                : <span className={`${btnPlain} text-slate-500`}>No link available</span>}
              {canApply && <button type="button" disabled={busy} onClick={() => chooseStage('APPLIED')} className={btnPlain}>I applied</button>}
              <button type="button" aria-pressed={good} title="Thumbs Up: a good match. Similar jobs move a little higher."
                onClick={async () => { const next = !good; setGood(next); try { await onGoodMatch(job, next); } catch { setGood(!next); } }}
                className={good ? `${btn} bg-emerald-50 text-emerald-900 border border-emerald-300` : btnPlain}>Good match{good ? ' ✓' : ''}</button>
              {job.qualification_status !== 'APPLIED' && <button type="button" onClick={() => onHide(job)} className={btnPlain}>Not for me</button>}
            </div>
            <p className="text-sm text-slate-600 mt-3">Good match moves similar jobs a little higher; Not for me hides this one (you can undo) and moves similar ones a little lower.</p>
          </section>

          {gaps.asked.length > 0 && (
            <section data-testid="skill-gaps" className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm space-y-3">
              <h3 className="text-base font-bold text-slate-900">Skills the posting names</h3>
              {gaps.have.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-emerald-900">On your profile ({gaps.have.length})</p>
                  <div className="flex flex-wrap gap-2">
                    {gaps.have.map((s) => <span key={s} className="text-sm bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-full px-3 py-0.5">{skillLabel(s)}</span>)}
                  </div>
                </div>
              )}
              {gaps.missing.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-amber-950">Also asked for, not on your profile ({gaps.missing.length})</p>
                  <div className="flex flex-wrap gap-2">
                    {gaps.missing.map((s) => <span key={s} className="text-sm bg-amber-50 text-amber-950 border border-amber-200 rounded-full px-3 py-0.5">{skillLabel(s)}</span>)}
                  </div>
                </div>
              )}
            </section>
          )}

          <section data-testid="application-prep" className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm space-y-3" aria-label="Application prep">
            <h3 className="text-base font-bold text-slate-900">Prepare your application</h3>
            <p className="text-sm text-slate-700">{mine ? 'Write, save and copy what this job needs. Nothing is sent from here.' : 'Copy tailored talking points or a short outreach message before you apply — nothing is sent automatically.'}</p>
            {mine ? <DraftsPanel job={job} company={companyName} have={matchedList} missing={gaps.missing} /> : <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => copyText('brief', buildApplicationBrief(job, companyName, matchedList, gaps.missing))} className={btnPlain}>
                {copied === 'brief' ? 'Talking points copied ✓' : 'Copy talking points'}
              </button>
              <button type="button" onClick={() => copyText('outreach', buildOutreachNote(job, companyName, matchedList))} className={btnPlain}>
                {copied === 'outreach' ? 'Outreach note copied ✓' : 'Copy outreach note'}
              </button>
            </div>}
          </section>

          <section className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm space-y-3" aria-label="Your progress on this job">
            <h3 className="text-base font-semibold text-slate-900">Your progress on this job</h3>
            <label className="block text-sm text-slate-700">Where are you with this job?
              <select aria-label="Where are you with this job?" value={stage} disabled={busy} onChange={(e) => chooseStage(e.target.value)}
                className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base bg-white">
                {!saved && <option value="">Not saved yet</option>}
                {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <span className="block mt-1 text-slate-600">Choosing a stage saves it.</span>
            </label>
            <label className="block text-sm text-slate-700">Your note
              <textarea aria-label="Your note" value={notes} maxLength={2000} onChange={(e) => { setNotes(e.target.value); setTyped(true); }} rows={3}
                placeholder="e.g. sent CV by email, call back Monday" className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-base" />
            </label>
            <div className="flex flex-wrap gap-3">
              {typed && notes !== (job.application?.notes || '') && notes.trim() && <button type="button" disabled={busy} className={btnPrimary}
                onClick={async () => { if (await onStage(job, (saved || 'SAVED') as ApplicationStatus, notes, false)) setTyped(false); }}>Save note</button>}
              {hadNote && <button type="button" disabled={busy} className={btnPlain}
                onClick={async () => { if (await onStage(job, (saved || 'SAVED') as ApplicationStatus, '', true)) { setNotes(''); setTyped(false); } }}>Clear note</button>}
            </div>
            <p className="text-sm text-slate-600">This is your own record; the employer isn't told. Anyone who can open this page can read your note, so leave out private details.</p>
          </section>

          <details className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm group" data-testid="how-scored">
            <summary className="text-base font-semibold text-slate-900 cursor-pointer min-h-[44px] flex items-center">How this was scored</summary>
            <div className="mt-3 space-y-4 text-sm text-slate-800">
              <div><h4 className="font-semibold">Why it's here</h4><p>{whyText(withoutAutoMark(job.qualification_reason))}</p></div>
              <div><h4 className="font-semibold">What the posting says about location</h4>
                <p>{indiaWords(job.eligibility?.classification)}{job.eligibility?.reason ? ` — ${job.eligibility.reason}` : ''}</p></div>
              <div><h4 className="font-semibold">How well it matches you</h4>
                <p>Match: {Math.round(job.score?.overall_score || 0)} out of 100{(job.score?.breakdown?.matched_skills || []).length ? ` · your skills it names: ${(job.score?.breakdown?.matched_skills || []).join(', ')}` : ''}</p>
                {level && <p>{level}</p>}
                <p>Pay: {jobPayText(job) ?? 'not stated'}</p></div>
              {people.length > 0 && (
                <div data-testid="people-links">
                  <h4 className="font-semibold">Find people at {employerName(job.company, job.original_posting_url || job.source_url)}</h4>
                  <ul className="flex flex-wrap gap-3 mt-1">
                    {people.map((p) => <li key={p.label}><a className="underline min-h-[44px] inline-flex items-center" href={p.url} target="_blank" rel="noopener noreferrer" title={p.hint}>{p.label}</a></li>)}
                  </ul>
                </div>
              )}
              {job.description?.trim() ? <div><h4 className="font-semibold">The posting</h4><p className="whitespace-pre-line break-words">{job.description}</p></div> : descriptionLoading ? <p>Loading the full description…</p> : <p>The source provided no job description.{url ? ' Open the employer posting to check the requirements.' : ''}</p>}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
};
