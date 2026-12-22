// The job seeker's screens built from cards: Today (plan U5), everything else (the full list), and the hidden jobs (U2).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Job } from '../types';
import { TodayData, fetchJobs, fetchHiddenJobs } from '../api';
import { updatedNote, loadFailed } from '../jobHelpers';
import { seekerLists } from './listFilters';
import { JobCard, LoadingCards, btnPlain, btnChosen } from './JobCard';
import { todayLabel, listedAt, updatedText, skillLabel } from './format';

export interface CardActions {
  onOpen: (job: Job) => void;
  onPosting: (job: Job) => void;
  onSave: (job: Job) => void;
  onApply: (job: Job) => void;
  onHide: (job: Job) => void;
}

const Section: React.FC<{ title: string; count?: number; children: React.ReactNode; testid: string }> = ({ title, count, children, testid }) => (
  <section aria-label={title} data-testid={testid} className="space-y-3">
    <h2 className="text-lg font-bold text-slate-900">{title}{count != null ? ` (${count})` : ''}</h2>
    {children}
  </section>
);

const NEW_SHOWN = 5;   // the first Best match stays near the top of a phone screen even after a long absence

export type ListView = 'all' | 'applications' | 'hidden' | 'best' | 'worth' | 'good';
export const TodayView: React.FC<{ name?: string; data: TodayData; baseline: number; lastRunAt: string | null | undefined; actions: CardActions; go: (view: ListView) => void }> = ({ name, data, baseline, lastRunAt, actions, go }) => {
  const [openWorth, setOpenWorth] = useState(false);
  const [allNew, setAllNew] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'REMOTE' | 'ONSITE'>('ALL');
  const all = useMemo(() => [...data.best, ...data.worth_a_try], [data.best, data.worth_a_try]);   // "New" is drawn from the two lists only (tenth-man review)
  const newOnes = useMemo(() => all.filter((j, i) => all.findIndex((x) => x.id === j.id) === i && listedAt(j) > baseline), [all, baseline]);
  const isNew = useMemo(() => new Set(newOnes.map((j) => j.id)), [newOnes]);
  const matchesFilter = (j: Job) => {
    if (roleFilter && (j.role_family || 'Other') !== roleFilter) return false;
    const wt = String(j.workplace_type || '').toUpperCase();
    if (modeFilter === 'REMOTE' && !wt.startsWith('REMOTE')) return false;
    if (modeFilter === 'ONSITE' && wt !== 'ONSITE' && wt !== 'HYBRID') return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const skills = (j.score?.breakdown?.matched_skills || []).join(' ').toLowerCase();
    return `${j.title} ${j.company} ${j.location_restrictions || ''} ${j.role_family || ''} ${skills}`.toLowerCase().includes(q);
  };
  const filteredNew = newOnes.filter(matchesFilter);
  const best = data.best.filter((j) => !isNew.has(j.id) && matchesFilter(j));
  const worth = data.worth_a_try.filter((j) => !isNew.has(j.id) && matchesFilter(j));
  const hasFilter = Boolean(query.trim() || roleFilter || modeFilter !== 'ALL');
  const c = data.counts;
  const everythingElse = c.everything_else ?? c.everything - c.best - c.worth_a_try;
  const nothingToday = !hasFilter && c.best + c.worth_a_try === 0;
  const note = updatedNote(lastRunAt);
  const card = (j: Job, fresh = false) => <JobCard key={j.id} job={j} isNew={fresh} {...actions} />;

  const roleMix = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of all) {
      const k = j.role_family || 'Other';
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => Number(a[0] === 'Other') - Number(b[0] === 'Other') || b[1] - a[1]).slice(0, 5);
  }, [all]);
  const topSkills = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of all) {
      for (const s of j.score?.breakdown?.matched_skills || []) {
        const k = String(s || '').trim();
        if (k) counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [all]);
  const pipeTotal = Math.max(1, c.applications.total);

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* QA round 2: jobs first. One compact line, then the first job; the numbers sit beside the list (below it on a phone). */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="hidden sm:block text-xl font-bold text-slate-900 tracking-tight">{name ? `${name} jobs today` : "Today's jobs"}</h2>
          <p className="text-sm text-slate-700" data-testid="status-line">
            <span>{todayLabel()}</span>
            <span> · {newOnes.length} new since your last visit</span>
            {c.more_good > 0 && <><span> · </span><button type="button" onClick={() => go('good')} className="underline underline-offset-2 min-h-[44px] -my-3 font-medium text-slate-900" data-testid="more-good">{c.more_good} more good match{c.more_good === 1 ? '' : 'es'}</button></>}
            {note && (note.stale
              ? <span> · <span role="status" title={`${note.title} New jobs arrive with the next update.`} className="inline-block whitespace-nowrap rounded-full bg-amber-200 text-amber-950 px-2.5 font-medium" data-testid="updated-note">{note.label}</span></span>
              : <span data-testid="updated-note"> · {updatedText(lastRunAt)}</span>)}
          </p>
        </div>
        <button type="button" aria-expanded={showFilter || hasFilter} onClick={() => setShowFilter((o) => !o)} className={`${showFilter || hasFilter ? btnChosen : btnPlain} shrink-0`}>Filter</button>
      </div>

      {c.followups_due > 0 && (
        <button type="button" onClick={() => go('applications')} data-testid="nudge" className="w-full min-h-[44px] rounded-xl bg-amber-100 text-amber-950 border border-amber-300 text-base font-semibold px-4 text-left hover:bg-amber-200/70 transition-colors">
          {c.followups_due} follow-up{c.followups_due === 1 ? '' : 's'} due: review now →
        </button>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="space-y-6 min-w-0">
          {(showFilter || hasFilter) && (
            <div className="bg-white rounded-2xl border border-stone-200/90 p-3 shadow-sm space-y-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <input type="search" aria-label="Filter today's jobs" placeholder="Title, company or skill" value={query} onChange={(e) => setQuery(e.target.value)}
                  className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-slate-300 px-3 text-base placeholder:text-slate-500" />
                {hasFilter && (
                  <button type="button" onClick={() => { setQuery(''); setRoleFilter(''); setModeFilter('ALL'); }} className={btnPlain}>Clear filter</button>
                )}
              </div>
              <div className="flex flex-wrap gap-3" role="group" aria-label="Workplace filter">
                {([['ALL', 'All'], ['REMOTE', 'Remote'], ['ONSITE', 'On-site / Hybrid']] as const).map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={modeFilter === k} onClick={() => setModeFilter(k)}
                    className={modeFilter === k ? btnChosen : btnPlain}>{label}</button>
                ))}
              </div>
            </div>
          )}

          {nothingToday && (
            <div className="bg-white rounded-2xl border border-stone-200/90 p-5 shadow-sm space-y-3" data-testid="empty-today">
              <p className="text-base font-semibold text-slate-900">No new matches today.</p>
              <p className="text-base text-slate-700">New jobs are looked for every day.{c.applications.total ? ' Your saved jobs and applications are in My applications.' : ''}</p>
              {everythingElse > 0 && <button type="button" className={btnPlain} onClick={() => go('all')}>See all {everythingElse} jobs found so far</button>}
            </div>
          )}

          {(newOnes.length > 0 || hasFilter) && filteredNew.length > 0 && (
            <Section title="New since your last visit" count={filteredNew.length} testid="section-new">
              {(allNew ? filteredNew : filteredNew.slice(0, NEW_SHOWN)).map((j) => card(j, true))}
              {filteredNew.length > NEW_SHOWN && !allNew && <button type="button" className={btnPlain} onClick={() => setAllNew(true)}>Show all {filteredNew.length} new</button>}
            </Section>
          )}

          {!nothingToday && <>
          <Section title="Best matches" count={hasFilter ? best.length : c.best} testid="section-best">
            {best.length ? best.map((j) => card(j)) : <p className="text-base text-slate-600">{hasFilter ? 'No Best matches match that filter.' : c.best ? 'All of them are under "New" above.' : 'None today. Look through "Worth a try" below.'}</p>}
            {!hasFilter && c.best > data.best.length && <button type="button" className={btnPlain} onClick={() => go('best')}>Show all {c.best} best matches</button>}
          </Section>

          <section aria-label="Worth a try" data-testid="section-worth" className="space-y-3 bg-white rounded-2xl border border-stone-200/90 p-4 shadow-sm">
            {/* site QA 21 Nov: a heading (for heading navigation) that holds the open/close button */}
            <h2 className="text-lg font-bold text-slate-900">
              <button type="button" aria-expanded={openWorth || hasFilter} onClick={() => setOpenWorth((o) => !o)} className="w-full min-h-[44px] flex items-center justify-between text-left">
                <span>Worth a try ({hasFilter ? worth.length : c.worth_a_try})</span><span aria-hidden="true">{openWorth || hasFilter ? '▴' : '▾'}</span>
              </button>
            </h2>
            {(openWorth || hasFilter) && (worth.length ? <div className="space-y-3">{worth.map((j) => card(j))}</div> : <p className="text-base text-slate-600">Nothing else here today.</p>)}
            {(openWorth || hasFilter) && !hasFilter && c.worth_a_try > data.worth_a_try.length && <button type="button" className={btnPlain} onClick={() => go('worth')}>Show all {c.worth_a_try}</button>}
          </section>
          </>}

          <div className="bg-white rounded-2xl border border-stone-200/90 p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-700">Lower-ranked jobs are kept too, in case one suits you.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => go('all')} className={btnPlain} data-testid="show-everything">Show everything else ({everythingElse})</button>
              {c.hidden > 0 && <button type="button" onClick={() => go('hidden')} className={btnPlain}>Hidden jobs ({c.hidden})</button>}
            </div>
          </div>
        </div>

        <aside aria-label="Insights and pipeline" className="space-y-4 lg:sticky lg:top-20">
          <div className="grid grid-cols-2 gap-3">
            {([
              ['best', 'Best matches', c.best, 'Strongest fits', 'border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50'],
              ['worth', 'Worth a try', c.worth_a_try, 'Something to check first', 'border-amber-200 bg-amber-50/50 hover:bg-amber-50'],
              ['applications', 'My applications', c.applications.total, `${c.applications.saved} saved · ${c.applications.waiting} waiting`, 'border-stone-200 bg-white hover:bg-stone-50'],
              ['all', 'Everything else', everythingElse, `${c.more_good} of them good matches`, 'border-stone-200 bg-white hover:bg-stone-50'],
            ] as [ListView, string, number, string, string][]).map(([view, label, n, sub, tone]) => (
              <button key={view} type="button" onClick={() => go(view)} className={`text-left rounded-2xl border p-3.5 shadow-sm transition-colors ${tone}`}>
                <p className="text-sm font-semibold text-slate-800">{label}</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">{n}</p>
                <p className="text-sm text-slate-700 mt-0.5">{sub}</p>
              </button>
            ))}
          </div>
          <section className="bg-white rounded-2xl border border-stone-200/90 p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">Application pipeline</h3>
              <button type="button" onClick={() => go('applications')} className="text-sm font-semibold text-slate-900 underline underline-offset-2 min-h-[44px]">Open tracker →</button>
            </div>
            <div className="space-y-2.5 text-sm">
              {[
                ['Saved to review', c.applications.saved, 'bg-slate-700'],
                ['Applied & waiting', c.applications.waiting, 'bg-emerald-600'],
                ['Finished', c.applications.finished, 'bg-stone-400'],
              ].map(([label, n, bar]) => (
                <div key={String(label)} className="space-y-1">
                  <div className="flex justify-between text-slate-700"><span>{label}</span><span className="font-semibold text-slate-900">{n}</span></div>
                  <div className="h-2 rounded-full bg-stone-100 overflow-hidden"><div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, Math.round((Number(n) / pipeTotal) * 100))}%` }} /></div>
                </div>
              ))}
            </div>
          </section>

          {roleMix.length > 0 && (
            <section className="bg-white rounded-2xl border border-stone-200/90 p-4 shadow-sm space-y-3">
              <h3 className="text-base font-bold text-slate-900">Today's focus areas</h3>
              <div className="space-y-2">
                {roleMix.map(([family, count]) => {
                  const active = roleFilter === family;
                  const pct = Math.round((count / Math.max(1, all.length)) * 100);
                  return (
                    <button key={family} type="button" onClick={() => setRoleFilter(active ? '' : family)}
                      className={`w-full text-left rounded-xl p-2 min-h-[44px] border transition-colors ${active ? 'border-slate-900 bg-stone-100' : 'border-transparent hover:bg-stone-50'}`}>
                      <div className="flex justify-between text-sm text-slate-800"><span className="font-medium pr-2">{family}</span><span className="font-semibold shrink-0">{count}</span></div>
                      <div className="h-1.5 rounded-full bg-stone-100 mt-1.5 overflow-hidden"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} /></div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {topSkills.length > 0 && (
            <section className="bg-white rounded-2xl border border-stone-200/90 p-4 shadow-sm space-y-3">
              <h3 className="text-base font-bold text-slate-900">Top skills in today's picks</h3>
              <div className="flex flex-wrap gap-2">
                {topSkills.map(([skill, count]) => (
                  <button key={skill} type="button" onClick={() => setQuery(query.toLowerCase() === skill.toLowerCase() ? '' : skill)}
                    className={`min-h-[44px] px-3 rounded-xl text-sm border transition-colors ${query.toLowerCase() === skill.toLowerCase() ? 'bg-slate-900 text-white border-slate-900' : 'bg-stone-50 text-slate-800 border-stone-200 hover:bg-stone-100'}`}>
                    {skillLabel(skill)} ({count})
                  </button>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
};

const FILTERS: [string, string][] = [['ALL', 'All'], ['INDIA', 'Says it hires in India'], ['REMOTE', 'Remote']];

export const AllView: React.FC<{ candidateId: string; which: string; total: number; actions: CardActions; refreshKey: number }> = ({ candidateId, which, total, actions, refreshKey }) => {
  const list = seekerLists[which] || seekerLists.all;
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [count, setCount] = useState(total);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('ALL');
  const [sort, setSort] = useState('score_desc');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [error, setError] = useState('');
  // site QA 21 Nov: while a filter, sort, search or page change loads, the old cards and count are not presented as the answer
  const [loading, setLoading] = useState(true);
  const heading = useRef<HTMLHeadingElement>(null);
  // what the screen reader hears: only after the person changes the filter, sort, search, page or list, not on a background reload (refreshKey)
  const [said, setSaid] = useState('');
  const asked = `${which}|${filter}|${sort}|${term}|${page}`;
  const lastAsked = useRef(asked);
  const turnPage = (to: number) => {
    setPage(to);
    // site QA 21 Nov: the next page starts at its top, with focus on the list heading (not left at the bottom of the page)
    const h = heading.current;
    if (h) { h.scrollIntoView({ block: 'start' }); h.focus({ preventScroll: true }); }
  };
  useEffect(() => { const t = setTimeout(() => setTerm(search.trim()), 400); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [filter, sort, term, which]);
  useEffect(() => {
    let live = true;
    const userChange = lastAsked.current !== asked;
    lastAsked.current = asked;
    setError('');
    setLoading(true);
    setSaid(userChange ? 'Loading…' : '');
    fetchJobs({ candidate_id: candidateId, exclude_applied: true, exclude_dismissed: true, sort_by: sort, search: term || undefined, page, limit: 25, compact: true,
      ...list.filters,
      eligibility: filter === 'INDIA' ? 'ELIGIBLE' : undefined, workplace_type: filter === 'REMOTE' ? 'REMOTE_ANY' : undefined })
      .then((r) => { if (live) { setJobs(r.jobs); setCount(r.total); setLoading(false); if (userChange) setSaid(`${r.total} job${r.total === 1 ? '' : 's'} found.`); } })
      .catch(() => { if (live) { setError(loadFailed('the list')); setLoading(false); setSaid(''); } });
    return () => { live = false; };
  }, [candidateId, filter, sort, term, page, refreshKey, which]);   // eslint-disable-line react-hooks/exhaustive-deps
  const pages = Math.max(1, Math.ceil(count / 25));
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-stone-200/90 p-4 shadow-sm space-y-4">
        {/* the count only when it is this answer's: not while loading, not after a failed load */}
        <h2 ref={heading} tabIndex={-1} className="text-xl font-bold text-slate-900 scroll-mt-20 rounded-lg outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2" data-testid="list-heading">{list.title}{loading || error ? '' : ` (${count})`}</h2>
        {/* site QA 21 Nov: the search also matches the posting text, so the box says so; the placeholder is slate-500 (4.8:1 on white) */}
        <input type="search" aria-label="Search jobs" placeholder="Search titles, employers, places or posting text" value={search} onChange={(e) => setSearch(e.target.value)}
          className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base placeholder:text-slate-500" />
        <div className="flex flex-wrap gap-3" role="group" aria-label="Show">
          {FILTERS.map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={filter === k ? btnChosen : btnPlain}>{l}</button>)}
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white">
            <option value="score_desc">Best match first</option><option value="date_desc">Newest first</option>
          </select>
        </div>
      </div>
      {error && <p role="alert" className="text-base text-rose-800">{error}</p>}
      <p role="status" aria-atomic="true" className="sr-only" data-testid="list-status">{said}</p>
      {loading && jobs !== null && <p className="text-base text-slate-600" aria-hidden="true">Loading…</p>}
      {/* after a failed load the earlier cards are not shown as the answer */}
      <div aria-busy={loading} data-testid="list-body" className={`space-y-4 ${loading && jobs !== null ? 'opacity-50 pointer-events-none' : ''}`}>
        {error ? null : jobs === null ? <LoadingCards /> : jobs.length === 0 ? (loading ? null : <p className="text-base text-slate-600">No jobs here.</p>) : jobs.map((j) => <JobCard key={j.id} job={j} {...actions} />)}
      </div>
      {pages > 1 && !error && (
        <div className="flex items-center gap-3">
          <button type="button" className={btnPlain} disabled={loading || page <= 1} onClick={() => turnPage(page - 1)}>Previous</button>
          <span className="text-sm text-slate-700">Page {page} of {pages}</span>
          <button type="button" className={btnPlain} disabled={loading || page >= pages} onClick={() => turnPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
};

export const HiddenView: React.FC<{ candidateId: string; actions: CardActions; onRestore: (job: Job) => void; refreshKey: number }> = ({ candidateId, actions, onRestore, refreshKey }) => {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { let live = true; fetchHiddenJobs(candidateId).then((j) => { if (live) { setJobs(j); setError(''); } }).catch(() => { if (live) setError(loadFailed('the hidden jobs')); }); return () => { live = false; }; }, [candidateId, refreshKey]);
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-slate-900">Hidden jobs{jobs ? ` (${jobs.length})` : ''}</h2>
      <p className="text-base text-slate-700">Jobs you marked Not for me. Restore one to put it back where it was.</p>
      {error ? <p role="alert" className="text-base text-rose-800">{error}</p> : jobs === null ? <LoadingCards /> : jobs.length === 0 ? <p className="text-base text-slate-600">Nothing hidden.</p>
        : jobs.map((j) => <JobCard key={j.id} job={j} onOpen={actions.onOpen} onPosting={actions.onPosting} onRestore={onRestore} />)}
    </div>
  );
};
