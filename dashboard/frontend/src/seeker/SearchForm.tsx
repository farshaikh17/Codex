// "What are you looking for?": plain choices that become the person's own search rules (worker/profiles/choices.ts). Used by the person and by the operator.
import React, { useEffect, useState } from 'react';
import { Choices, SearchSetup, fetchSearch, saveSearch, screenJobs } from '../workspaceApi';
import { btnPlain, btnPrimary, btnChosen } from './JobCard';

export const field = 'mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base bg-white';
const label = 'block text-sm font-medium text-slate-800';
const LISTS = ['titles', 'avoid', 'skills', 'languages'] as const;
type Lists = Record<(typeof LISTS)[number], string>;

export const SearchForm: React.FC<{ clientId?: string; onDone: (added: number, changed: boolean) => void }> = ({ clientId, onDone }) => {
  const [setup, setSetup] = useState<SearchSetup | null>(null);
  const [c, setC] = useState<Choices | null>(null);
  const [lists, setLists] = useState<Lists>({ titles: '', avoid: '', skills: '', languages: '' });
  const [years, setYears] = useState('');
  const [error, setError] = useState('');
  const [state, setState] = useState<'' | 'saving' | 'looking'>('');
  const [found, setFound] = useState(0);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true; setError('');
    fetchSearch(clientId).then((s) => { if (!live) return; setSetup(s); setC(s.choices); setYears(s.set || s.choices.years ? String(s.choices.years) : ''); setLists(Object.fromEntries(LISTS.map((k) => [k, s.choices[k].join(', ')])) as Lists); })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [clientId, again]);
  if (!setup || !c) return error ? <div role="alert" className="text-base text-rose-900 space-y-2"><p>{error}</p><button type="button" className={btnPlain} onClick={() => setAgain((n) => n + 1)}>Try again</button></div> : <p role="status" className="text-base text-slate-600">Loading…</p>;
  if (!setup.editable) return <p className="text-base text-slate-700">{clientId ? 'This person keeps the built-in rules, which are tuned in the code.' : 'Your search is tuned by hand. To change it, send us a message at the bottom of this page.'}</p>;
  const set = (p: Partial<Choices>) => setC({ ...c, ...p });
  const toggle = (k: string) => set({ families: c.families.includes(k) ? c.families.filter((x) => x !== k) : [...c.families, k] });
  const o = setup.options, busy = !!state;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    if (years.trim() === '') { setError('Enter your years of experience. Use 0 if you are starting out.'); return; }
    const out = { ...c, years: Number(years), ...Object.fromEntries(LISTS.map((k) => [k, lists[k].split(/[,\n]/).map((x) => x.trim()).filter(Boolean)])) } as Choices;
    setState('saving'); setFound(0);
    try {
      const { changed } = await saveSearch(out, clientId);
      setState('looking');
      const added = await screenJobs(setFound, clientId);
      onDone(added, changed);
    } catch (err: any) { setError(err.message); }
    setState('');
  };
  const text = (k: keyof Lists, name: string, hint: string) => (
    <label className={label}>{name}<span className="block font-normal text-slate-600">{hint}</span>
      <input name={k} value={lists[k]} onChange={(e) => setLists({ ...lists, [k]: e.target.value })} className={field} /></label>
  );
  return (
    <form onSubmit={submit} className="space-y-5" data-testid="search-form">
      <fieldset><legend className={label}>What kind of work? <span className="font-normal text-slate-600">Up to 5.</span></legend>
        <div className="mt-2 flex flex-wrap gap-2">{o.families.map((f) => { const on = c.families.includes(f.key); return (
          <button key={f.key} type="button" aria-pressed={on} title={f.examples.join(', ')} disabled={!on && c.families.length >= 5} onClick={() => toggle(f.key)} className={`${on ? btnChosen : btnPlain} disabled:opacity-50`}>{f.label}</button>); })}</div>
      </fieldset>
      {text('titles', 'Job titles you want', 'Separate with commas, for example: insights partner, data lead')}
      {text('skills', 'Your main skills', 'Separate with commas. Jobs that name them rank higher.')}
      {text('avoid', 'Words to rank lower', 'Titles with these words go down, for example: intern, night shift')}
      <div className="grid sm:grid-cols-2 gap-4">
        <label className={label}>Years of experience<input name="years" type="number" inputMode="numeric" min={0} max={50} value={years} onChange={(e) => setYears(e.target.value)} className={field} /></label>
        <label className={label}>Your level<select name="level" value={c.level} onChange={(e) => set({ level: e.target.value })} className={field}>{o.levels.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select></label>
        <label className={label}>Country you live in<select name="home" value={c.home} onChange={(e) => set({ home: e.target.value, other_countries: c.other_countries.filter((x) => x !== e.target.value) })} className={field}>{o.countries.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</select></label>
        <label className={label}>Where do you want to work?<select name="work" value={c.work} onChange={(e) => set({ work: e.target.value })} className={field}>{o.work.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
      </div>
      {c.work !== 'remote' && <details className="text-base" open={c.other_countries.length > 0 || undefined}><summary className="cursor-pointer min-h-[44px] flex items-center font-medium text-sm">Other countries where you can already work{c.other_countries.length ? ` (${c.other_countries.length})` : ''}</summary>
        <div className="flex flex-wrap gap-2">{o.countries.filter((x) => x.code !== c.home).map((x) => { const on = c.other_countries.includes(x.code); return (
          <button key={x.code} type="button" aria-pressed={on} disabled={!on && c.other_countries.length >= 5} onClick={() => set({ other_countries: on ? c.other_countries.filter((y) => y !== x.code) : [...c.other_countries, x.code] })} className={`${on ? btnChosen : btnPlain} disabled:opacity-50`}>{x.name}</button>); })}</div></details>}
      {text('languages', 'Languages you can work in', 'Separate with commas')}
      <div>
        {c.work !== 'remote' && <label className="flex items-center gap-3 min-h-[44px] text-base"><input type="checkbox" className="w-5 h-5" checked={c.abroad} onChange={(e) => set({ abroad: e.target.checked })} />Also jobs abroad that offer a visa</label>}
        <label className="flex items-center gap-3 min-h-[44px] text-base"><input type="checkbox" className="w-5 h-5" checked={c.part_time} onChange={(e) => set({ part_time: e.target.checked })} />Also part-time and freelance work</label>
      </div>
      {error && <p role="alert" className="text-base text-rose-900 bg-rose-50 border border-rose-200 rounded-xl p-3">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className={`${btnPrimary} disabled:opacity-60`}>{setup.set ? 'Save and find jobs again' : 'Save and find my jobs'}</button>
        <span role="status" className="text-base text-slate-700">{state === 'saving' ? 'Saving…' : state === 'looking' ? `Looking through the open jobs… ${found} on your list so far` : ''}</span>
      </div>
      {setup.set && <p className="text-sm text-slate-600">Changing your search replaces the jobs you have not acted on. Your applications and marks stay.</p>}
    </form>
  );
};
