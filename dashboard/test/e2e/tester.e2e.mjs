// A tester's personal link (migration 0030), in a real browser against a LOCAL `wrangler dev` with the general seed (test/seed-sql.mjs):
//   E2E_BASE=http://localhost:8787 E2E_KEY=<local test key> node test/e2e/tester.e2e.mjs [desktop|mobile]
// The operator makes a private client and a personal link; the tester opens it, sees only their own page, saves and applies, writes a note, reloads
// and finds it all; Farhan's and Sana's pages are not reachable from it; revoking ends it with a plain message.
import { createRequire } from 'node:module';
const { chromium } = createRequire(new URL('../../frontend/package.json', import.meta.url))('playwright');
const BASE = process.env.E2E_BASE || 'http://localhost:8787', KEY = process.env.E2E_KEY, mode = process.argv[2] || 'mobile';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error('tester e2e only runs against a local server');
if (!KEY) throw new Error('E2E_KEY is required (the operator makes the link)');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${mode}] ${name}${ok ? '' : '  -> ' + String(detail).slice(0, 300)}`); };
const op = async (path, method = 'GET', body) => (await fetch(BASE + '/api' + path, { method, headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
const ID = 'e2e_tester_' + mode;
await op('/clients/' + ID, 'DELETE');
await op('/clients', 'POST', { id: ID, full_name: 'Test Tester', search_profile: { role_keywords: ['role'], location_mode: 'HOME_OR_RELOCATE', home_country: 'India' } });
await op(`/clients/${ID}/backfill`, 'POST');
const link = await op(`/clients/${ID}/share-links`, 'POST', { label: 'e2e', can_track: true });

const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM, args: ['--no-sandbox'] } : {});
const ctx = await browser.newContext(mode === 'mobile' ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage(); const errors = [], calls = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('request', (r) => { if (r.url().includes('/api/')) calls.push(r.url()); });
const body = async () => (await page.innerText('body')).replace(/\s+/g, ' ');
await page.goto(BASE + link.path, { waitUntil: 'networkidle' });
check('T1 the link opens the job seeker page, on their own Today screen', (await page.evaluate(() => location.hash)) === '#me/today' && /Your jobs/.test(await body()), page.url());
check('T2 nobody else is on the page or asked for', !/Farhan|Sana/.test(await body()) && !calls.some((u) => /farhan|sana/i.test(u)), calls.find((u) => /farhan|sana/i.test(u)));
check('T3 the link is no longer in the address bar', !page.url().includes('view='));
await page.getByRole('button', { name: /^See all \d+ jobs found so far$/ }).click();
await page.waitForSelector('[data-testid="job-card"]');
const card = page.locator('[data-testid="job-card"]').first(), jobId = await card.getAttribute('data-job-id');
await card.getByRole('button', { name: /^Save: / }).click();
await page.waitForSelector('[data-testid="toast"]:has-text("Saved")');
await card.getByRole('button', { name: /^I applied: / }).click();
await page.waitForSelector('[data-testid="toast"]:has-text("Marked as applied")');
await page.locator('[data-testid="my-applications"]').click();
const item = page.locator(`[data-testid="group-waiting"] [data-job-id="${jobId}"]`);
await item.waitFor();
check('T4 an applied job is in "Your applications"', /Your applications/.test(await body()));
await item.locator('textarea').fill('rang them on Monday');
await item.getByRole('button', { name: 'Save note' }).click();
await page.waitForSelector('[data-testid="toast"]:has-text("Note saved")');
await page.reload({ waitUntil: 'networkidle' });
check('T5 after a reload the stage and the note are still there', (await item.locator('textarea').inputValue()) === 'rang them on Monday');
await page.evaluate(() => { location.hash = '#farhan/today'; }); await page.waitForTimeout(600);
check('T6 typing another person\'s address stays on their own page', !/Farhan/.test(await body()) && !calls.some((u) => /farhan/i.test(u)));
check('T7 no sideways scrolling', (await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
if (process.env.E2E_SHOT) { await page.evaluate(() => { location.hash = '#me/all'; }); await page.waitForSelector('[data-testid="job-card"]'); await page.screenshot({ path: process.env.E2E_SHOT }); }
check('T8 no console errors', errors.length === 0, errors.join(' | '));
await op(`/clients/${ID}/share-links/${link.link_id}`, 'DELETE');
await page.goto(BASE + '/app#me/today'); await page.reload({ waitUntil: 'networkidle' });
check('T9 a revoked link says so plainly', /This link no longer works/.test(await body()), await body());
await op('/clients/' + ID, 'DELETE');
await browser.close();
console.log(`${mode}: ${total - failed}/${total} passed`);
process.exit(failed ? 1 : 0);
