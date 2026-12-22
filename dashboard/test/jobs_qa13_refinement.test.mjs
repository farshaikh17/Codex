// Refinement sprint QA tests (profile_v29): explicit onsite/hybrid guard for remote-only Farhan, multi-pipe title places,
// expanded senior/executive caps, single-skill + over-seniority blocks, and live domain/platform false positives.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluate, titlePlaces, RULES_MARKER, AVOID_TITLE_CAP, PLATFORM_GAP_CAP, FAR_ABOVE_GAP,
} from '../worker/discovery.ts';
import { selectShortlist, fitsReady, fitsStretchRule } from '../scripts/shortlist_select.mjs';
import { createDb, loadWorker, makeEnv, ADMIN_KEY } from './harness.mjs';
import { buildApplicationBrief, buildOutreachNote } from '../frontend/src/jobHelpers.ts';

const farhan = {
  id: 'farhan_shaikh',
  qualification_threshold: 70,
  total_years_experience: 9,
  primary_skills: JSON.stringify([
    'HubSpot', 'Workflow Automation', 'CRM Configuration', 'Zapier',
    'Process Design', 'API Integrations', 'Requirements Gathering', 'Stakeholder Management',
  ]),
  target_roles: JSON.stringify([
    'Technical Operations Lead', 'Implementation Manager', 'Automation Specialist',
    'Revenue Operations Specialist', 'Technical Account Manager', 'Technical Project Manager',
  ]),
};

const sana = {
  id: 'sana_ansari',
  qualification_threshold: 60,
  total_years_experience: 9.2,
  primary_skills: JSON.stringify(['Reliability', 'Preventive Maintenance', 'Root Cause Analysis', 'Boilers', 'Turbines']),
  target_roles: JSON.stringify(['Reliability Engineer', 'Maintenance Engineer (Power Plant)', 'Plant Engineer']),
};

const CRM = 'Own HubSpot CRM configuration, workflow automation with Zapier and API integrations, process design, requirements gathering and stakeholder management. '.repeat(3);
const INDIA = 'This is a fully remote role open to candidates in India. ';
const evF = (title, description, o = {}) => evaluate(farhan, {
  id: 'x', title, company: o.company || 'Acme', url: 'https://e.com/x',
  location: o.location ?? 'Remote - India', description,
  remote: o.remote ?? true, workplace: o.workplace, source: o.source || 'builtin', board: o.board,
});

test('marker: profile_v29 or later is active', () => {
  assert.ok(Number(/^profile_v(\d+)$/.exec(RULES_MARKER)?.[1]) >= 29, RULES_MARKER);
});

test('Farhan: stored ONSITE or HYBRID workplace is INELIGIBLE even when body mentions remote teams', () => {
  const orbit = evF('Senior Marketing Automation Specialist', CRM + ' Collaborate across distributed remote teams. 100% remote collaboration.', {
    location: 'Hyderabad, India', remote: false, workplace: 'ONSITE',
  });
  assert.equal(orbit.eligibility, 'INELIGIBLE');
  assert.match(orbit.reason, /on-site or hybrid/i);

  const hybrid = evF('Technical Account Manager', CRM + INDIA, {
    location: 'Pune, India', remote: true, workplace: 'HYBRID',
  });
  assert.equal(hybrid.eligibility, 'INELIGIBLE');

  // Near miss: Remote - India with REMOTE workplace remains ELIGIBLE
  const ok = evF('Technical Account Manager', CRM + INDIA, { location: 'Remote - India', remote: true, workplace: 'REMOTE' });
  assert.equal(ok.eligibility, 'ELIGIBLE');
});

test('multi-pipe title places catch foreign countries before trailing Remote while preserving slash behavior', () => {
  assert.ok(titlePlaces('Product Marketing Operations Manager | Germany | Remote').includes('Germany'));
  assert.deepEqual(titlePlaces('Solutions Engineer - Dublin / US Remote'), ['US Remote']);

  const grafana = evF('Product Marketing Operations Manager | Germany | Remote', CRM, {
    location: 'Remote', remote: true, source: 'weworkremotely',
  });
  assert.equal(grafana.eligibility, 'INELIGIBLE');
});

test('expanded over-seniority caps AVP, Co-founder, Head -, C-suite, and Staff Technical Program Manager below floor', () => {
  for (const title of [
    'Head - Revenue Operations',
    'Co-Founder, Operations',
    'AVP - Technical Delivery',
    'Chief Operating Officer',
    'Staff Technical Program Manager',
    'Director, Customer Success Operations',
  ]) {
    const r = evF(title, CRM + INDIA);
    assert.ok(r.score <= farhan.qualification_threshold - FAR_ABOVE_GAP && r.score < 60, `${title}: expected <=54, got ${r.score} (${r.qualification_reason})`);
  }
  // Near misses: Staff TAM (tested in QA 12), Chief of Staff, and Founder's Office stay viable
  for (const title of ['Staff, Technical Account Manager', 'Chief of Staff', "Founder's Office - Technical Operations"]) {
    const r = evF(title, CRM + INDIA);
    assert.ok(r.score >= 70, `${title}: expected >=70, got ${r.score} (${r.qualification_reason})`);
  }
});

test('1 matched skill + over-seniority stays below Stretch floor and blocked from shortlist selector', () => {
  const oneSkillSenior = evF(
    'Senior Technical Project Manager',
    'We are looking for a seasoned leader with 15+ years of experience owning enterprise transformation programs and stakeholder management. ' + 'x '.repeat(80),
  );
  assert.ok(oneSkillSenior.skills.length < 2, `expected <2 skills, got ${oneSkillSenior.skills}`);
  assert.ok(oneSkillSenior.score < 60, `single-skill over-senior must stay below 60, got ${oneSkillSenior.score}`);

  const row = (o) => ({
    kind: 'pool', candidate_id: 'farhan_shaikh', job_id: 's1', title: 'Director of Implementation',
    company: 'BigCo', location: 'Remote - India', workplace: 'REMOTE', source: 'greenhouse',
    url: 'https://e.com/1', description: 'x '.repeat(350), active: 1, marked: 1,
    eligibility: 'ELIGIBLE', threshold: 70, verified: true, score: 68, skill_score: 20, target_exact: 1,
    reason: 'Cloud discovery match. Pitched above the candidate\'s level.', status: 'NEEDS_REVIEW', ...o,
  });
  assert.equal(fitsStretchRule(row({})), false, 'over-senior + <2 skills cannot enter Stretch via target_exact');
  assert.equal(fitsReady(row({ score: 75 })), false);
  // Selector also blocks explicit ONSITE Farhan rows
  assert.equal(fitsReady(row({ workplace: 'ONSITE', location: 'Hyderabad, India', skill_score: 60, score: 85, reason: 'Matches 3 skills.' })), false);
  const res = selectShortlist([row({})], { now: Date.now() });
  assert.equal(res.changes.filter((c) => c.to !== 'NEEDS_REVIEW').length, 0);
});

test('live false positives: architects, financial/lab ops, payroll implementation, and Vena Solutions stay below 60', () => {
  for (const [title, desc] of [
    ['Sr Integration Architect', CRM + INDIA],
    ['Enterprise Architect - CRM Platforms', CRM + INDIA],
    ['Financial Operations Sr. Engineer', CRM + INDIA],
    ['Laboratory Operations and Solution Lead', CRM + INDIA],
    ['Payroll Implementation Manager', CRM + INDIA + 'Run multi-country payroll compliance, tax filing, garnishments and payrun setup in Deel and ADP.'],
    ['Manager - Vena Solutions (53233)', CRM + INDIA],
  ]) {
    const r = evF(title, desc);
    const maxCap = Math.max(AVOID_TITLE_CAP, PLATFORM_GAP_CAP);
    assert.ok(r.score <= maxCap && r.score < 60, `${title}: expected <=${maxCap}, got ${r.score} (${r.qualification_reason})`);
  }
  // Payroll Implementation with ONLY generic skills (even without ADP/Deel) stays capped below 70 (Worth a try at most)
  const genericPayroll = evF('Payroll Implementation Manager', 'Manage client go-lives with requirements gathering and stakeholder management. ' + INDIA + 'x '.repeat(80));
  assert.ok(genericPayroll.score < 70, `expected <70 for generic-skills Payroll Implementation, got ${genericPayroll.score}`);
  // Sana reliability sanity check remains READY-eligible
  const rs = evaluate(sana, {
    id: 's1', title: 'Reliability Engineer', company: 'PlantCo', url: 'https://e.com/s',
    location: 'Pune, India', description: 'Lead reliability and preventive maintenance of boilers and turbines. '.repeat(4),
    remote: false, workplace: 'ONSITE', source: 'workday',
  });
  assert.ok(rs.score >= 70 && rs.eligibility === 'ELIGIBLE');
});

test('compact list endpoints omit heavy descriptions while job detail and full list preserve them', async () => {
  const worker = await loadWorker();
  const { sqlite, d1 } = createDb();
  const run = (sql, ...p) => sqlite.prepare(sql).run(...p);
  run(`INSERT INTO candidates(id,full_name,current_location,qualification_threshold,primary_skills) VALUES (?,?,?,?,?)`,
    'farhan_shaikh', 'Farhan', 'Mumbai, India', 70, '["HubSpot","SQL"]');
  const longDesc = 'Detailed implementation responsibilities with HubSpot and SQL. ' + 'word '.repeat(250);
  run(`INSERT INTO jobs(id,title,company,source_adapter,source_url,is_active,location_restrictions,description,workplace_type,discovered_at,provenance) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    'j-compact', 'Implementation Manager', 'CompactCo', 'lever', 'https://jobs.lever.co/compactco/1', 1, 'Remote - India', longDesc, 'REMOTE', new Date().toISOString(), 'LIVE_PUBLIC');
  run(`INSERT INTO candidate_qualifications(candidate_id,job_id,qualification_status,strategy_lane,eligibility_status,qualification_reason) VALUES (?,?,?,?,?,?)`,
    'farhan_shaikh', 'j-compact', 'READY', 'STRONGEST_FIT', 'ELIGIBLE', 'Matches 2 skills.');
  run(`INSERT INTO candidate_job_scores(candidate_id,job_id,overall_score,skill_score,role_score) VALUES (?,?,?,?,?)`,
    'farhan_shaikh', 'j-compact', 86, 80, 90);
  const env = makeEnv(d1);
  const call = async (p) => {
    const res = await worker.fetch(new Request('https://test.invalid' + p, { headers: { Authorization: `Bearer ${ADMIN_KEY}` } }), env, { waitUntil() {} });
    assert.equal(res.status, 200);
    return res.json();
  };

  const today = await call('/api/today?candidate_id=farhan_shaikh');
  assert.equal(today.best.length, 1);
  assert.equal(today.best[0].id, 'j-compact');
  assert.equal(today.best[0].description, '', '/api/today strips description');

  const compactList = await call('/api/jobs?candidate_id=farhan_shaikh&compact=1&exclude_dismissed=true&exclude_applied=true');
  assert.equal(compactList.jobs[0].description, '', '/api/jobs?compact=1 strips description');

  const fullList = await call('/api/jobs?candidate_id=farhan_shaikh&exclude_dismissed=true&exclude_applied=true');
  assert.equal(fullList.jobs[0].description, longDesc, 'default /api/jobs keeps full description');

  const detail = await call('/api/jobs/j-compact?candidate_id=farhan_shaikh');
  assert.equal(detail.description, longDesc, '/api/jobs/:id returns full description');
});

test('application prep helpers and custom client profile scoring work cleanly', () => {
  const brief = buildApplicationBrief(
    { title: 'Revenue Operations Specialist', role_family: 'Revenue systems / RevOps', location_restrictions: 'Remote - India' },
    'Termgrid Inc.',
    ['HubSpot', 'API Integrations'],
    ['Workato'],
  );
  assert.match(brief, /Revenue Operations Specialist at Termgrid Inc\./);
  assert.match(brief, /HubSpot, API Integrations/);
  assert.match(brief, /Workato/);

  const note = buildOutreachNote({ title: 'Revenue Operations Specialist' }, 'Termgrid Inc.', ['HubSpot', 'Zapier']);
  assert.match(note, /Revenue Operations Specialist role at Termgrid Inc\. with hands-on experience in HubSpot, Zapier/);

  const customClient = {
    id: 'client_test_devops',
    qualification_threshold: 65,
    total_years_experience: 6,
    primary_skills: JSON.stringify(['Kubernetes', 'Terraform', 'AWS', 'CI/CD']),
    target_roles: JSON.stringify(['Platform Engineer', 'Site Reliability Engineer']),
    search_profile: JSON.stringify({
      role_keywords: ['Platform Engineer', 'Site Reliability Engineer'],
      location_mode: 'REMOTE_FROM_HOME',
      home_country: 'India',
    }),
  };
  const ev = evaluate(customClient, {
    id: 'ext1',
    title: 'Platform Engineer',
    company: 'CloudCo',
    url: 'https://cloudco.example/1',
    location: 'Remote - India',
    description: 'Build Kubernetes clusters and Terraform CI/CD pipelines on AWS. Fully remote in India. '.repeat(3),
    remote: true,
    workplace: 'REMOTE',
    source: 'greenhouse',
  });
  assert.equal(ev.eligibility, 'ELIGIBLE');
  assert.ok(ev.score >= 65, `expected custom client score >= 65, got ${ev.score}`);
});
