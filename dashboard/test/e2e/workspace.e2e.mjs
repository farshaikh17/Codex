// A new person's own workspace (migration 0033), in a real browser against a LOCAL `wrangler dev` with the general seed and everyone private:
//   E2E_BASE=http://localhost:8787 E2E_KEY=<local test key> node test/e2e/workspace.e2e.mjs [desktop|mobile]
// The person says what they want, their list fills, they add a CV and answers, write a draft on a job, apply, see their progress and send a message; the
// operator reads the message and changes the person's search.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(new URL('../../frontend/package.json', import.meta.url)), { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.E2E_BASE || 'http://localhost:8787', KEY = process.env.E2E_KEY, mode = process.argv[2] || 'mobile';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) throw new Error('workspace e2e only runs against a local server');
if (!KEY) throw new Error('E2E_KEY is required (the operator makes the link)');
let failed = 0, total = 0;
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${mode}] ${name}${ok ? '' : '  -> ' + String(detail).slice(0, 300)}`); };
const op = async (path, method = 'GET', body) => (await fetch(BASE + '/api' + path, { method, headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();
const ID = 'e2e_workspace_' + mode;
await op(`/clients/${ID}`, 'DELETE');
await op('/clients', 'POST', { id: ID, full_name: 'Test Newcomer', search_profile: { role_keywords: ['nothing yet'], location_mode: 'REMOTE_FROM_HOME', home_country: 'India' } });
const link = await op(`/clients/${ID}/share-links`, 'POST', { label: 'e2e', can_track: true });

const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM, args: ['--no-sandbox'] } : {});
const size = mode === 'mobile' ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } };
const ctx = await browser.newContext({ ...size, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage(), errors = []; page.setDefaultTimeout(15000);
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const shot = async (n, p = page) => { if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${mode}-ws-${n}.png`, fullPage: n !== 'draft' }); };
const flat = async (n, p = page) => check(`${n} does not scroll sideways`, (await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0);
const axe = async (n, p = page) => { await p.waitForTimeout(400); await p.evaluate(AXE);
  const v = await p.evaluate(async () => (await axe.run(document, { preload: false, runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 3).map((n) => n.html.slice(0, 120)).join(' ; ')}`));
  check(`${n} has no accessibility faults`, v.length === 0, v.join(' | ')); };
const toast = (t) => page.locator('[data-testid="toast"]', { hasText: t }).first().waitFor();
const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); };

await page.goto(BASE + link.path, { waitUntil: 'networkidle' });
await page.getByLabel('New PIN').fill('204816'); await page.getByLabel('Same PIN again').fill('204816'); await page.getByRole('button', { name: 'Save PIN and open' }).click();
const steps = page.locator('[data-testid="first-steps"]'); await steps.waitFor();
check('W1 a new person sees the first steps, none done', /0 of 4 done/.test(await steps.innerText()), await steps.innerText());
await shot('first-steps'); await flat('W1 Today'); await axe('W1 Today');
await steps.getByRole('button', { name: 'Say what you are looking for' }).click();
const form = page.locator('[data-testid="search-form"]'); await form.waitFor();
await form.getByRole('button', { name: 'Save and find my jobs' }).click();
check('W2 an empty form says what is missing', /years of experience/i.test(await form.getByRole('alert').innerText()));
await form.getByRole('button', { name: 'Data and analytics' }).click();
await form.getByLabel('Job titles you want').fill('Role'); await form.getByLabel('Your main skills').fill('SQL, Tableau'); await form.getByLabel('Years of experience').fill('4');
await form.getByLabel('Where do you want to work?').selectOption('both');
await shot('profile'); await flat('W2 My profile'); await axe('W2 My profile');
await form.getByRole('button', { name: 'Save and find my jobs' }).click();
await page.locator('[data-testid="toast"]', { hasText: /Done\. \d+ jobs on your list/ }).waitFor({ timeout: 60000 });
check('W3 saving fills the list', Number((await page.locator('[data-testid="toast"]').innerText()).match(/\d+/)[0]) > 100, await page.locator('[data-testid="toast"]').innerText());
check('W3 it offers the new list', (await page.locator('[data-testid="search-done"]').getByRole('button', { name: 'See my list' }).count()) === 1);
await page.getByLabel(/Paste the text of your CV/).fill('Test Newcomer, analyst. Built reports in SQL.'); await page.getByRole('button', { name: 'Save CV' }).click(); await toast('CV saved');
await page.getByLabel('Notice period').fill('30 days'); await page.getByLabel('Tell us about yourself').fill('I turn messy data into plain answers.'); await page.getByRole('button', { name: 'Save answers' }).click(); await toast('Answers saved');
await page.reload({ waitUntil: 'networkidle' });
check('W4 everything is still there after a reload', (await page.getByLabel('Notice period').inputValue()) === '30 days' && /Built reports/.test(await page.getByLabel(/Paste the text/).inputValue()) && (await page.getByLabel('Job titles you want').inputValue()) === 'Role');
await go('#me/all'); await page.locator('[data-testid="job-card"]').first().waitFor();
const id = await page.locator('[data-testid="job-card"]').first().getAttribute('data-job-id');
await go(`#me/job/${id}`);
const drafts = page.locator('[data-testid="drafts"]'); await drafts.waitFor();
await drafts.getByRole('button', { name: 'Start one for me' }).click();
const box = drafts.getByLabel('Cover note');
check('W5 a started draft uses their own words', /messy data into plain answers/.test(await box.inputValue()), await box.inputValue());
await drafts.getByRole('button', { name: 'Message to someone there' }).click(); await drafts.getByRole('button', { name: 'Cover note' }).click();
check('W6 unsaved text survives switching drafts', /messy data/.test(await box.inputValue()));
await drafts.getByRole('button', { name: 'Save draft' }).click(); await drafts.getByText('Draft saved').waitFor();
await drafts.scrollIntoViewIfNeeded(); await shot('draft'); await axe('W6 the drafts');
await drafts.getByRole('button', { name: 'Copy', exact: true }).first().click(); await drafts.getByText('Draft copied').waitFor();
check('W7 the draft is on the clipboard', /messy data/.test(await page.evaluate(() => navigator.clipboard.readText())));
await drafts.getByRole('button', { name: /^Ask / }).click(); await drafts.getByText('Request copied').waitFor();
check('W8 the request names the job', (await page.evaluate(() => navigator.clipboard.readText())).includes(id));
await page.reload({ waitUntil: 'networkidle' }); await drafts.waitFor();
check('W9 the draft is kept on the job', /messy data/.test(await box.inputValue()));
await page.getByRole('dialog').getByRole('button', { name: 'I applied', exact: true }).click(); await page.waitForTimeout(800);
await go('#me/applications'); const prog = page.locator('[data-testid="progress"]'); await prog.waitFor(); await page.waitForTimeout(500);
check('W10 the application counts this week', /This week: 1 of 5/.test(await prog.innerText()), await prog.innerText());
await shot('progress'); await flat('W10 My applications'); await axe('W10 My applications');
await page.getByRole('button', { name: 'Something wrong? Tell us' }).click(); await page.getByLabel(/What is wrong/).fill(`Hello from ${mode}`); await axe('W10 the message form'); await page.getByRole('button', { name: 'Send', exact: true }).click(); await toast('Sent');
await go('#me/today'); await steps.waitFor();
check('W11 three of the four steps are done', /3 of 4 done/.test(await steps.innerText()), await steps.innerText());
await steps.getByRole('button', { name: 'Hide' }).click(); await page.waitForTimeout(500); await page.reload({ waitUntil: 'networkidle' });
check('W12 hidden steps stay hidden', (await steps.count()) === 0);
check('W13 no errors on the page', errors.length === 0, errors.join(' | '));

const desk = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); desk.setDefaultTimeout(15000); await desk.addInitScript((k) => { sessionStorage.setItem('admin_session_key', k); }, KEY);
await desk.goto(BASE + '/app?operator=1', { waitUntil: 'networkidle' });
if (!(await desk.getByText('Manage clients').count())) check('O1 the operator page opens', false, (await desk.innerText('body')).slice(0, 300));
else {
  await desk.getByText('Manage clients').first().click(); await desk.getByRole('button', { name: /^Messages/ }).click();
  const m = desk.locator('[data-testid="messages-view"] li', { hasText: `Hello from ${mode}` }).first(); await m.waitFor(); check('O1 the operator reads the message', /Test Newcomer/.test(await m.innerText()));
  await m.getByRole('button', { name: 'Done' }).click(); await m.getByRole('button', { name: 'Open again' }).waitFor();
  await desk.getByRole('button', { name: 'Clients', exact: true }).click();
  const row = desk.locator(`tr[data-client-id="${ID}"]`); await row.getByRole('button', { name: 'What they look for' }).click();
  await desk.getByLabel('Words to rank lower').fill('Role 1'); await shot('operator', desk); await axe('O2 the search form', desk); await desk.getByRole('button', { name: 'Save and find jobs again' }).click();
  await desk.getByText(/Saved what Test Newcomer looks for/).waitFor({ timeout: 60000 }); check('O2 the operator changes a search', true);
}
await op(`/clients/${ID}`, 'DELETE');
await browser.close();
console.log(`${mode}: ${total - failed}/${total} passed`);
process.exit(failed ? 1 : 0);
