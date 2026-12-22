// Plan U6: one job card, the same on Today, the full list and the hidden list. Phone first: 16 px title, 14 px text,
// three 44 px buttons with 12 px gaps (U14).
import React from 'react';
import { Job } from '../types';
import { placeText, foundText, stageWord, employerName } from './format';

import { postingUrl } from '../jobHelpers';
export { postingUrl } from '../jobHelpers';

export const btn = 'min-h-[44px] px-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-slate-900';
export const btnPrimary = `${btn} bg-slate-900 text-white hover:bg-slate-700`;
export const btnPlain = `${btn} bg-white text-slate-800 border border-slate-300 hover:bg-slate-50`;
// The chosen one of a row of plain buttons. Built from `btn`, not by adding colours to btnPlain: two Tailwind colour classes on one element are
// decided by stylesheet order, and btnPlain's bg-white won, so the chosen "All" read white on white (live QA 17 Nov).
// A card title's link: one line is a 44 px tap target (22 px line + 11 px above and below), and the padding is taken back by an equal negative
// margin, so a title that wraps never runs into the line below it (site QA 21 Nov: min-h-[44px] -my-2.5 pulled a 2-line title 5 px into the
// company line).
export const titleLink = 'hover:underline break-words inline-block py-[11px] -my-[11px]';
export const btnChosen = `${btn} bg-slate-900 text-white border border-slate-900 hover:bg-slate-800`;

interface Props {
  job: Job;
  onOpen: (job: Job) => void;           // the panel
  onPosting: (job: Job) => void;        // "Open posting" was tapped (for "Did you apply?")
  onSave?: (job: Job) => void;
  onApply?: (job: Job) => void;
  onHide?: (job: Job) => void;
  onRestore?: (job: Job) => void;       // hidden list
  isNew?: boolean;
}

export const JobCard: React.FC<Props> = ({ job, onOpen, onPosting, onSave, onApply, onHide, onRestore, isNew }) => {
  const url = postingUrl(job);
  const stage = job.application?.status;
  const saved = stage === 'SAVED' || stage === 'REVIEWING';
  const employer = employerName(job.company, job.original_posting_url || job.source_url);
  const spoken = employer ? `${job.title} at ${employer}` : job.title;   // two employers often post the same title
  const meta = [employer, placeText(job), foundText(job.discovered_at)].filter(Boolean).join(' · ');
  const score = Math.round(job.score?.overall_score || 0);
  const scoreTone = score >= 80 ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
    : score >= 60 ? 'bg-amber-50 text-amber-900 border-amber-200'
    : 'bg-stone-100 text-slate-700 border-stone-200';
  const wt = String(job.workplace_type || '').toUpperCase();
  const modeLabel = wt.startsWith('REMOTE') ? (job.remote_from_india === 'CONFIRMED' ? 'Remote · India' : 'Remote')
    : wt === 'HYBRID' ? 'Hybrid'
    : wt === 'ONSITE' ? 'On-site'
    : '';
  return (
    <article data-job-id={job.id} data-testid="job-card" className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm hover:shadow-md hover:border-stone-300 transition-all">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-base font-semibold text-slate-900 leading-snug">
            <a href={`#job-${encodeURIComponent(job.id)}`} onClick={(e) => { e.preventDefault(); onOpen(job); }} className={titleLink}>{job.title}</a>
          </h3>
          <p className="text-sm text-slate-600 mt-1 break-words">{meta}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
          {isNew && <span className="text-sm font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-0.5">New</span>}
          {score > 0 && <span className={`text-sm font-semibold border rounded-full px-2.5 py-0.5 ${scoreTone}`}>{score}% match</span>}
        </div>
      </div>
      {(modeLabel || job.role_family) && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {modeLabel && <span className="text-sm font-medium text-sky-900 bg-sky-50 border border-sky-200 rounded-full px-2.5 py-0.5">{modeLabel}</span>}
          {job.role_family && <span className="text-sm text-slate-700 bg-stone-100 border border-stone-200 rounded-full px-2.5 py-0.5">{job.role_family}</span>}
        </div>
      )}
      {job.why_line && <p className="text-sm text-slate-800 mt-3 bg-stone-50 border-l-2 border-emerald-600 pl-3 py-1.5 rounded-r-lg" data-testid="why-line">{job.why_line}</p>}
      {!!job.more_places && <p className="text-sm text-slate-600 mt-2 break-words" data-testid="more-places">+{job.more_places} more place{job.more_places === 1 ? '' : 's'}{job.other_places?.length ? `: ${job.other_places.join(' · ')}` : ''}</p>}
      {stage && <p className="text-sm font-semibold mt-2 text-emerald-800" data-testid="card-state">{saved ? (stage === 'REVIEWING' ? 'Saved · preparing' : 'Saved') : stageWord(stage)}</p>}
      <div className="mt-4 flex flex-wrap gap-3" data-testid="card-buttons">
        {url
          ? <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => onPosting(job)} aria-label={`Open posting: ${spoken}`} className={btnPrimary}>Open posting</a>
          : <span className={`${btnPlain} text-slate-500 cursor-default`}>No link available</span>}
        {onSave && (
          <button type="button" onClick={() => onSave(job)} aria-pressed={saved} aria-label={`${saved ? 'Saved' : 'Save'}: ${spoken}`} className={saved ? `${btn} bg-emerald-50 text-emerald-900 border border-emerald-300` : btnPlain}>
            {saved ? 'Saved ✓' : 'Save'}
          </button>
        )}
        {onApply && (!stage || saved) && (
          <button type="button" onClick={() => onApply(job)} aria-label={`I applied: ${spoken}`} className={btnPlain}>I applied</button>
        )}
        {onHide && <button type="button" onClick={() => onHide(job)} aria-label={`Not for me: ${spoken}`} className={btnPlain}>Not for me</button>}
        {onRestore && <button type="button" onClick={() => onRestore(job)} aria-label={`Restore: ${spoken}`} className={btnPlain}>Restore</button>}
      </div>
    </article>
  );
};

/** The shape of the list while it loads. The words "Loading…" are said by the screen's own status line. */
export const LoadingCards: React.FC = () => (
  <div aria-hidden="true" data-testid="loading-cards" className="space-y-4">
    {[0, 1, 2].map((i) => (
      <div key={i} className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm space-y-3 motion-safe:animate-pulse">
        <div className="h-5 w-3/4 rounded bg-stone-200" /><div className="h-4 w-1/2 rounded bg-stone-100" /><div className="h-11 w-36 rounded-xl bg-stone-100" />
      </div>
    ))}
  </div>
);
