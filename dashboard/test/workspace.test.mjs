// A person's own workspace (worker/workspace.ts, migration 0033), on the real Worker in private mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb, loadWorker, makeEnv, ADMIN_KEY } from './harness.mjs';
import { progressOf } from '../worker/workspace.ts';
import { parseChoices, choicesConfig } from '../worker/profiles/choices.ts';
import { engineConfig } from '../worker/profiles/dispatch.ts';

const F = 'farhan_shaikh', S = 'sana_ansari', SITE = 'https://test.invalid', PIN = '204816';
const worker = await loadWorker();
const req = async (env, method, path, { body, key, cookie, origin = SITE } = {}) => {
  const res = await worker.fetch(new Request(SITE + path, { method, headers: { ...(origin ? { Origin: origin } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
};
const CHOICES = { families: ['data_analytics'], titles: ['Insights Partner'], avoid: ['intern'], skills: ['SQL', 'Tableau'], years: 4, level: 'experienced', home: 'IN', work: 'both', other_countries: [], abroad: false, languages: ['English'], part_time: false };
async function world() {
  const { sqlite, d1 } = createDb(), env = makeEnv(d1, { PUBLIC_PEOPLE: undefined }), run = (sql, ...p) => sqlite.prepare(sql).run(...p), op = (m, p, body) => req(env, m, p, { key: ADMIN_KEY, body });
  for (const id of [F, S]) run("INSERT INTO candidates(id,full_name,qualification_threshold,primary_skills) VALUES (?,?,60,'[\"SQL\"]')", id, id);
  const job = (id, title, active = 1) => run("INSERT INTO jobs(id,title,company,source_adapter,source_url,original_posting_url,is_active,description,workplace_type,location_restrictions,discovered_at,provenance) VALUES (?,?,'Acme','lever',?,?,?,'SQL and Tableau reporting. Full time role in India.','REMOTE','India',datetime('now'),'LIVE_PUBLIC')", id, title, 'https://jobs.lever.co/acme/' + id, 'https://jobs.lever.co/acme/' + id, active);
  job('d1', 'Data Analyst'); job('d2', 'Insights Partner'); job('d3', 'Staff Nurse'); job('d4', 'Data Analyst Intern'); job('d5', 'Senior Data Analyst', 0);
  const c = (await op('POST', '/api/clients', { full_name: 'Test Person', visibility: 'private', search_profile: { role_keywords: ['nurse'], location_mode: 'REMOTE_FROM_HOME', home_country: 'India' } })).json.client;
  const enter = async (id) => { const l = (await op('POST', `/api/clients/${id}/share-links`, { can_track: true })).json; const r = await req(env, 'POST', '/api/session/sign-in', { body: { token: l.token, pin: PIN } }); assert.equal(r.status, 200, r.text); return r.headers.get('set-cookie').split(';')[0]; };
  const me = await enter(c.id), farhan = await enter(F);
  return { env, sqlite, run, op, id: c.id, me, farhan, my: (m, p, body, cookie = me) => req(env, m, p, { cookie, body }), all: (sql, ...p) => sqlite.prepare(sql).all(...p) };
}
const screenAll = async (w, path = '/api/me/screen', call = w.my) => { let cursor = '', added = 0; for (let i = 0; i < 20; i++) { const r = await call('POST', path + cursor); assert.equal(r.status, 200, r.text); added += r.json.added; if (!r.json.next_cursor) return added; cursor = `?cursor=${r.json.next_cursor}`; } throw new Error('never ended'); };

test('every part is refused without a sign-in, with the operator key, a share link or from another site', async () => {
  const w = await world();
  for (const [m, p] of [['GET', 'search'], ['PUT', 'search'], ['POST', 'screen'], ['GET', 'kit'], ['PUT', 'kit'], ['GET', 'drafts?job_id=d1'], ['PUT', 'drafts'], ['GET', 'progress'], ['POST', 'feedback']]) {
    const body = m === 'GET' ? undefined : { message: 'hello', cv_text: 'x' };
    assert.equal((await req(w.env, m, '/api/me/' + p, { body })).status, 401, p);
    assert.equal((await req(w.env, m, '/api/me/' + p, { body, key: ADMIN_KEY })).status, 401, p + ' with the key');
    if (m !== 'GET') for (const origin of [null, 'https://evil.example']) assert.equal((await req(w.env, m, '/api/me/' + p, { body, cookie: w.me, origin })).status, 403, p);
  }
  for (const p of ['/api/feedback', `/api/clients/${w.id}/search`]) assert.ok([401, 403].includes((await w.my('GET', p)).status), p);
});

test('a person says what they want: old matches go, decisions stay, and only fitting open jobs come in', async () => {
  const w = await world();
  w.run("INSERT INTO candidate_qualifications(candidate_id,job_id,qualification_status,eligibility_status) VALUES (?,'d3','NEEDS_REVIEW','UNKNOWN')", w.id);
  w.run("INSERT INTO candidate_qualifications(candidate_id,job_id,qualification_status,eligibility_status) VALUES (?,'d5','READY','ELIGIBLE')", w.id);
  w.run("INSERT INTO applications(id,candidate_id,job_id,status) VALUES ('p1',?,'d5','APPLIED')", w.id);
  const start = (await w.my('GET', '/api/me/search')).json; assert.equal(start.editable, true); assert.equal(start.set, false); assert.ok(start.options.families.length > 15);
  assert.equal((await w.my('POST', '/api/me/screen')).status, 409, 'nothing chosen yet');
  const saved = await w.my('PUT', '/api/me/search', CHOICES); assert.equal(saved.status, 200, saved.text); assert.equal(saved.json.changed, true);
  assert.deepEqual(w.all('SELECT job_id FROM candidate_qualifications WHERE candidate_id=?', w.id).map((r) => r.job_id), ['d5']);
  await screenAll(w);
  assert.deepEqual(w.all('SELECT job_id FROM candidate_qualifications WHERE candidate_id=? ORDER BY 1', w.id).map((r) => r.job_id), ['d1', 'd2', 'd4', 'd5']);
  const score = Object.fromEntries(w.all('SELECT job_id, overall_score AS s FROM candidate_job_scores WHERE candidate_id=?', w.id).map((r) => [r.job_id, r.s])); assert.ok(score.d1 > score.d4, JSON.stringify(score));
  assert.equal(await screenAll(w), 0, 'a second pass adds nothing');
  const cfg = w.all('SELECT config FROM candidate_profile_configs WHERE candidate_id=?', w.id)[0].config;
  assert.ok(engineConfig({ id: w.id, profile_config: cfg }), 'the scorer and the daily search both use the config');
  const list = (await w.my('GET', `/api/jobs?candidate_id=${w.id}`)).json; assert.ok(list.jobs.some((j) => j.id === 'd1'));
  assert.equal(w.all('SELECT COUNT(*) n FROM candidate_qualifications WHERE candidate_id=?', F)[0].n, 0, 'nobody else is touched');
});

test('changes are checked, limited to three a day for the person, and closed for the built-in two', async () => {
  const w = await world();
  for (const bad of [{}, { ...CHOICES, families: [], titles: [] }, { ...CHOICES, families: ['nope'] }, { ...CHOICES, home: 'XX' }, { ...CHOICES, years: -1 }, { ...CHOICES, level: 'x' }, { ...CHOICES, work: 'x' }]) assert.equal((await w.my('PUT', '/api/me/search', bad)).status, 400);
  for (const y of [1, 2, 3]) assert.equal((await w.my('PUT', '/api/me/search', { ...CHOICES, years: y })).status, 200);
  assert.equal((await w.my('PUT', '/api/me/search', { ...CHOICES, years: 3 })).json.changed, false, 'the same again is not a change');
  assert.equal((await w.my('PUT', '/api/me/search', { ...CHOICES, years: 9 })).status, 429);
  assert.equal((await w.op('PUT', `/api/clients/${w.id}/search`, { ...CHOICES, years: 9 })).status, 200, 'the operator can still help');
  assert.ok((await screenAll(w, `/api/clients/${w.id}/screen`, w.op)) >= 2);
  assert.equal((await w.my('GET', '/api/me/search', undefined, w.farhan)).json.editable, false);
  assert.equal((await w.my('PUT', '/api/me/search', CHOICES, w.farhan)).status, 409); assert.equal((await w.op('PUT', `/api/clients/${F}/search`, CHOICES)).status, 409);
});

test('every kind of work makes a config the scorer and the daily search accept', () => {
  for (const work of ['remote', 'both', 'local']) for (const level of ['starting', 'experienced', 'senior', 'leading']) {
    const p = parseChoices({ ...CHOICES, work, level, other_countries: ['DE'], abroad: true, part_time: true }); assert.ok(p.ok);
    const c = choicesConfig(p.value); assert.ok(c.ok, c.error); assert.equal(c.config.resolved, true);
    assert.equal(c.config.place.some((x) => x.policy === 'onsite_in'), work !== 'remote');
  }
});

test('a list is filled with the newest fitting jobs up to a limit, so one person cannot use up the day', async () => {
  const w = await world();
  const add = w.sqlite.prepare("INSERT INTO jobs(id,title,company,source_adapter,source_url,original_posting_url,is_active,discovered_at) VALUES (?,'Data Analyst','B','lever',?,?,1,datetime('now'))");
  for (let i = 0; i < 700; i++) add.run('m' + i, 'https://x.test/' + i, 'https://x.test/' + i);
  await w.my('PUT', '/api/me/search', CHOICES); assert.equal(await screenAll(w), 600); assert.equal(await screenAll(w), 0);
  const ids = w.all('SELECT job_id FROM candidate_qualifications WHERE candidate_id=?', w.id).map((r) => r.job_id); assert.ok(ids.includes('m699') && !ids.includes('m0'));
});

test('CV, answers and drafts are kept for one person, and only for jobs on their list', async () => {
  const w = await world(); await w.my('PUT', '/api/me/search', CHOICES); await screenAll(w);
  assert.equal((await w.my('PUT', '/api/me/kit', { cv_text: 'MY-CV', answers: [{ question: 'Notice period', answer: '30 days' }, { question: '', answer: 'x' }], weekly_goal: 7 })).status, 200);
  const kit = (await w.my('GET', '/api/me/kit')).json; assert.equal(kit.cv_text, 'MY-CV'); assert.equal(kit.answers.length, 1); assert.equal(kit.weekly_goal, 7);
  assert.equal((await w.my('PUT', '/api/me/kit', { weekly_goal: 3 })).json.cv_text, 'MY-CV', 'a part saved alone keeps the rest');
  for (const bad of [{ weekly_goal: 0 }, { cv_text: 'x'.repeat(30001) }]) assert.equal((await w.my('PUT', '/api/me/kit', bad)).status, 400);
  assert.equal((await w.my('PUT', '/api/me/drafts', { job_id: 'd1', kind: 'cover_note', body: 'MY-DRAFT' })).json.drafts[0].written_by, 'person');
  assert.equal((await w.my('PUT', '/api/me/drafts', { job_id: 'd3', kind: 'cover_note', body: 'x' })).status, 404);
  assert.equal((await w.my('PUT', '/api/me/drafts', { job_id: 'd1', kind: 'nope', body: 'x' })).status, 400);
  assert.ok(!(await w.my('GET', '/api/me/kit', undefined, w.farhan)).text.includes('MY-CV')); assert.equal((await w.my('GET', '/api/me/drafts?job_id=d1', undefined, w.farhan)).json.drafts.length, 0);
  const file = (await w.my('GET', '/api/session/export')).text; for (const x of ['MY-CV', 'MY-DRAFT', 'data_analytics']) assert.ok(file.includes(x), x);
  assert.equal((await w.my('PUT', '/api/me/drafts', { job_id: 'd1', kind: 'cover_note', body: ' ' })).json.drafts.length, 0, 'emptied means deleted');
});

test('a message reaches the operator, who marks it done', async () => {
  const w = await world();
  assert.equal((await w.my('POST', '/api/me/feedback', { message: ' ' })).status, 400);
  assert.equal((await w.my('POST', '/api/me/feedback', { message: 'The list is empty', page: 'today' })).status, 200);
  const [f] = (await w.op('GET', '/api/feedback')).json.feedback; assert.equal(f.message, 'The list is empty'); assert.equal(f.full_name, 'Test Person'); assert.equal(f.done_at, null);
  assert.equal((await w.op('PUT', `/api/feedback/${f.id}`, { done: true })).status, 200); assert.ok((await w.op('GET', '/api/feedback')).json.feedback[0].done_at);
});

test('deleting a person removes all of it', async () => {
  const w = await world(); await w.my('PUT', '/api/me/search', CHOICES); await screenAll(w); await w.my('PUT', '/api/me/kit', { cv_text: 'x' });
  await w.my('PUT', '/api/me/drafts', { job_id: 'd1', kind: 'message', body: 'x' }); await w.my('POST', '/api/me/feedback', { message: 'hello' });
  const r = await w.op('DELETE', `/api/clients/${w.id}`); assert.equal(r.status, 200, r.text);
  for (const t of ['person_search', 'person_kit', 'job_drafts', 'person_feedback', 'candidate_profile_configs']) assert.equal(w.all(`SELECT COUNT(*) n FROM ${t} WHERE candidate_id=?`, w.id)[0].n, 0, t);
});

test('progress: weeks start on Monday in the person\'s own time zone, and quiet applications are listed', async () => {
  const now = new Date('2026-12-22T10:00:00Z'), a = (o) => ({ job_id: 'x', status: 'APPLIED', applied_at: null, touched: null, next: null, reached: 0, interviewed: 0, ...o });
  const p = progressOf([a({ applied_at: '2026-12-20T20:00:00Z', touched: '2026-12-20T20:00:00Z' }), a({ job_id: 'old', applied_at: '2026-12-01T00:00:00Z', touched: '2026-12-01 00:00:00' }),
    a({ applied_at: '2026-12-01T00:00:00Z', touched: '2026-12-01T00:00:00Z', next: '2026-12-25' }), a({ status: 'REJECTED', reached: 1, interviewed: 1 }), a({ status: 'SAVED' })], 'Asia/Kolkata', now);
  assert.equal(p.this_week, 1, 'Sunday 20:00 UTC is already Monday in India'); assert.equal(p.sent, 4); assert.equal(p.replies, 1); assert.equal(p.interviews, 1); assert.deepEqual(p.quiet.map((q) => q.job_id), ['old']); assert.equal(p.weeks.length, 8);
  assert.equal(progressOf([a({ applied_at: '2026-12-20T20:00:00Z' })], 'UTC', now).this_week, 0);
  const w = await world(); w.run("INSERT INTO applications(id,candidate_id,job_id,status,applied_at) VALUES ('p1',?,'d1','APPLIED',datetime('now'))", w.id);
  const r = (await w.my('GET', '/api/me/progress')).json; assert.equal(r.this_week, 1); assert.equal(r.goal, 5); assert.deepEqual(r.steps.list.map((s) => [s.key, s.done]), [['search', false], ['kit', false], ['app', false], ['apply', true]]);
});
