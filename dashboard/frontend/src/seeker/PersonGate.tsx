import React, { useCallback, useEffect, useState } from 'react';
import { SeekerApp } from './SeekerApp';
import { openForLinkPerson } from './format';
import { forgetPersonalLink, personalLink, personalLinkOpened, readSession, SESSION_ENDED_EVENT, signInWithPin, startSignIn, WriteError } from '../api';

// Nobody's jobs show without a sign-in: a personal link, and the PIN its person chose the first time they opened it (worker/sessions.ts).
type State = 'checking' | 'choose' | 'enter' | 'none' | 'offline' | 'in' | 'public';
const button = 'w-full min-h-[48px] rounded-xl bg-slate-900 text-white text-base font-semibold hover:bg-slate-800 disabled:opacity-60';
const field = 'w-full min-h-[48px] rounded-xl border border-slate-300 px-3 text-xl tracking-[0.3em]';

export const PersonGate: React.FC = () => {
  const [state, setState] = useState<State>('checking');
  const [error, setError] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    setState('checking'); setError(''); setPin(''); setAgain('');
    try {
      const opened = personalLinkOpened();
      const who = await readSession();
      if (who && !opened) { openForLinkPerson(who); setState('in'); return; }
      const link = personalLink();
      if (link) {
        try { setState(await startSignIn(link)); return; }
        catch (e) { if (!(e instanceof WriteError) || e.status !== 404) throw e; forgetPersonalLink(); setError(e.message); setState('none'); return; }
      }
      const version = await fetch('/api/version').then((r) => r.json());
      setState(version.private_people === false ? 'public' : 'none');   // a local rehearsal with PUBLIC_PEOPLE on
    } catch { setState('offline'); }
  }, []);
  useEffect(() => { check(); window.addEventListener(SESSION_ENDED_EVENT, check); return () => window.removeEventListener(SESSION_ENDED_EVENT, check); }, [check]);
  useEffect(() => { if (state !== 'in' && state !== 'public') document.title = 'Sign in · Career Job Engine'; }, [state]);

  if (state === 'in' || state === 'public') return <SeekerApp />;
  const choosing = state === 'choose';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (choosing && pin !== again) { setError('The two PINs are not the same.'); return; }
    setBusy(true); setError('');
    try {
      const who = await signInWithPin(personalLink()!, pin);
      if (!who) { setError('This browser did not keep the sign-in. Allow cookies for this site and try again.'); return; }
      openForLinkPerson(who); setPin(''); setAgain(''); setState('in');
    } catch (err) {
      if (err instanceof WriteError && err.status === 404) { forgetPersonalLink(); setState('none'); }
      setError((err as Error).message);
    } finally { setBusy(false); }
  };
  const input = (id: string, label: string, value: string, set: (v: string) => void) => (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-base font-medium text-slate-800">{label}</label>
      <input id={id} type={show ? 'text' : 'password'} inputMode="numeric" autoComplete={choosing ? 'new-password' : 'current-password'} maxLength={12} value={value}
        onChange={(e) => set(e.target.value.replace(/\D/g, ''))} className={field} />
    </div>
  );
  return (
    <main className="min-h-screen bg-[#FBF5EA] text-slate-900 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200/90 shadow-sm w-full max-w-sm p-6 space-y-4" data-testid="person-gate">
        {state === 'checking' && <p role="status" className="text-base text-slate-600">Checking your sign-in…</p>}
        {state === 'offline' && <>
          <h1 className="text-xl font-bold">Could not check your sign-in</h1>
          <p className="text-base text-slate-700">There is no connection, or the site has a problem just now.</p>
          <button type="button" className={button} onClick={check}>Try again</button>
        </>}
        {state === 'none' && <>
          <h1 className="text-xl font-bold">Open your personal link</h1>
          {error && <p role="alert" className="text-base text-rose-700">{error}</p>}
          <p className="text-base text-slate-700">Your jobs are private. Open the personal link you were sent, on this device, to sign in.</p>
          <p className="text-sm text-slate-600">No link, or it does not work? Ask the person who set this up for you.</p>
          <p className="text-sm"><a className="underline inline-flex items-center min-h-[44px]" href="/app?operator=1">Operator sign-in</a></p>
        </>}
        {(state === 'enter' || choosing) && (
          <form onSubmit={submit} className="space-y-4" aria-label={choosing ? 'Choose your PIN' : 'Enter your PIN'}>
            <h1 className="text-xl font-bold">{choosing ? 'Choose your PIN' : 'Enter your PIN'}</h1>
            <p className="text-base text-slate-700">{choosing ? 'Pick 6 to 12 digits only you know. After this, your link opens only with your PIN.' : 'Use the PIN you chose when you first opened your link.'}</p>
            {input('pin', choosing ? 'New PIN' : 'PIN', pin, setPin)}
            {choosing && input('pin-again', 'Same PIN again', again, setAgain)}
            <label className="flex items-center gap-2 min-h-[44px] text-base"><input type="checkbox" className="w-5 h-5" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show PIN</label>
            {error && <p role="alert" className="text-base text-rose-700">{error}</p>}
            <button type="submit" disabled={busy || pin.length < 6} className={button}>{busy ? 'Checking…' : choosing ? 'Save PIN and open' : 'Open my jobs'}</button>
            {!choosing && <p className="text-sm text-slate-600">Forgot it? Ask the person who sent your link to reset it.</p>}
          </form>
        )}
      </div>
    </main>
  );
};
