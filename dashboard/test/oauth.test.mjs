// Claude's sign-in for the connector (worker/oauth.ts), on the real Worker in private mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createDb, loadWorker, makeEnv, ADMIN_KEY } from './harness.mjs';
import { resetApplyQueueEnsuredForTests } from '../worker/mcp.ts';

const F = 'farhan_shaikh', S = 'sana_ansari', SITE = 'https://test.invalid', PIN = '204816', BACK = 'https://claude.ai/api/mcp/auth_callback';
const worker = await loadWorker();
const send = (env, path, init = {}) => worker.fetch(new Request(SITE + path, { redirect: 'manual', ...init }), env, { waitUntil() {} });
const post = (env, path, data, headers = {}) => send(env, path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: SITE, ...headers }, body: new URLSearchParams(data).toString() });
const api = async (env, method, path, { body, key = ADMIN_KEY, cookie } = {}) => {
  const r = await send(env, path, { method, headers: { 'Content-Type': 'application/json', Origin: SITE, ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, headers: r.headers, json: await r.json().catch(() => null) };
};
async function world({ pin = true } = {}) {
  resetApplyQueueEnsuredForTests();
  const { sqlite, d1 } = createDb(), env = makeEnv(d1, { PUBLIC_PEOPLE: undefined }), link = {};
  sqlite.prepare("INSERT INTO jobs(id,title,company,source_adapter,source_url,is_active,description,workplace_type,discovered_at,provenance) VALUES ('j1','Ops Lead','Acme','lever','https://jobs.lever.co/acme/j1',1,'Remote role','REMOTE',datetime('now'),'LIVE_PUBLIC')").run();
  for (const id of [F, S]) {
    sqlite.prepare("INSERT INTO candidates(id,full_name,qualification_threshold,primary_skills) VALUES (?,?,60,'[\"SQL\"]')").run(id, id);
    sqlite.prepare("INSERT INTO candidate_qualifications(candidate_id,job_id,qualification_status,eligibility_status) VALUES (?,'j1','READY','ELIGIBLE')").run(id);
    sqlite.prepare("INSERT INTO applications(id,candidate_id,job_id,status,notes) VALUES (?,?,'j1','SAVED',?)").run('a_' + id, id, 'NOTE-' + id);
    link[id] = (await api(env, 'POST', `/api/clients/${id}/share-links`, { body: { can_track: true } })).json;
    if (pin) link[id].cookie = (await api(env, 'POST', '/api/session/sign-in', { key: null, body: { token: link[id].token, pin: PIN } })).headers.get('set-cookie').split(';')[0];
  }
  return { env, sqlite, link };
}
async function ask(env, over = {}) {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const reg = await send(env, '/oauth/register', { method: 'POST', body: JSON.stringify({ client_name: 'Claude', redirect_uris: [BACK] }) });
  const { client_id } = await reg.json();
  return { verifier, params: { response_type: 'code', client_id, redirect_uri: BACK, state: 'st&1', code_challenge_method: 'S256', resource: SITE + '/mcp', scope: 'jobs',
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), ...over } };
}
const exchange = (env, a, code, over = {}) => post(env, '/oauth/token', { grant_type: 'authorization_code', code, client_id: a.params.client_id, redirect_uri: a.params.redirect_uri, code_verifier: a.verifier, ...over });
const refresh = (env, a, token, over = {}) => post(env, '/oauth/token', { grant_type: 'refresh_token', refresh_token: token, client_id: a.params.client_id, ...over });
async function code(env, a, link, pin = PIN) {
  const r = await post(env, '/oauth/authorize', { ...a.params, link: `${SITE}/app?v=${link.token}&mode=track`, pin });
  assert.equal(r.status, 303, await r.text()); const to = new URL(r.headers.get('location'));
  assert.equal(to.origin + to.pathname, a.params.redirect_uri.split('?')[0]); assert.equal(to.searchParams.get('state'), 'st&1'); assert.equal(to.searchParams.get('iss'), SITE);
  return to.searchParams.get('code');
}
async function connect(w, id) { const a = await ask(w.env); const r = await exchange(w.env, a, await code(w.env, a, w.link[id])); assert.equal(r.status, 200); return { a, ...(await r.json()) }; }
async function rpc(env, token, method, params, headers = {}) {
  const r = await send(env, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return { status: r.status, www: r.headers.get('www-authenticate'), json: await r.json().catch(() => null) };
}
const tool = async (env, token, name, args = {}) => { const r = await rpc(env, token, 'tools/call', { name, arguments: args }); return { status: r.status, bad: r.json?.result?.isError, text: r.json?.result?.content?.[0]?.text || '' }; };

test('Claude finds the sign-in from a 401 and the discovery documents', async () => {
  const { env } = await world();
  const r = await rpc(env, null, 'initialize', {}); assert.equal(r.status, 401);
  const doc = await (await send(env, new URL(r.www.match(/resource_metadata="([^"]+)"/)[1]).pathname)).json();
  assert.equal(doc.resource, SITE + '/mcp');
  const as = await (await send(env, new URL(doc.authorization_servers[0]).pathname + '.well-known/oauth-authorization-server')).json();
  assert.equal(as.issuer, SITE); assert.deepEqual(as.code_challenge_methods_supported, ['S256']); assert.ok(as.token_endpoint_auth_methods_supported.includes('none'));
  assert.match((await rpc(env, 'cja_' + '0'.repeat(64), 'tools/list')).www, /invalid_token/);
  assert.equal((await rpc(env, ADMIN_KEY, 'tools/list')).status, 200, 'the operator key still works');
  assert.equal((await send(env, '/.well-known/nothing')).status, 404);
});

test('a connected person reaches everything of their own and nothing of anyone else', async () => {
  const w = await world(), { access_token: t } = await connect(w, S);
  const tools = (await rpc(w.env, t, 'tools/list')).json.result.tools;
  assert.equal(tools.length, 13); assert.ok(tools.every((x) => !x.inputSchema.properties.candidate_id && !x.inputSchema.required.includes('candidate_id')));
  assert.ok(!JSON.stringify(tools).includes(F));
  const args = { job_id: 'j1', status: 'APPLIED', kind: 'cover_note', body: 'Hello' };
  for (const { name } of tools) {
    const mine = await tool(w.env, t, name, name === 'list_applications' || name === 'get_apply_queue' ? {} : args); assert.ok(!mine.bad, `${name}: ${mine.text}`); assert.ok(!mine.text.includes('NOTE-' + F));
    const other = await tool(w.env, t, name, { ...args, candidate_id: F }); assert.ok(other.bad && /Unauthorized/.test(other.text), name);
  }
  assert.deepEqual({ ...w.sqlite.prepare('SELECT candidate_id, body, written_by FROM job_drafts').get() }, { candidate_id: S, body: 'Hello', written_by: 'assistant' });
  assert.match((await tool(w.env, t, 'list_applications')).text, new RegExp('NOTE-' + S));
  const list = JSON.parse((await tool(w.env, t, 'search_jobs', { exclude_applied: false })).text).jobs[0];
  assert.equal(list.title, 'Ops Lead'); assert.match(list.url, /lever/); assert.ok(!('description' in list) && !Object.values(list).includes(null), 'a list is short enough for a chat');
  assert.equal(w.sqlite.prepare("SELECT status FROM applications WHERE candidate_id=?").get(S).status, 'APPLIED');
  assert.equal(w.sqlite.prepare("SELECT status FROM applications WHERE candidate_id=?").get(F).status, 'SAVED');
  assert.equal((await rpc(w.env, t, 'resources/list')).json.result.resources.length, 1);
  assert.ok((await rpc(w.env, t, 'resources/read', { uri: 'cje://today/' + F })).json.error);
  assert.ok((await rpc(w.env, t, 'resources/read', { uri: 'cje://today/' + S })).json.result);
  // the token is for the connector only: it opens no page and no API, and does not count as a wrong operator key
  for (let i = 0; i < 12; i++) assert.notEqual((await api(w.env, 'GET', `/api/jobs?candidate_id=${S}`, { key: 'cja_' + 'a'.repeat(64) })).status, 200);
  assert.notEqual((await api(w.env, 'GET', `/api/jobs?candidate_id=${S}`, { key: t })).status, 200);
});

test('expired connector tokens never lock the operator out', async () => {
  const { env } = await world();
  for (let i = 0; i < 15; i++) assert.equal((await rpc(env, 'cja_' + 'b'.repeat(64), 'tools/list')).status, 401);
  assert.equal((await rpc(env, ADMIN_KEY, 'tools/list')).status, 200);
});

test('codes go only to Claude or this computer, and a bad request is never followed', async () => {
  const { env, link } = await world();
  for (const u of ['https://evil.example/cb', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback/../x', 'http://localhost.evil.example/cb', 'http://localhost@evil.example/cb', 'http://localhost:80@evil.example/', 'javascript:alert(1)', 'http://127.0.0.1/cb?x=1']) {
    assert.equal((await send(env, '/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [u] }) })).status, 400, u);
    const a = await ask(env, { redirect_uri: u });
    for (const r of [await send(env, '/oauth/authorize?' + new URLSearchParams(a.params)), await post(env, '/oauth/authorize', { ...a.params, link: link[S].token, pin: PIN })]) { assert.equal(r.status, 400, u); assert.equal(r.headers.get('location'), null); }
  }
  for (const u of ['http://localhost:3118/callback', 'http://127.0.0.1:50999/callback']) {
    const r = await send(env, '/oauth/authorize?' + new URLSearchParams((await ask(env, { redirect_uri: u })).params));
    assert.equal(r.status, 200); assert.match(await r.text(), /Continue only if you just started this yourself/); assert.ok(r.headers.get('content-security-policy').includes(new URL(u).origin));
  }
  for (const over of [{ code_challenge_method: 'plain' }, { code_challenge: '' }, { response_type: 'token' }, { resource: 'https://other.example/mcp' }]) {
    const r = await send(env, '/oauth/authorize?' + new URLSearchParams((await ask(env, over)).params)); assert.equal(r.status, 303); assert.match(r.headers.get('location'), /^https:\/\/claude\.ai\/.*error=/);
  }
  const a = await ask(env, { state: '"><script>alert(1)</script>' }), page = await send(env, '/oauth/authorize?' + new URLSearchParams(a.params));
  assert.ok(!(await page.text()).includes('<script>alert(1)')); assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const b = await ask(env), fields = { ...b.params, link: link[S].token, pin: PIN };
  for (const origin of ['https://evil.example', 'null']) assert.equal((await post(env, '/oauth/authorize', fields, { Origin: origin })).status, 400);
});

test('the PIN rules are the page\'s own: wrong ones lock, a link with no PIN or a read-only link cannot connect', async () => {
  const w = await world(), a = await ask(w.env), f = { ...a.params, link: w.link[S].token };
  const seen = []; for (let i = 0; i < 6; i++) seen.push((await post(w.env, '/oauth/authorize', { ...f, pin: '999999' })).status);
  assert.ok(!seen.includes(303)); assert.equal(seen.at(-1), 429);
  assert.equal((await post(w.env, '/oauth/authorize', { ...f, pin: PIN })).status, 429, 'locked even for the right PIN');
  assert.equal(w.sqlite.prepare('SELECT COUNT(*) n FROM oauth_grants').get().n, 0);
  const fresh = await world({ pin: false });
  assert.equal((await post(fresh.env, '/oauth/authorize', { ...a.params, link: fresh.link[F].token, pin: PIN })).status, 409);
  assert.equal(fresh.sqlite.prepare('SELECT COUNT(*) n FROM person_pins').get().n, 0);
  const view = (await api(w.env, 'POST', `/api/clients/${F}/share-links`, { body: {} })).json;
  assert.ok((await post(w.env, '/oauth/authorize', { ...a.params, link: view.token, pin: PIN })).status >= 400);
});

test('a code works once, with its own secret, client and address; reuse ends the connection', async () => {
  const w = await world();
  for (const over of [{ code_verifier: 'x'.repeat(43) }, { client_id: 'c_' + '0'.repeat(24) }, { redirect_uri: 'https://claude.com/api/mcp/auth_callback' }]) {
    const a = await ask(w.env), r = await exchange(w.env, a, await code(w.env, a, w.link[S]), over); assert.equal(r.status, 400); assert.equal((await r.json()).error, 'invalid_grant');
  }
  const a = await ask(w.env), c = await code(w.env, a, w.link[S]), t = await (await exchange(w.env, a, c)).json();
  assert.equal((await rpc(w.env, t.access_token, 'ping')).status, 200);
  assert.equal((await exchange(w.env, a, c)).status, 400); assert.equal((await rpc(w.env, t.access_token, 'ping')).status, 401);
  const b = await ask(w.env), late = await code(w.env, b, w.link[S]); w.sqlite.prepare('UPDATE oauth_grants SET code_expires = 1').run();
  assert.equal((await exchange(w.env, b, late)).status, 400);
  const stored = await connect(w, F), dump = JSON.stringify(w.sqlite.prepare('SELECT * FROM oauth_grants').all());
  assert.ok(!dump.includes(stored.access_token.slice(4)) && !dump.includes(stored.refresh_token.slice(4)), 'only hashes are stored');
});

test('refresh: new tokens each time, a lost answer can be retried, an old token used later ends the connection', async () => {
  const w = await world(), one = await connect(w, S);
  assert.equal((await refresh(w.env, one.a, one.refresh_token, { client_id: 'c_' + '0'.repeat(24) })).status, 400);
  const two = await (await refresh(w.env, one.a, one.refresh_token)).json();
  assert.equal((await rpc(w.env, one.access_token, 'ping')).status, 401); assert.equal((await rpc(w.env, two.access_token, 'ping')).status, 200);
  const retry = await refresh(w.env, one.a, one.refresh_token); assert.equal(retry.status, 200); const three = await retry.json();
  w.sqlite.prepare('UPDATE oauth_grants SET rotated_at = rotated_at - 120').run();
  const old = await refresh(w.env, one.a, one.refresh_token); assert.equal(old.status, 400); assert.equal((await old.json()).error, 'invalid_grant');
  assert.equal((await rpc(w.env, three.access_token, 'ping')).status, 401); assert.equal((await refresh(w.env, one.a, three.refresh_token)).status, 400);
  const x = await connect(w, S); w.sqlite.prepare('UPDATE oauth_grants SET access_expires = 1').run();
  assert.equal((await rpc(w.env, x.access_token, 'ping')).status, 401); assert.equal((await refresh(w.env, x.a, x.refresh_token)).status, 200);
});

test('every way to end access ends the connection, for that person only', async () => {
  const ways = {
    'sign out everywhere': (w) => api(w.env, 'DELETE', '/api/session?everywhere=1', { key: null, cookie: w.link[S].cookie }),
    'operator signs out': (w) => api(w.env, 'POST', `/api/clients/${S}/sign-out`, { body: {} }),
    'PIN reset': async (w) => api(w.env, 'POST', `/api/clients/${S}/share-links/${await id(w)}/reset-pin`, { body: {} }),
    'link revoked': async (w) => api(w.env, 'DELETE', `/api/clients/${S}/share-links/${await id(w)}`),
    'privacy page': async (w) => { const g = w.sqlite.prepare('SELECT id FROM oauth_grants WHERE candidate_id=?').get(S).id;
      assert.equal((await api(w.env, 'DELETE', `/api/session/apps/${g}`, { key: null, cookie: w.link[F].cookie })).status, 404, 'not somebody else\'s');
      assert.equal((await api(w.env, 'DELETE', `/api/session/apps/${g}`, { key: null })).status, 401);
      return api(w.env, 'DELETE', `/api/session/apps/${g}`, { key: null, cookie: w.link[S].cookie }); },
  };
  const id = async (w) => w.sqlite.prepare('SELECT substr(token_hash,1,12) h FROM client_view_tokens WHERE candidate_id=?').get(S).h;
  for (const [name, end] of Object.entries(ways)) {
    const w = await world(), mine = await connect(w, S), other = await connect(w, F);
    assert.equal((await api(w.env, 'GET', '/api/session/activity', { key: null, cookie: w.link[S].cookie })).json.apps.length, 1);
    const r = await end(w); assert.ok(r.status < 300, `${name}: ${r.status} ${JSON.stringify(r.json)}`);
    assert.equal((await rpc(w.env, mine.access_token, 'ping')).status, 401, name); assert.equal((await refresh(w.env, mine.a, mine.refresh_token)).status, 400, name);
    assert.equal((await rpc(w.env, other.access_token, 'ping')).status, 200, name);
  }
  const w = await world(), t = await connect(w, S); await post(w.env, '/oauth/revoke', { token: t.refresh_token });
  assert.equal((await rpc(w.env, t.access_token, 'ping')).status, 401);
});
