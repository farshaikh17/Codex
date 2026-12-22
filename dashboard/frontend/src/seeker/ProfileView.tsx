// "My profile": what the person is looking for, their CV text, their usual answers and their weekly goal.
import React, { useCallback, useEffect, useState } from 'react';
import { Kit, fetchKit, saveKit } from '../workspaceApi';
import { btnPlain, btnPrimary } from './JobCard';
import { SearchForm, field } from './SearchForm';

const card = 'bg-white rounded-2xl border border-stone-200/90 p-4 sm:p-6 shadow-sm space-y-4';
export const ProfileView: React.FC<{ toast: (m: string) => void; onSearchChanged: () => void; onList: () => void }> = ({ toast, onSearchChanged, onList }) => {
  const [kit, setKit] = useState<Kit | null>(null);
  const [cv, setCv] = useState('');
  const [answers, setAnswers] = useState<{ question: string; answer: string }[]>([]);
  const [goal, setGoal] = useState('5');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<number | null>(null);
  const take = (k: Kit) => { setKit((old) => ({ ...k, questions: k.questions || old?.questions })); };
  const load = useCallback(() => { setError(''); fetchKit().then((k) => { take(k); setCv(k.cv_text); setGoal(String(k.weekly_goal));
    const have = new Set(k.answers.map((a) => a.question)); setAnswers([...k.answers, ...(k.questions || []).filter((q) => !have.has(q)).map((question) => ({ question, answer: '' }))]); }).catch((e) => setError(e.message)); }, []);
  useEffect(load, [load]);
  const save = async (part: Partial<Kit>, said: string) => { setBusy(true); setError(''); try { take(await saveKit(part)); toast(said); } catch (e: any) { setError(e.message); } setBusy(false); };
  const setAnswer = (i: number, p: Partial<{ question: string; answer: string }>) => setAnswers(answers.map((a, n) => (n === i ? { ...a, ...p } : a)));
  const standard = kit?.questions || [];
  return (
    <div className="max-w-2xl mx-auto space-y-4" data-testid="profile-view">
      <h2 className="text-2xl font-bold">My profile</h2>
      <section className={card}><h3 className="text-lg font-bold">What are you looking for?</h3>
        <SearchForm onDone={(added, changed) => { toast(changed || added ? `Done. ${added} job${added === 1 ? '' : 's'} on your list.` : 'Nothing new. Your list is up to date.'); setFound(added); onSearchChanged(); }} />
        {found !== null && <div data-testid="search-done" className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 p-4 text-base space-y-3"><p>{found > 0 ? `${found} open job${found === 1 ? '' : 's'} added to your list.` : 'No new open jobs fit right now.'} The next daily update looks for more and picks your best matches.</p><button type="button" className={btnPlain} onClick={onList}>See my list</button></div>}</section>
      {error && <div role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-base space-y-2"><p>{error}</p>{!kit && <button type="button" className={btnPlain} onClick={load}>Try again</button>}</div>}
      {kit && <>
        <section className={card}><h3 className="text-lg font-bold">Your CV</h3>
          <label className="block text-sm text-slate-700">Paste the text of your CV. It is kept private and used only to help you write applications.
            <textarea name="cv" rows={10} maxLength={30000} value={cv} onChange={(e) => setCv(e.target.value)} className={`${field} py-3`} /></label>
          <button type="button" disabled={busy || cv.trim() === kit.cv_text} className={`${btnPrimary} disabled:opacity-60`} onClick={() => save({ cv_text: cv }, cv.trim() ? 'CV saved' : 'CV removed')}>Save CV</button>
        </section>
        <section className={card}><h3 className="text-lg font-bold">Your usual answers</h3>
          <p className="text-base text-slate-700">Forms ask the same things again and again. Write each answer once, then copy it from any job.</p>
          {answers.map((a, i) => <div key={i}>
            {standard.includes(a.question) ? <label className="block text-sm font-medium text-slate-800">{a.question}<textarea rows={2} maxLength={2000} value={a.answer} onChange={(e) => setAnswer(i, { answer: e.target.value })} className={`${field} py-2 font-normal`} /></label>
              : <><input aria-label={`Question ${i + 1}`} placeholder="The question" maxLength={200} value={a.question} onChange={(e) => setAnswer(i, { question: e.target.value })} className={field} />
                <textarea aria-label={`Answer ${i + 1}`} placeholder="Your answer" rows={2} maxLength={2000} value={a.answer} onChange={(e) => setAnswer(i, { answer: e.target.value })} className={`${field} py-2`} /></>}</div>)}
          <div className="flex flex-wrap gap-3">
            <button type="button" disabled={busy} className={`${btnPrimary} disabled:opacity-60`} onClick={() => save({ answers }, 'Answers saved')}>Save answers</button>
            {answers.length < 25 && <button type="button" className={btnPlain} onClick={() => setAnswers([...answers, { question: '', answer: '' }])}>Add a question</button>}
          </div></section>
        <section className={card}><h3 className="text-lg font-bold">Weekly goal</h3>
          <label className="block text-sm text-slate-700">Applications you want to send each week<input name="goal" type="number" inputMode="numeric" min={1} max={50} value={goal} onChange={(e) => setGoal(e.target.value)} className={`${field} max-w-[8rem]`} /></label>
          <button type="button" disabled={busy || goal === String(kit.weekly_goal)} className={`${btnPrimary} disabled:opacity-60`} onClick={() => save({ weekly_goal: Number(goal) }, 'Goal saved')}>Save goal</button></section>
      </>}
    </div>
  );
};
