// Privacy for everyone and the personal sign-in (worker/sessions.ts, migration 0031), on the real Worker with PUBLIC_PEOPLE not set, as in production.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDb, loadWorker, makeEnv, ADMIN_KEY } from './harness.mjs';
import { pinProblem, deviceName } from '../worker/sessions.ts';

const F = 'farhan_shaikh', S = 'sana_ansari', SITE = 'https://test.invalid', PIN = '204816';
const worker = await loadWorker();
function world(extra = {}) {
  const { sqlite, d1 } = createDb();
  const run = (sql, ...p) => sqlite.prepare(sql).run(...p);
  for (const [id, name] of [[F, 'Farhan'], [S, 'Sana']]) {
    run('INSERT INTO candidates(id,full_name,qualification_threshold,primary_skills) VALUES (?,?,60,?)', id, name, '["SQL"]');
    run("INSERT INTO client_profiles(candidate_id, visibility) VALUES (?, 'public')", id);   // as migration 0011 left production
  }
  run("INSERT INTO jobs(id,title,company,source_adapter,source_url,is_active,description,workplace_type,discovered_at,provenance) VALUES ('j1','Ops Lead','Acme','lever','https://jobs.lever.co/acme/j1',1,'Remote role','REMOTE',datetime('now'),'LIVE_PUBLIC')");
  for (const id of [F, S]) run("INSERT INTO candidate_qualifications(candidate_id,job_id,qualification_status,eligibility_status) VALUES (?,'j1','READY','ELIGIBLE')", id);
  run("INSERT INTO applications(id,candidate_id,job_id,status,notes) VALUES ('a1',?,'j1','SAVED','SANA-NOTE')", S);
  return { sqlite, run, env: makeEnv(d1, { PUBLIC_PEOPLE: undefined, ...extra }) };
}
async function req(env, method, path, { body, key, cookie, origin = SITE, view, ua } = {}) {
  const headers = {};
  if (key) headers.Authorization = `Bearer ${key}`;
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  if (view) headers['X-View-Token'] = view;
  if (ua) headers['User-Agent'] = ua;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(SITE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
const op = (w, method, path, body) => req(w.env, method, path, { key: ADMIN_KEY, body });
const makeLink = async (w, id) => { const r = await op(w, 'POST', `/api/clients/${id}/share-links`, { can_track: true }); assert.equal(r.status, 201, r.text); return r.json; };
const signIn = (w, token, pin = PIN, more = {}) => req(w.env, 'POST', '/api/session/sign-in', { body: { token, pin }, ...more });
const cookieOf = (r) => r.headers.get('set-cookie').split(';')[0];
async function signedIn(w, id) { const link = await makeLink(w, id); const r = await signIn(w, link.token); assert.equal(r.status, 200, r.text); return { link, cookie: cookieOf(r) }; }

const READS = (c) => ['jobs', 'today', 'profile', 'applications', 'analytics', 'analytics/discovery', 'analytics/sources-effectiveness', 'qualification/metrics', 'cohorts/metrics', 'india-remote/summary',
  'india-remote/jobs', 'export'].map((x) => `/api/${x}?candidate_id=${c}`).concat(['strategy', 'dashboard', 'jobs', 'applications'].map((x) => `/api/candidates/${c}/${x}`), `/api/jobs/j1?candidate_id=${c}`, `/api/jobs/j1/explanation?candidate_id=${c}`);
const GENERAL = ['/api/candidates', '/api/dashboard/overview', '/api/discovery/daily', '/api/sources', '/api/automation/status', '/api/jobs', '/api/jobs/j1', '/api/today'];

test('without a sign-in nobody is readable, even with "public" stored for the built-in two, and every refusal is the same', async () => {
  for (const extra of [{}, { PUBLIC_PEOPLE: 'off' }, { RESPONSE_CACHE: 'on', EDGE_CACHE: undefined, GIT_COMMIT: 'priv' }]) {
    const w = world(extra), answers = new Set();
    for (const p of [...GENERAL, ...READS(F), ...READS(S), ...READS('nobody_here')]) for (let i = 0; i < 2; i++) {
      const r = await req(w.env, 'GET', p, { origin: null });
      assert.equal(r.status, 401, `${p} -> ${r.status}`); answers.add(r.text);
      assert.match(r.headers.get('cache-control'), /no-store/);
    }
    assert.equal(answers.size, 1);
    for (const [m, p] of [['POST', '/api/applications'], ['POST', '/api/jobs/j1/feedback']]) assert.equal((await req(w.env, m, p, { body: { candidate_id: S, job_id: 'j1', status: 'APPLIED', rating: 'DOWN' } })).status, 401);
    assert.equal((await op(w, 'GET', `/api/jobs?candidate_id=${F}`)).status, 200, 'the operator still reads');
    assert.equal((await op(w, 'GET', '/api/dashboard/overview')).json.candidates.length, 2);
  }
});

test('the health check of both feeds works while they are private, and shows only ok or not', async () => {
  const w = world(); const r = await req(w.env, 'GET', '/api/health?feeds=1', { origin: null });
  assert.equal(r.status, 200, r.text); assert.ok(!/Ops Lead|Acme/.test(r.text));
});

test('the personal link alone opens nothing; the first visit chooses a PIN; then the link needs that PIN', async () => {
  const w = world(), link = await makeLink(w, S);
  assert.equal((await req(w.env, 'GET', `/api/jobs?candidate_id=${S}`, { view: link.token })).status, 401, 'as a share link it grants nothing');
  assert.equal((await req(w.env, 'POST', '/api/session/start', { body: { token: link.token } })).json.step, 'choose');
  for (const bad of ['12345', '123456', '654321', '000000', '121212', 'abcdef', 123987]) assert.equal((await signIn(w, link.token, bad)).status, 400, String(bad));
  const first = await signIn(w, link.token);
  assert.equal(first.status, 200);
  assert.match(first.headers.get('set-cookie'), /^__Host-cje_session=s1_[0-9a-f]{48}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=\d+$/);
  assert.ok(!first.text.includes('s1_'), 'the session is only in the cookie');
  assert.equal((await req(w.env, 'POST', '/api/session/start', { body: { token: link.token } })).json.step, 'enter');
  assert.equal((await signIn(w, link.token, '204817')).status, 403);
  assert.equal((await signIn(w, link.token)).status, 200);
  assert.equal((await signIn(w, 'v1_' + 'a'.repeat(48))).status, 404);
  // nothing usable is stored
  const all = JSON.stringify(['person_pins', 'person_sessions', 'access_log', 'client_view_tokens'].map((t) => w.sqlite.prepare(`SELECT * FROM ${t}`).all()));
  for (const secret of [link.token, PIN, cookieOf(first).split('=')[1]]) assert.ok(!all.includes(secret));
});

test('five wrong PINs lock the link, for the right PIN too; it opens again after the lock, with five new tries', async () => {
  const w = world(), { link } = await signedIn(w, S);
  const tries = await Promise.all(Array.from({ length: 12 }, () => signIn(w, link.token, '908172')));   // at once: none slips past the count
  assert.equal(tries.filter((r) => r.status === 403).length, 4); assert.equal(tries.filter((r) => r.status === 429).length, 8);
  assert.equal((await signIn(w, link.token)).status, 429);
  w.run('UPDATE person_pins SET locked_until = 1');
  for (let i = 0; i < 4; i++) assert.equal((await signIn(w, link.token, '908172')).status, 403);
  assert.equal((await signIn(w, link.token)).status, 200);
  assert.deepEqual({ ...w.sqlite.prepare('SELECT failures, locked_until FROM person_pins').get() }, { failures: 0, locked_until: 0 });
});

test('signed in, a person reads and changes only themselves, also with the answers cached', async () => {
  for (const extra of [{}, { RESPONSE_CACHE: 'on', GIT_COMMIT: 'mine' }]) {
    const w = world(extra), sana = (await signedIn(w, S)).cookie, farhan = (await signedIn(w, F)).cookie;
    for (let i = 0; i < 2; i++) {
      for (const p of READS(S)) assert.notEqual((await req(w.env, 'GET', p, { cookie: sana })).status, 401, p);
      const mine = await req(w.env, 'GET', `/api/applications?candidate_id=${S}`, { cookie: sana });
      assert.ok(mine.text.includes('SANA-NOTE'));
      if (extra.RESPONSE_CACHE && i) assert.equal(mine.headers.get('x-cache'), 'HIT');
      for (const p of READS(S)) { const r = await req(w.env, 'GET', p, { cookie: farhan }); assert.ok(r.status >= 400, `${p} -> ${r.status}`); assert.ok(!/SANA-NOTE|Ops Lead/.test(r.text)); }
      for (const p of ['/api/candidates', '/api/dashboard/overview', '/api/discovery/daily']) { const r = await req(w.env, 'GET', p, { cookie: farhan }); assert.ok(!/sana/i.test(r.json?.candidates ? JSON.stringify(r.json.candidates) : r.text.replace('"sana":null', '')), `${p}: ${r.text.slice(0, 200)}`); }
      assert.equal((await req(w.env, 'GET', `/api/applications?candidate_id=${S}`, { origin: null })).status, 401, 'a cached private answer never reaches a stranger');
    }
    const save = (cookie, candidate_id, origin) => req(w.env, 'POST', '/api/applications', { cookie, origin, body: { candidate_id, job_id: 'j1', status: 'APPLIED' } });
    assert.equal((await save(farhan, S)).status, 401);
    assert.equal((await save(farhan, F, 'https://evil.example')).status, 401, 'another site cannot use the cookie');
    assert.equal((await save(farhan, F, null)).status, 401);
    assert.equal((await save(farhan, F)).status, 200);
    assert.equal((await req(w.env, 'GET', `/api/applications?candidate_id=${F}`, { cookie: farhan })).json.count, 1, 'their change shows at once');
    assert.equal((await req(w.env, 'POST', '/api/jobs/j1/qualification-override', { cookie: farhan, body: { candidate_id: F, status: 'READY', reason: 'x' } })).status, 401);
    assert.equal((await req(w.env, 'GET', '/api/clients', { cookie: farhan })).status, 401);
  }
});

test('sessions end: sign out, everywhere, by the operator, on a reset PIN, on a revoked link, and with time', async () => {
  const w = world(), { link, cookie: a } = await signedIn(w, S), b = cookieOf(await signIn(w, link.token));
  const alive = async (c) => (await req(w.env, 'GET', '/api/session', { cookie: c })).json.signed_in;
  assert.equal((await req(w.env, 'DELETE', '/api/session', { cookie: a, origin: 'https://evil.example' })).status, 403);
  const out = await req(w.env, 'DELETE', '/api/session', { cookie: a });
  assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
  assert.deepEqual([await alive(a), await alive(b)], [false, true]);
  const c = cookieOf(await signIn(w, link.token));
  await req(w.env, 'DELETE', '/api/session?everywhere=1', { cookie: c });
  assert.deepEqual([await alive(b), await alive(c)], [false, false]);
  const d = cookieOf(await signIn(w, link.token));
  assert.equal((await op(w, 'POST', `/api/clients/${S}/sign-out`)).json.signed_out, 1); assert.equal(await alive(d), false);
  const e = cookieOf(await signIn(w, link.token));
  assert.equal((await op(w, 'POST', `/api/clients/${S}/share-links/${link.link_id}/reset-pin`)).status, 200); assert.equal(await alive(e), false);
  const f = cookieOf(await signIn(w, link.token, '775533'));
  w.run('UPDATE person_sessions SET expires_at = 1'); assert.equal(await alive(f), false);
  const g = cookieOf(await signIn(w, link.token, '775533')); assert.equal(await alive(g), true);
  await op(w, 'DELETE', `/api/clients/${S}/share-links/${link.link_id}`); assert.equal(await alive(g), false);
  assert.equal((await signIn(w, link.token, '775533')).status, 404);
  const log = (await op(w, 'GET', `/api/clients/${S}/access`)).json.events.map((x) => x.event);
  for (const ev of ['LINK_MADE', 'PIN_CHOSEN', 'SIGNED_IN', 'SIGNED_OUT', 'SIGNED_OUT_EVERYWHERE', 'SIGNED_OUT_BY_OPERATOR', 'PIN_RESET', 'LINK_REVOKED']) assert.ok(log.includes(ev), ev);
});

test('the privacy page: own devices and events, own data in one file, nobody else in it', async () => {
  const w = world(), { cookie } = await signedIn(w, S);
  const act = await req(w.env, 'GET', '/api/session/activity', { cookie });
  assert.equal(act.json.devices.length, 1); assert.equal(act.json.devices[0].this_device, true); assert.ok(!/[0-9a-f]{64}/.test(act.text));
  const file = await req(w.env, 'GET', '/api/session/export', { cookie, origin: null });
  assert.equal(file.status, 200, file.text); assert.match(file.headers.get('content-disposition'), /^attachment/); assert.match(file.headers.get('cache-control'), /no-store/);
  assert.equal(file.json.applications[0].notes, 'SANA-NOTE'); assert.equal(file.json.applications[0].job_title, 'Ops Lead'); assert.ok(!/farhan/i.test(file.text));
  for (const p of ['activity', 'export']) assert.equal((await req(w.env, 'GET', '/api/session/' + p)).status, 401);
});

test('a new person gets an id that does not name them, and deleting them removes the sign-in records', async () => {
  const w = world();
  const made = await op(w, 'POST', '/api/clients', { full_name: 'Priya Analyst', search_profile: { role_keywords: ['analyst'], location_mode: 'REMOTE_FROM_HOME', home_country: 'India' } });
  const id = w.sqlite.prepare("SELECT id FROM candidates WHERE full_name = 'Priya Analyst'").get().id;
  assert.equal(made.status, 201, made.text); assert.match(id, /^p_[0-9a-f]{12}$/);
  await signedIn(w, id);
  assert.equal((await op(w, 'DELETE', '/api/clients/' + id)).status, 200);
  for (const t of ['person_pins', 'person_sessions', 'access_log', 'client_view_tokens']) assert.equal(w.sqlite.prepare(`SELECT COUNT(*) n FROM ${t} WHERE candidate_id = ?`).get(id).n, 0, t);
});

test('the AI connector (MCP) needs the operator key for private people', async () => {
  const w = world();
  const ask = (name, args, key) => req(w.env, 'POST', '/mcp', { key, origin: null, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });
  assert.ok((await ask('list_applications', { candidate_id: S }, ADMIN_KEY)).text.includes('Ops Lead'), 'with the key it answers');
  for (const id of [S, F]) for (const [name, more] of [['list_applications', {}], ['get_today_shortlist', {}], ['search_jobs', {}], ['get_job_details', { job_id: 'j1' }], ['get_pipeline_summary', {}], ['get_apply_queue', {}],
    ['update_application_status', { job_id: 'j1', status: 'APPLIED' }], ['queue_job_for_autofill', { job_id: 'j1' }]]) {
    const no = await ask(name, { candidate_id: id, ...more }); assert.ok(no.json?.error || no.json?.result?.isError, `${name}: ${no.text.slice(0, 200)}`); assert.ok(!/SANA-NOTE|Ops Lead/.test(no.text), name);
  }
  assert.equal(w.sqlite.prepare('SELECT status FROM applications').get().status, 'SAVED');
});

test('PIN rules, device names, and the page headers', () => {
  assert.equal(pinProblem('204816'), null); assert.ok(pinProblem('234567')); assert.ok(pinProblem('99999999'));
  assert.equal(deviceName('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36'), 'Chrome on Android');
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1'), 'Safari on iPhone');
  const headers = fs.readFileSync(new URL('../frontend/public/_headers', import.meta.url), 'utf8');
  assert.match(headers, /script-src 'self';/); assert.match(headers, /Strict-Transport-Security/);
  const toml = fs.readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /^PUBLIC_PEOPLE = "off"$/m); assert.match(toml, /^OPEN_TRACKER = "off"$/m);
});
