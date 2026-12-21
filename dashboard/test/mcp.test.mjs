import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb, loadWorker, makeEnv } from './harness.mjs';
import { resetApplyQueueEnsuredForTests } from '../worker/mcp.ts';
import {
  detectAtsProvider,
  parseGreenhouseUrl,
  parseLeverUrl,
  parseHtmlFormFields,
} from '../../mcp/formInspector.mjs';

test('Cloud MCP endpoint serves manifest, initialize, tools/list, and resources/list', async () => {
  resetApplyQueueEnsuredForTests();
  const db = createDb();
  const worker = await loadWorker();
  const env = makeEnv(db.d1, { OPEN_TRACKER: 'on', RESPONSE_CACHE: 'off' });

  const manifestRes = await worker.fetch(new Request('https://example.com/mcp', { method: 'GET' }), env);
  assert.equal(manifestRes.status, 200);
  const manifest = await manifestRes.json();
  assert.equal(manifest.name, 'career-job-engine-cloud-mcp');
  assert.equal(manifest.tools.length, 9);

  const initRes = await worker.fetch(
    new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    }),
    env
  );
  assert.equal(initRes.status, 200);
  const initJson = await initRes.json();
  assert.equal(initJson.result.serverInfo.name, 'career-job-engine-cloud-mcp');

  const toolsRes = await worker.fetch(
    new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    }),
    env
  );
  const toolsJson = await toolsRes.json();
  const names = toolsJson.result.tools.map((t) => t.name);
  assert.ok(names.includes('get_today_shortlist'));
  assert.ok(names.includes('queue_job_for_autofill'));
  assert.ok(names.includes('get_pipeline_summary'));
});

test('Cloud MCP tools + /api/apply-queue support end-to-end queue, update, and Clara-style summary', async () => {
  resetApplyQueueEnsuredForTests();
  const db = createDb();
  const worker = await loadWorker();
  const env = makeEnv(db.d1, { OPEN_TRACKER: 'on', RESPONSE_CACHE: 'off' });

  db.sqlite.prepare(
    `INSERT OR IGNORE INTO candidates (id, full_name) VALUES ('farhan_shaikh', 'Farhan Shaikh')`
  ).run();
  db.sqlite.prepare(
    `INSERT INTO jobs (id, title, company, source_adapter, original_posting_url, source_url, discovered_at, is_active, workplace_type)
     VALUES ('job_mcp_1', 'Technical Operations Lead', 'Acme Corp', 'greenhouse', 'https://boards.greenhouse.io/acme/jobs/123', 'https://boards.greenhouse.io/acme/jobs/123', datetime('now'), 1, 'REMOTE')`
  ).run();
  db.sqlite.prepare(
    `INSERT INTO candidate_qualifications (candidate_id, job_id, qualification_status, eligibility_status, strategy_lane)
     VALUES ('farhan_shaikh', 'job_mcp_1', 'READY', 'ELIGIBLE', 'CORE')`
  ).run();

  const queueRes = await worker.fetch(
    new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'queue_job_for_autofill',
          arguments: {
            candidate_id: 'farhan_shaikh',
            job_id: 'job_mcp_1',
            mode: 'assisted_submit',
            answers: { 'why acme': 'Strong fit for workflow automation' },
          },
        },
      }),
    }),
    env
  );
  const queueJson = await queueRes.json();
  assert.equal(queueJson.result.isError, undefined);
  const queued = JSON.parse(queueJson.result.content[0].text);
  assert.equal(queued.ok, true);
  assert.equal(queued.item.status, 'QUEUED');
  assert.equal(queued.item.mode, 'assisted_submit');
  assert.equal(queued.item.answers['why acme'], 'Strong fit for workflow automation');

  const restGet = await worker.fetch(
    new Request('https://example.com/api/apply-queue?candidate_id=farhan_shaikh&status=QUEUED'),
    env
  );
  assert.equal(restGet.status, 200);
  const restData = await restGet.json();
  assert.equal(restData.count, 1);
  assert.equal(restData.items[0].job_title, 'Technical Operations Lead');

  const patchRes = await worker.fetch(
    new Request(`https://example.com/api/apply-queue/${encodeURIComponent(queued.item.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        candidate_id: 'farhan_shaikh',
        status: 'SUBMITTED',
        last_message: 'Submitted safely via extension',
      }),
    }),
    env
  );
  assert.equal(patchRes.status, 200);
  const patchData = await patchRes.json();
  assert.equal(patchData.item.status, 'SUBMITTED');

  const applyRes = await worker.fetch(
    new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'update_application_status',
          arguments: {
            candidate_id: 'farhan_shaikh',
            job_id: 'job_mcp_1',
            status: 'APPLIED',
            notes: 'Applied via MCP + Extension',
          },
        },
      }),
    }),
    env
  );
  const applyJson = await applyRes.json();
  assert.equal(applyJson.result.isError, undefined);

  const summaryRes = await worker.fetch(
    new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 12,
        method: 'tools/call',
        params: {
          name: 'get_pipeline_summary',
          arguments: { candidate_id: 'farhan_shaikh' },
        },
      }),
    }),
    env
  );
  const summaryJson = await summaryRes.json();
  const summary = JSON.parse(summaryJson.result.content[0].text);
  assert.equal(summary.application_counts.APPLIED, 1);
  assert.equal(summary.apply_queue_counts.SUBMITTED, 1);

  const unauthRes = await worker.fetch(
    new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 13,
        method: 'tools/call',
        params: { name: 'get_today_shortlist', arguments: { candidate_id: 'unknown_private_user' } },
      }),
    }),
    env
  );
  const unauthJson = await unauthRes.json();
  assert.equal(unauthJson.result.isError, true);
});

test('Local MCP ATS formInspector detects providers, parses URLs, fields, custom questions, and CAPTCHAs', () => {
  assert.equal(detectAtsProvider('https://boards.greenhouse.io/acme/jobs/12345'), 'greenhouse');
  assert.equal(detectAtsProvider('https://jobs.lever.co/acme/abc-def'), 'lever');
  assert.equal(detectAtsProvider('https://jobs.ashbyhq.com/acme/123'), 'ashby');
  assert.deepEqual(parseGreenhouseUrl('https://boards.greenhouse.io/acme/jobs/12345?gh_src=x'), {
    board: 'acme',
    jobId: '12345',
  });
  assert.deepEqual(parseLeverUrl('https://jobs.lever.co/acme/abc-def/apply'), {
    company: 'acme',
    postingId: 'abc-def',
  });

  const html = `
    <form>
      <label for="fn">First Name</label><input id="fn" type="text" required />
      <label for="em">Email</label><input id="em" type="email" required />
      <label for="cv">Resume</label><input id="cv" type="file" required />
      <label for="why">Why do you want to work here?</label><textarea id="why" name="why_us" required></textarea>
      <div class="g-recaptcha" data-sitekey="abc"></div>
    </form>
  `;
  const parsed = parseHtmlFormFields(html);
  assert.equal(parsed.hasCaptcha, true);
  assert.deepEqual(
    parsed.standardFields.map((f) => f.key),
    ['first_name', 'email', 'resume_pdf']
  );
  assert.equal(parsed.customQuestions.length, 1);
  assert.equal(parsed.customQuestions[0].label, 'Why do you want to work here?');
  assert.equal(parsed.customQuestions[0].required, true);
});
