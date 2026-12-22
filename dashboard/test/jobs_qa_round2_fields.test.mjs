// QA round 2 (Dec): role titles that were missed, other trades behind matching titles, and duplicate postings. No personal data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, FARHAN_ROLE, farhanOtherTrade, sanaOtherTrade, companyKey } from '../worker/discovery.ts';
import { titleKey, reviewKey } from '../worker/twins.ts';
import { keepTwins, sameAcrossSites } from '../scripts/shortlist_select.mjs';

const farhan = { id: 'farhan_shaikh', qualification_threshold: 70, total_years_experience: 9,
  primary_skills: JSON.stringify(['HubSpot', 'Workflow Automation', 'CRM Configuration', 'Zapier', 'Process Design', 'API Integrations', 'Stakeholder Management', 'Requirements Gathering']),
  target_roles: JSON.stringify(['Technical Operations Lead', 'Implementation Manager', 'Automation Specialist', 'Technical Project Manager']) };
const sana = { id: 'sana_ansari', qualification_threshold: 60, total_years_experience: 9.2,
  primary_skills: JSON.stringify(['Reliability', 'Preventive Maintenance', 'Root Cause Analysis', 'Breakdown Maintenance', 'Maintenance Planning', 'Industrial Utilities']),
  target_roles: JSON.stringify(['Reliability Engineer', 'Maintenance Engineer (Power Plant)', 'Plant Engineer']) };
const F = (title, description) => evaluate(farhan, { id: 'x', title, company: 'Acme', url: 'https://e.com/x', location: 'Remote - India', description, remote: true, source: 'greenhouse' });
const S = (title, description) => evaluate(sana, { id: 'x', title, company: 'Acme', url: 'https://e.com/x', location: 'Pune, Maharashtra, India', description, remote: false, source: 'successfactors' });
const OPS = 'Own requirements gathering, CRM configuration in HubSpot, workflow automation with Zapier and API integrations, process design and stakeholder management through go-live. ';
const PLANT = 'Plan preventive and breakdown maintenance of the boilers, compressors and pumps in our plant, lead root cause analysis and maintenance planning, and run the industrial utilities and spares. ';

test('Farhan: automation-builder titles count as his role and reach his threshold', () => {
  for (const t of ['GTM Systems Manager', 'Revenue Systems Manager', 'HighLevel Expert', 'Go-High-Level Specialist', 'Go High Level Specialist', 'Workflow Engineer', 'n8n Expert',
    'Zapier Expert', 'No-Code Builder', 'Low Code Specialist', 'Deployment Strategist', 'Forward Deployed Engineer', 'Business Process Analyst']) {
    assert.ok(FARHAN_ROLE.test(t), t);
    const e = F(t, OPS + OPS);
    assert.ok(e.score >= 70, `${t}: ${e.score}`);
  }
  assert.ok(!FARHAN_ROLE.test('High-Level Design Engineer'));
});

test('Farhan: another trade behind a matching title is capped below his list', () => {
  const G = 'Process design and stakeholder management. ';
  for (const [t, d] of [
    ['Industrial Automation Engineer', 'Program PLC and SCADA systems, Siemens S7 and HMI screens, and link the MES. '],
    ['Automation Specialist', 'Maintain PLC and DCS control loops and field instrumentation at our pharma plant. '],
    ['Technical Project Manager', 'Plan the tower in Primavera P6, manage RFIs, the BOQ, subcontractors and civil and MEP works. '],
    ['Technical Operations Lead', 'Lead A320 line maintenance records in AMOS with the CAMO team and B1/B2 engineers. '],
    ['Revenue Cycle Implementation Manager', 'Implement medical billing and claims submission for US hospitals, with ICD-10 and payer rules. '],
  ]) { const e = F(t, G + d + G); assert.ok(farhanOtherTrade(t, d), t); assert.ok(e.score < 60, `${t}: ${e.score}`); }
});

test('Farhan: his own work for a factory, a builder or a hospital customer keeps its score', () => {
  for (const d of ['Our customers are manufacturers that use SCADA and PLC data. ', 'Our SaaS serves construction site teams and subcontractors. ', 'Our SaaS customers are hospitals using an EHR. ']) {
    assert.equal(farhanOtherTrade('Implementation Manager', OPS + d), null, d);
    assert.equal(farhanOtherTrade('Client Onboarding Manager', 'Onboard hospitals and payers to our EHR platform.'), null);
    assert.ok(F('Implementation Manager', OPS + d + OPS).score >= 70, d);
  }
});

test('Sana: software, medical-equipment and aircraft maintenance are other trades', () => {
  for (const [t, d] of [
    ['Reliability Engineer', 'Run chaos engineering on Kubernetes and AWS, own observability and SLOs, and lead root cause analysis. '],
    ['Maintenance Engineer', 'Bug fixing in our legacy Java application, SQL queries and production support. '],
    ['Application Maintenance Engineer', 'Resolve SAP PM support tickets for plant maintenance users. '],
    ['Medical Equipment Maintenance Engineer', 'Preventive maintenance of MRI and CT scanners in hospitals. '],
    ['Maintenance Planner', 'Plan A320 checks in AMOS with preventive maintenance work packages. '],
  ]) { assert.ok(sanaOtherTrade(t, d), t); const e = S(t, d + d); assert.ok(e.score < 50, `${t}: ${e.score}`); }
});

test('Sana: plant work that names SAP PM, a cloud tool or a hospital keeps its score', () => {
  for (const d of ['', 'Raise work orders in SAP PM and pull reports with SQL and Python. ', 'Sensor data is sent to AWS and Azure. ', 'We supply power to a hospital and an airport. ']) {
    assert.equal(sanaOtherTrade('Maintenance Engineer', PLANT + d), null, d);
    assert.ok(S('Maintenance Engineer', PLANT + d + PLANT).score >= 60, d);
  }
});

test('Duplicates: "&" and "and", and a career-site name, are one title and one employer', () => {
  assert.equal(titleKey('AI Implementation & Client Support Specialist'), titleKey('AI Implementation and Client Support Specialist'));
  assert.equal(titleKey('Operation &amp; Maintenance Engineer'), titleKey('Operation and Maintenance Engineer'));
  assert.equal(companyKey('Adani Career Site'), companyKey('Adani'));
  assert.notEqual(companyKey('Adani Power'), companyKey('Adani'));
  assert.equal(reviewKey('Adani Career Site', 'Lead - Inplant FM'), reviewKey('Adani', 'Lead - Inplant FM'));
});

test('Duplicates: one text on two sites is one posting when a copy names only the country; two cities stay two jobs', () => {
  const now = '2026-12-21T00:00:00Z', text = PLANT + PLANT + PLANT;
  const row = (o) => ({ candidate_id: 'sana_ansari', company: 'Adani', title: 'Lead - Inplant FM', location: 'India', workplace: 'ONSITE', source: 'successfactors', score: 95, description: text,
    discovered_at: '2026-12-15T00:00:00Z', last_verified_at: now, eligibility: 'ELIGIBLE', ...o });
  const a = row({ job_id: 'a', url: 'https://careers.example.com/job/1' }), b = row({ job_id: 'b', url: 'https://jobs.example.org/x/2', company: 'Adani Career Site', location: 'Singrauli, Madhya Pradesh, India' });
  const c = row({ job_id: 'c', url: 'https://jobs.example.org/x/3', location: 'Mundra, Gujarat, India' });
  assert.equal(keepTwins([a, b], now).length, 1);
  assert.equal(sameAcrossSites(b, c), false);
  assert.equal(keepTwins([b, c], now).length, 2);
});
