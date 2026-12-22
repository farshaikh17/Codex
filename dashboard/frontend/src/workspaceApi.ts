// The signed-in person's own workspace (worker/workspace.ts), and the operator's side of it.
import { API_BASE, authedFetch, jsonOrThrow } from './api';

export interface Choices { families: string[]; titles: string[]; avoid: string[]; skills: string[]; years: number; level: string; home: string; work: string; other_countries: string[]; abroad: boolean; languages: string[]; part_time: boolean }
export interface SearchSetup { editable: boolean; set: boolean; choices: Choices; options: { families: { key: string; label: string; examples: string[] }[]; countries: { code: string; name: string }[]; levels: { key: string; label: string }[]; work: { key: string; label: string }[] } }
export interface Kit { cv_text: string; answers: { question: string; answer: string }[]; weekly_goal: number; steps_hidden: boolean; questions?: string[] }
export interface Draft { kind: string; body: string; written_by: string; updated_at: number }
export interface Drafts { job_id: string; kinds: Record<string, string>; drafts: Draft[]; assistant?: { name: string; ask: string; written: string; prompt: string } }
export interface Progress { goal: number; this_week: number; weeks: { week: string; applied: number }[]; sent: number; replies: number; interviews: number; offers: number; closed: number; quiet_count: number; quiet_days: number;
  quiet: { job_id: string; title: string | null; company: string | null; applied_at: string | null }[]; steps: { hidden: boolean; list: { key: string; label: string; done: boolean }[] } }
export interface FeedbackItem { id: number; candidate_id: string; full_name: string | null; page: string | null; message: string; created_at: number; done_at: number | null }

const call = async (path: string, what: string, method = 'GET', body?: unknown) => jsonOrThrow(await authedFetch(`${API_BASE}${path}`, { method, cache: 'no-store', ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }), what);
/** clientId: the operator setting it up for someone; without it, the signed-in person's own. */
const base = (clientId?: string) => (clientId ? `/clients/${encodeURIComponent(clientId)}` : '/me');
export const fetchSearch = (clientId?: string): Promise<SearchSetup> => call(`${base(clientId)}/search`, 'Loading your search');
export const saveSearch = (c: Choices, clientId?: string): Promise<{ changed: boolean }> => call(`${base(clientId)}/search`, 'Saving your search', 'PUT', c);
// At most this many steps of 40 matching jobs: the newest come first, and the daily search adds from there.
const MAX_STEPS = 40;
/** Screens the open jobs until none are left; `tell` hears how many fit so far. A refusal after the first step ends it quietly: what was found stays. */
export async function screenJobs(tell: (added: number) => void, clientId?: string): Promise<number> {
  let cursor: number | null = null, added = 0;
  for (let i = 0; i < MAX_STEPS; i++) {
    let r: any;
    try { r = await call(`${base(clientId)}/screen${cursor ? `?cursor=${cursor}` : ''}`, 'Looking through the jobs', 'POST', {}); } catch (e) { if (!i) throw e; break; }
    added += r.added; tell(added); cursor = r.next_cursor;
    if (!cursor) break;
  }
  return added;
}
export const fetchKit = (): Promise<Kit> => call('/me/kit', 'Loading your profile');
export const saveKit = (k: Partial<Kit>): Promise<Kit> => call('/me/kit', 'Saving', 'PUT', k);
export const fetchDrafts = (jobId: string): Promise<Drafts> => call(`/me/drafts?job_id=${encodeURIComponent(jobId)}`, 'Loading your drafts');
export const saveDraft = (jobId: string, kind: string, body: string): Promise<Drafts> => call('/me/drafts', 'Saving the draft', 'PUT', { job_id: jobId, kind, body });
export const fetchProgress = (): Promise<Progress> => call('/me/progress', 'Loading your progress');
export const sendFeedback = (message: string, page: string): Promise<unknown> => call('/me/feedback', 'Sending', 'POST', { message, page });
export const fetchFeedback = async (): Promise<FeedbackItem[]> => (await call('/feedback', 'Loading messages')).feedback;
export const markFeedback = (id: number, done: boolean): Promise<unknown> => call(`/feedback/${id}`, 'Saving', 'PUT', { done });
