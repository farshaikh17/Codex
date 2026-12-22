// Read-only post-deploy checks of the PUBLIC dashboard. No credentials are needed or used.
//   SMOKE_BASE=https://... [SMOKE_EXPECT_COMMIT=<sha>] [SMOKE_EXPECT_APPLICATIONS=12] node scripts/post_deploy_smoke.mjs
// Anonymous write attempts use a nonexistent job id and an invalid body so that, even if protection failed, nothing
// real could be changed; they must all be refused with 401 before reaching any handler.
const BASE = (process.env.SMOKE_BASE || '').replace(/\/$/, '');
if (!BASE) { console.error('SMOKE_BASE is required'); process.exit(2); }
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
const EXPECT = process.env.SMOKE_EXPECT_COMMIT || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// With an expected commit, a response is judged only if this release produced it (X-Worker-Commit). An answer from
// another version is retried briefly and then reported as such: it is never counted as a pass or as a privacy result.
const wrongVersion = [];
async function get(p) {
  for (let i = 0; ; i++) {
    const r = await fetch(BASE + p, { signal: AbortSignal.timeout(20000) });
    const served = r.headers.get('x-worker-commit');
    if (!EXPECT || served === EXPECT || p === '/api/version') return r;
    if (i >= 3) { wrongVersion.push(`${p.split('?')[0]} (served by ${served || 'a version without the header'})`); return r; }
    await r.arrayBuffer(); await sleep(3000);
  }
}
if (EXPECT) {
  // Gate: no check runs until the live Worker reports the commit being released (up to ~90 s after the deploy).
  let live = '';
  for (let i = 0; i < 30 && live !== EXPECT; i++) { try { live = (await (await fetch(BASE + '/api/version', { signal: AbortSignal.timeout(10000) })).json()).commit; } catch {} if (live !== EXPECT) await sleep(3000); }
  if (live !== EXPECT) { console.log(`FAIL  the live Worker never reported commit ${EXPECT.slice(0, 10)} (last seen ${live}); no further checks run`); process.exit(1); }
}
let PRIVATE_KEYS = /"(error_message|rejection_stage|rejection_reason_category|notes|application_notes|rejection_notes|resume_version|cover_letter_path|application_channel|actor|cash_floor_inr_monthly|cash_floor_inr_annual|min_acceptable_salary_usd|pay_line|employment_history|location_preferences|manual_override_reason)"/;
// Open tracker (owner decision 2026-11-12): /api/version says open_tracker. Then the tracker routes answer without a key (a nonexistent job
// gives 404 and changes nothing) and the tracker's own notes may appear publicly; every other protected route must still refuse with 401.
const TRACKER = [/^\/api\/jobs\/[^/?]+\/feedback/, /^\/api\/candidates\/[^/]+\/applications$/, /^\/api\/applications(\?|$)/, /^\/api\/applications\/[^/?]+\/follow-up/, /^\/api\/applications\/[^/?]+\/history/, /^\/api\/jobs\/[^/?]+\/qualification-(override|audit)/];
const isTracker = (p) => TRACKER.some((re) => re.test(p.startsWith('/api') ? p : '/api' + p));

const PRIVATE_TEXT = /RRVUNL|Mianro|Chhabra|1,?20,?000|[\w.+-]+@[\w-]+\.[a-z]{2,}/i;

// During a rollout a few requests are still answered by the previous version (seen on 10 Nov: the gate above passed, the very next request got the old
// commit and the release was marked failed although the deploy had succeeded). Ask again a few times before calling it a mismatch.
let v = await (await get('/api/version')).json().catch(() => ({}));
for (let i = 0; EXPECT && v.commit !== EXPECT && i < 5; i++) { await sleep(4000); v = await (await get('/api/version')).json().catch(() => ({})); }
check('both candidate feeds are ready', (await get('/api/health?feeds=1')).status === 200);
check('version is public', !!v.version, JSON.stringify(v));
const OPEN = v.open_tracker === true;
if (OPEN) { console.log('INFO  open tracker: tracker actions answer without a key'); PRIVATE_KEYS = /"(error_message|cover_letter_path|actor|cash_floor_inr_monthly|cash_floor_inr_annual|min_acceptable_salary_usd|pay_line|employment_history|location_preferences)"/; }
if (process.env.SMOKE_EXPECT_COMMIT) check(`the live Worker reports the commit being released (${process.env.SMOKE_EXPECT_COMMIT.slice(0, 10)})`, v.commit === process.env.SMOKE_EXPECT_COMMIT, `live commit ${v.commit}`);
console.log(`INFO  live version ${v.version} commit ${v.commit} deployed_at ${v.deployed_at}`);

const counts = {};
if (v.private_people === true) {
  // everyone's page is private: without a sign-in every read about people is refused, and the refusal says nothing about who exists
  const refusals = new Set();
  for (const p of ['/api/candidates', '/api/dashboard/overview', '/api/discovery/daily', '/api/sources', ...['farhan_shaikh', 'sana_ansari', 'nobody_here'].flatMap((c) =>
    ['jobs', 'today', 'profile', 'applications', 'analytics', 'export', 'india-remote/summary'].map((x) => `/api/${x}?candidate_id=${c}`).concat(`/api/candidates/${c}/jobs`, `/api/jobs/none?candidate_id=${c}`))]) {
    const r = await get(p); refusals.add(await r.text());
    check(`anonymous GET ${p} is refused`, r.status === 401 && !/public/i.test(r.headers.get('cache-control') || ''), `status ${r.status}`);
  }
  check('every refusal is the same answer', refusals.size === 1, `${refusals.size} different answers`);
  const s = await get('/api/session'); check('nobody is signed in without a cookie', s.status === 200 && (await s.json()).signed_in === false);
  const bad = await fetch(BASE + '/api/session/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: JSON.stringify({ token: 'v1_' + '0'.repeat(48), pin: '000000' }) });
  check('a made-up link signs nobody in', bad.status === 404 && !bad.headers.get('set-cookie'), `status ${bad.status}`);
  const page = await fetch(BASE + '/app'); check('the app page has its security policy', /script-src 'self'/.test(page.headers.get('content-security-policy') || ''));
} else {
// public viewing works for both candidates and exposes nothing private
for (const c of ['farhan_shaikh', 'sana_ansari']) {
  for (const p of [`/api/jobs?candidate_id=${c}&limit=25`, `/api/profile?candidate_id=${c}`, `/api/applications?candidate_id=${c}`, `/api/analytics?candidate_id=${c}`,
    `/api/analytics/discovery?candidate_id=${c}`, `/api/analytics/sources-effectiveness?candidate_id=${c}`, `/api/qualification/metrics?candidate_id=${c}`, `/api/cohorts/metrics?candidate_id=${c}`, `/api/india-remote/summary?candidate_id=${c}`, `/api/today?candidate_id=${c}`]) {
    const r = await get(p); const t = await r.text();
    check(`public ${p.split('?')[0]} (${c.split('_')[0]}) answers 200 without a key`, r.status === 200, `status ${r.status}`);
    // Job postings legitimately contain salaries and contact emails, so text patterns are applied only to candidate-side surfaces.
    const candidateSide = /^\/api\/(profile|candidates|dashboard)/.test(p);
    check(`...and holds no private field${candidateSide ? ', employer, pay or email' : ''}`, !PRIVATE_KEYS.test(t) && (!candidateSide || !PRIVATE_TEXT.test(t)), (t.match(PRIVATE_KEYS) || t.match(PRIVATE_TEXT) || [])[0]);
    if (p.startsWith('/api/applications')) { try { counts[c] = JSON.parse(t).count; } catch {} }
  }
}
for (const p of ['/api/candidates', '/api/dashboard/overview', '/api/sources', '/api/automation/status']) {
  const r = await get(p); const t = await r.text();
  const cs = /^\/api\/(candidates|dashboard)/.test(p);
  check(`public ${p} answers 200 and holds nothing private`, r.status === 200 && !PRIVATE_KEYS.test(t) && (!cs || !PRIVATE_TEXT.test(t)), `status ${r.status}`);
}
console.log(`INFO  application records visible: ${JSON.stringify(counts)}`);
if (process.env.SMOKE_EXPECT_APPLICATIONS) check(`Farhan's application records preserved (${process.env.SMOKE_EXPECT_APPLICATIONS})`, String(counts.farhan_shaikh) === process.env.SMOKE_EXPECT_APPLICATIONS, `found ${counts.farhan_shaikh}`);
const sc = await (await get('/api/analytics/sources-effectiveness?candidate_id=farhan_shaikh')).text();
check('source scorecard has no placeholder feeds', !sc.includes('example.com'));

}

// protected surface
for (const p of ['/api/applications/none/history?candidate_id=farhan_shaikh', '/api/jobs/none/qualification-audit?candidate_id=farhan_shaikh', '/api/automation/runs', '/api/meta', '/api/backups', '/api/sync/activity-logs']) {
  const r = await get(p);
  if (OPEN && isTracker(p)) check(`open tracker GET ${p.split('?')[0]} answers without a key`, r.status === 200 || r.status === 404, `status ${r.status}`);
  else check(`anonymous GET ${p.split('?')[0]} is refused`, r.status === 401, `status ${r.status}`);
}
for (const [m, p, b] of [['POST', '/api/applications', { candidate_id: 'farhan_shaikh', job_id: 'smoke-nonexistent', status: 'SAVED' }], ['PUT', '/api/profile?candidate_id=smoke-nonexistent', {}],
  ['POST', '/api/automation/smoke-nonexistent', {}], ['POST', '/api/jobs/smoke-nonexistent/qualification-override', { candidate_id: 'farhan_shaikh', status: 'READY', reason: 'smoke' }],
  ['POST', '/api/jobs/smoke-nonexistent/feedback?candidate_id=farhan_shaikh', { rating: 'CLEAR' }], ['POST', '/api/profile/import-resume', { text: 'x' }]]) {
  const r = await fetch(BASE + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  if (OPEN && isTracker(p)) check(`open tracker ${m} ${p.split('?')[0]} on a nonexistent job changes nothing (400/404)`, r.status === 404 || r.status === 400, `status ${r.status}`);
  else check(`anonymous ${m} ${p.split('?')[0]} is refused (401)`, r.status === 401, `status ${r.status}`);
}
check('every checked response came from the expected commit', wrongVersion.length === 0, wrongVersion.join(', '));
console.log(failed ? `\n${failed} check(s) failed: roll back (see dashboard/docs/RELEASE.md)` : '\nAll smoke checks passed');
process.exit(failed ? 1 : 0);
