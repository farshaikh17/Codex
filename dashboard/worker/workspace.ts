// A person's own workspace: what they are looking for, their CV text and standard answers, their drafts per job, their progress, and their messages to us
// (migration 0033). Every function takes the person's id from the sign-in (index.ts), never from the request.
import { BUILTIN_IDS } from './clients';
import { screeningStatements, SCREEN_FIELDS } from './discovery';
import { parseChoices, choicesConfig, matchWords, formOptions, type Choices } from './profiles/choices';
import { phrases } from './profiles/families';
import type { Answer } from './sessions';

const nowS = () => Math.floor(Date.now() / 1000);
const parse = (s: any, fallback: any) => { try { return JSON.parse(s) ?? fallback; } catch { return fallback; } };
const ok = (body: any): Answer => ({ status: 200, body }), bad = (error: string, status = 400): Answer => ({ status, body: { error } });
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max) : '');

// ---- what they are looking for -------------------------------------------------------------------------------------------
export const SEARCH_CHANGES_PER_DAY = 3, SCREEN_BATCH = 40, SCREEN_LOOK = 1500;
// A screened job costs about 10 row writes and the free database has 100,000 a day for everyone, so this fills a list with the newest fitting jobs and stops here.
export const SCREEN_MAX = 600;
export async function readSearch(db: D1Database, cid: string) {
  const [row, cand] = await Promise.all([db.prepare('SELECT choices, updated_at FROM person_search WHERE candidate_id = ?').bind(cid).first<any>(),
    db.prepare('SELECT c.primary_skills, c.target_roles, c.total_years_experience, p.search_profile FROM candidates c LEFT JOIN client_profiles p ON p.candidate_id = c.id WHERE c.id = ?').bind(cid).first<any>()]);
  // a person set up before this form existed starts from what is already stored about them
  const years = Number(cand?.total_years_experience) || 0;
  const start: Choices = { families: [], titles: [...new Set([...parse(cand?.target_roles, []), ...(parse(cand?.search_profile, {}).role_keywords || [])])].slice(0, 15) as string[], avoid: (parse(cand?.search_profile, {}).avoid_keywords || []).slice(0, 20), skills: parse(cand?.primary_skills, []).slice(0, 30), years, level: years >= 8 ? 'senior' : years >= 2 ? 'experienced' : 'starting',
    home: 'IN', work: 'remote', other_countries: [], abroad: false, languages: ['English'], part_time: false };
  return { editable: !BUILTIN_IDS.includes(cid), set: !!row, choices: row ? parse(row.choices, start) : start, options: formOptions() };
}
/** Saves the choices, the config they become, and drops the old matches nobody acted on. The caller then screens (screenNext) until nothing is left. */
export async function saveSearch(db: D1Database, cid: string, body: any, limited: boolean): Promise<Answer> {
  if (BUILTIN_IDS.includes(cid)) return bad('Your search is tuned by hand. Send us a message with what should change.', 409);
  const p = parseChoices(body); if (!p.ok) return bad(p.error);
  const cfg = choicesConfig(p.value); if (!cfg.ok) return bad(cfg.error);
  const c = p.value, words = matchWords(c), config = JSON.stringify(cfg.config), choices = JSON.stringify(c), day = new Date().toISOString().slice(0, 10), now = nowS();
  if (config.length > 16384 || choices.length > 8192) return bad('That is too much text. Shorten the lists.');
  const old = await db.prepare('SELECT choices, changed_day, changes_today FROM person_search WHERE candidate_id = ?').bind(cid).first<any>();
  if (old?.choices === choices) return ok({ saved: true, changed: false });
  const n = old?.changed_day === day ? old.changes_today : 0;
  // each change screens the open jobs again, and the free database has a daily allowance everyone shares
  if (limited && n >= SEARCH_CHANGES_PER_DAY) return bad('You have changed your search three times today. Try again tomorrow.', 429);
  const untouched = (t: string) => `DELETE FROM ${t} WHERE candidate_id = ?1 AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id = ?1 AND a.job_id = ${t}.job_id)
    AND NOT EXISTS (SELECT 1 FROM job_feedback f WHERE f.candidate_id = ?1 AND f.job_id = ${t}.job_id)`;
  const decided = 'SELECT job_id FROM candidate_qualifications WHERE candidate_id = ?1 AND manual_override_status IS NOT NULL';
  await db.batch([
    db.prepare(`INSERT INTO person_search(candidate_id, choices, changed_day, changes_today, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(candidate_id) DO UPDATE SET choices = excluded.choices, changed_day = excluded.changed_day, changes_today = excluded.changes_today, updated_at = excluded.updated_at`).bind(cid, choices, day, n + 1, now),
    db.prepare(`INSERT INTO candidate_profile_configs(candidate_id, config, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(candidate_id) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at`).bind(cid, config),
    db.prepare(`UPDATE candidates SET primary_skills = ?, target_roles = ?, total_years_experience = ?, qualification_threshold = 60, updated_at = datetime('now') WHERE id = ?`).bind(JSON.stringify(c.skills), JSON.stringify(c.titles), c.years, cid),
    db.prepare(`UPDATE client_profiles SET search_profile = json_set(COALESCE(search_profile, '{}'), '$.role_keywords', json(?)), updated_at = datetime('now') WHERE candidate_id = ?`).bind(JSON.stringify(words.slice(0, 40)), cid),
    db.prepare(`${untouched('candidate_job_scores')} AND job_id NOT IN (${decided})`).bind(cid),
    db.prepare(`${untouched('candidate_qualifications')} AND manual_override_status IS NULL`).bind(cid),
  ]);
  return ok({ saved: true, changed: true });
}
/** One step of screening the open jobs: looks at up to SCREEN_LOOK titles, newest first, and scores up to SCREEN_BATCH that match the person's words. */
export async function screenNext(db: D1Database, cid: string, cursor: number | null): Promise<Answer> {
  const row = await db.prepare('SELECT choices FROM person_search WHERE candidate_id = ?').bind(cid).first<any>();
  const cand = await db.prepare('SELECT c.*, pc.config AS profile_config FROM candidates c JOIN candidate_profile_configs pc ON pc.candidate_id = c.id WHERE c.id = ?').bind(cid).first<any>();
  if (!row || !cand) return bad('Choose what you are looking for first.', 409);
  const held = (await db.prepare('SELECT COUNT(*) AS n FROM candidate_qualifications WHERE candidate_id = ?').bind(cid).first<any>())?.n || 0, room = SCREEN_MAX - held;
  if (room <= 0) return ok({ looked: 0, added: 0, good: 0, next_cursor: null });
  const re = phrases(matchWords(JSON.parse(row.choices)));
  const { results } = await db.prepare(`SELECT rowid AS rid, title FROM jobs WHERE rowid < ? AND is_active = 1 ORDER BY rowid DESC LIMIT ?`).bind(cursor ?? Number.MAX_SAFE_INTEGER, SCREEN_LOOK).all<any>();
  const hits: number[] = []; let last: number | null = null, more = (results || []).length === SCREEN_LOOK;
  for (const r of results || []) {
    if (re?.test(r.title || '')) { if (hits.length === Math.min(SCREEN_BATCH, room)) { more = room > SCREEN_BATCH; break; } hits.push(r.rid); }
    last = r.rid;
  }
  let added = 0, good = 0;
  if (hits.length) {
    const { results: jobs } = await db.prepare(`SELECT ${SCREEN_FIELDS} FROM jobs j WHERE j.rowid IN (SELECT value FROM json_each(?)) AND NOT EXISTS (SELECT 1 FROM candidate_qualifications q WHERE q.candidate_id = ? AND q.job_id = j.id)`).bind(JSON.stringify(hits), cid).all<any>();
    const made = (jobs || []).map((j) => screeningStatements(db, cand, j, new Date().toISOString(), 'person_search'));
    if (made.length) await db.batch(made.flatMap((m) => m.statements));
    added = made.length; good = made.filter((m) => m.result.status === 'NEEDS_REVIEW' && m.result.score >= 60).length;
  }
  return ok({ looked: (results || []).length, added, good, next_cursor: more ? last : null });
}

// ---- CV, standard answers, goal ----------------------------------------------------------------------------------------------
export const STANDARD_QUESTIONS = ['Tell us about yourself', 'Why do you want this kind of role?', 'Notice period', 'Salary expectation', 'Right to work and visa', 'Willing to relocate or travel?', 'LinkedIn or portfolio link'];
export type Kit = { cv_text: string; answers: { question: string; answer: string }[]; weekly_goal: number; steps_hidden: boolean };
export async function readKit(db: D1Database, cid: string): Promise<Kit> {
  const r = await db.prepare('SELECT * FROM person_kit WHERE candidate_id = ?').bind(cid).first<any>();
  return { cv_text: r?.cv_text || '', answers: parse(r?.answers, []), weekly_goal: r?.weekly_goal ?? 5, steps_hidden: !!r?.steps_hidden };
}
export async function saveKit(db: D1Database, cid: string, b: any): Promise<Answer> {
  if (!b || typeof b !== 'object') return bad('Nothing to save.');
  if (typeof b.cv_text === 'string' && b.cv_text.length > 30000) return bad('Your CV text is too long. Keep it under 30,000 characters.');
  const cur = await readKit(db, cid);
  const answers = Array.isArray(b.answers) ? b.answers.map((a: any) => ({ question: text(a?.question, 200), answer: text(a?.answer, 2000) })).filter((a: any) => a.question && a.answer) : cur.answers;
  if (answers.length > 25 || JSON.stringify(answers).length > 30000) return bad('Too many answers. Keep up to 25.');
  const goal = b.weekly_goal === undefined ? cur.weekly_goal : Number(b.weekly_goal);
  if (!(Number.isInteger(goal) && goal >= 1 && goal <= 50)) return bad('Your weekly goal must be 1 to 50.');
  const next: Kit = { cv_text: b.cv_text === undefined ? cur.cv_text : text(b.cv_text, 30000), answers, weekly_goal: goal, steps_hidden: b.steps_hidden === undefined ? cur.steps_hidden : b.steps_hidden === true };
  await db.prepare(`INSERT INTO person_kit(candidate_id, cv_text, answers, weekly_goal, steps_hidden, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(candidate_id) DO UPDATE SET
    cv_text = excluded.cv_text, answers = excluded.answers, weekly_goal = excluded.weekly_goal, steps_hidden = excluded.steps_hidden, updated_at = excluded.updated_at`)
    .bind(cid, next.cv_text, JSON.stringify(next.answers), next.weekly_goal, next.steps_hidden ? 1 : 0, nowS()).run();
  return ok(next);
}

// ---- drafts per job --------------------------------------------------------------------------------------------------------------
export const DRAFT_KINDS: Record<string, string> = { cover_note: 'Cover note', cv_changes: 'CV changes for this job', answers: 'Answers to their questions', message: 'Message to someone there', interview: 'Interview preparation' };
const DRAFTS_MAX = 1000;
export async function readDrafts(db: D1Database, cid: string, jobId: string) {
  const { results } = await db.prepare('SELECT kind, body, written_by, updated_at FROM job_drafts WHERE candidate_id = ? AND job_id = ?').bind(cid, jobId).all<any>();
  return { job_id: jobId, kinds: DRAFT_KINDS, drafts: results || [] };
}
export async function saveDraft(db: D1Database, cid: string, b: any, by: 'person' | 'assistant'): Promise<Answer> {
  const jobId = String(b?.job_id || ''), kind = String(b?.kind || ''), body = text(b?.body, 12001);
  if (!DRAFT_KINDS[kind]) return bad(`kind must be one of ${Object.keys(DRAFT_KINDS).join(', ')}`);
  if (body.length > 12000) return bad('This draft is too long. Keep it under 12,000 characters.');
  if (!body) { await db.prepare('DELETE FROM job_drafts WHERE candidate_id = ? AND job_id = ? AND kind = ?').bind(cid, jobId, kind).run(); return ok(await readDrafts(db, cid, jobId)); }
  // only a job on this person's own list or in their applications
  if (!(await db.prepare(`SELECT 1 AS ok FROM jobs j WHERE j.id = ?2 AND (EXISTS (SELECT 1 FROM candidate_qualifications q WHERE q.candidate_id = ?1 AND q.job_id = j.id) OR EXISTS (SELECT 1 FROM applications a WHERE a.candidate_id = ?1 AND a.job_id = j.id))`).bind(cid, jobId).first()))
    return bad('That job is not on your list.', 404);
  if ((await db.prepare('SELECT COUNT(*) AS n FROM job_drafts WHERE candidate_id = ?').bind(cid).first<any>())?.n >= DRAFTS_MAX) return bad('You have reached 1,000 saved drafts. Delete some first.', 409);
  await db.prepare(`INSERT INTO job_drafts(candidate_id, job_id, kind, body, written_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(candidate_id, job_id, kind) DO UPDATE SET
    body = excluded.body, written_by = excluded.written_by, updated_at = excluded.updated_at`).bind(cid, jobId, kind, body, by, nowS()).run();
  return ok(await readDrafts(db, cid, jobId));
}

// ---- progress ----------------------------------------------------------------------------------------------------------------------
export const QUIET_DAYS = 10;
const REPLIED = ['SCREENING', 'INTERVIEWING', 'OFFER'], WAITING = ['APPLIED', 'SUBMITTED'];
/** Pure: the numbers of "How it is going" from the person's own records. `apps`: status, applied_at, touched (last change), next (follow-up date), reached (any reply stage, ever), interviewed. */
export function progressOf(apps: any[], tz: string, now = new Date()) {
  let zone = tz; try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { zone = 'UTC'; }
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const at = (s: any) => { const t = s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(String(s)) ? s : String(s).replace(' ', 'T') + 'Z') : null; return t && !isNaN(+t) ? t : null; };
  const monday = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
  const today = day(now), start = monday(today), weeks = Array.from({ length: 8 }, (_, i) => { const d = new Date(start + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7 * (7 - i)); return { week: d.toISOString().slice(0, 10), applied: 0 }; });
  const sent = apps.filter((a) => !['SAVED', 'REVIEWING'].includes(a.status) && (a.applied_at || a.status !== 'WITHDRAWN'));
  for (const a of sent) { const t = at(a.applied_at); if (!t) continue; const w = weeks.find((x) => x.week === monday(day(t))); if (w) w.applied++; }
  const old = (a: any) => { const t = at(a.touched) || at(a.applied_at); return !!t && +now - +t > QUIET_DAYS * 86400000; };
  const quiet = sent.filter((a) => WAITING.includes(a.status) && old(a) && !(a.next && a.next >= today)).map((a) => ({ job_id: a.job_id, title: a.title, company: a.company, applied_at: a.applied_at }));
  return { this_week: weeks[7].applied, weeks, sent: sent.length, replies: sent.filter((a) => a.reached || REPLIED.includes(a.status)).length, interviews: sent.filter((a) => a.interviewed || ['INTERVIEWING', 'OFFER'].includes(a.status)).length,
    offers: sent.filter((a) => a.status === 'OFFER').length, closed: sent.filter((a) => a.status === 'REJECTED').length, quiet: quiet.slice(0, 20), quiet_count: quiet.length, quiet_days: QUIET_DAYS };
}
export async function readProgress(db: D1Database, cid: string, realApp: string) {
  const ever = (st: string) => `EXISTS (SELECT 1 FROM application_history h WHERE h.candidate_id = a.candidate_id AND h.job_id = a.job_id AND h.new_status IN (${st}))`;
  const [{ results }, cand, kit] = await Promise.all([
    db.prepare(`SELECT a.job_id, a.status, a.applied_at, a.updated_at AS touched, f.follow_up_at AS next, j.title, j.company, ${ever("'SCREENING','INTERVIEWING','OFFER'")} AS reached, ${ever("'INTERVIEWING','OFFER'")} AS interviewed
      FROM applications a LEFT JOIN jobs j ON j.id = a.job_id LEFT JOIN application_followups f ON f.candidate_id = a.candidate_id AND f.job_id = a.job_id WHERE a.candidate_id = ? AND ${realApp} ORDER BY a.applied_at LIMIT 2000`).bind(cid).all<any>(),
    db.prepare('SELECT primary_timezone FROM candidates WHERE id = ?').bind(cid).first<any>(), readKit(db, cid)]);
  return { goal: kit.weekly_goal, ...progressOf(results || [], cand?.primary_timezone || 'Asia/Kolkata') };
}
/** The first steps for a new person, and whether each is done. */
export async function readSteps(db: D1Database, cid: string) {
  const [r, kit] = await Promise.all([db.prepare(`SELECT EXISTS(SELECT 1 FROM person_search WHERE candidate_id = ?1) AS search, EXISTS(SELECT 1 FROM oauth_grants WHERE candidate_id = ?1 AND access_hash IS NOT NULL) AS app,
    EXISTS(SELECT 1 FROM applications WHERE candidate_id = ?1 AND status NOT IN ('SAVED','REVIEWING')) AS applied`).bind(cid).first<any>(), readKit(db, cid)]);
  const list = [...(BUILTIN_IDS.includes(cid) ? [] : [{ key: 'search', label: 'Say what you are looking for', done: !!r?.search }]), { key: 'kit', label: 'Add your CV and usual answers', done: !!kit.cv_text },
    { key: 'app', label: 'Connect Claude to help you write', done: !!r?.app }, { key: 'apply', label: 'Send your first application', done: !!r?.applied }];
  return { hidden: kit.steps_hidden || list.every((s) => s.done), list };
}

// ---- messages to us --------------------------------------------------------------------------------------------------------------
export async function saveFeedback(db: D1Database, cid: string, b: any): Promise<Answer> {
  const message = text(b?.message, 2000); if (message.length < 3) return bad('Write a few words first.');
  if ((await db.prepare('SELECT COUNT(*) AS n FROM person_feedback WHERE candidate_id = ? AND created_at > ?').bind(cid, nowS() - 86400).first<any>())?.n >= 20) return bad('That is a lot of messages for one day. Please continue tomorrow.', 429);
  await db.prepare('INSERT INTO person_feedback(candidate_id, page, message, created_at) VALUES (?, ?, ?, ?)').bind(cid, text(b?.page, 40).replace(/[^a-z]/gi, '') || null, message, nowS()).run();
  return ok({ sent: true });
}
export const listFeedback = async (db: D1Database) => (await db.prepare(`SELECT f.id, f.candidate_id, c.full_name, f.page, f.message, f.created_at, f.done_at FROM person_feedback f LEFT JOIN candidates c ON c.id = f.candidate_id
  ORDER BY f.done_at IS NOT NULL, f.created_at DESC LIMIT 200`).all<any>()).results || [];
/** What to ask Claude for one job, or in general. Sent to a signed-in page only (the public files name no assistant). */
export const assistantWords = { name: 'Claude', ask: 'Ask Claude to write these', written: 'Written by Claude. Check every fact before you send it.',
  prompt: 'Use my Career Job Engine connector. Read my profile and this job (job id {job}: {title}), then write a short cover note, the CV changes that fit it, and answers to likely questions. Use only facts from my CV and answers, and tell me what is missing. Save each one as a draft on the job.' };
