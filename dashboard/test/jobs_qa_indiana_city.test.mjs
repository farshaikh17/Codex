// QA 17 Dec: 'Portage, IN' (SMS Mill Services, a US plant) was on Sana's Best matches and six 'Indianapolis, IN' postings were eligible for her,
// because 'IN' is also India's code and their text gave no American clue. A known Indiana city, or a five-digit US ZIP, now marks the place as
// Indiana on its own. Indian places written with the ISO code stay India. No personal data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, indianaPlace, RULES_MARKER } from '../worker/discovery.ts';

const sana = { id: 'sana_ansari', qualification_threshold: 60, total_years_experience: 9.2,
  primary_skills: JSON.stringify(['Reliability', 'Preventive Maintenance', 'Root Cause Analysis', 'Maintenance Planning']),
  target_roles: JSON.stringify(['Maintenance Engineer (Power Plant)']) };
const farhan = { id: 'farhan_shaikh', qualification_threshold: 70, total_years_experience: 9,
  primary_skills: JSON.stringify(['HubSpot', 'Workflow Automation', 'CRM Configuration', 'Zapier', 'API Integrations']),
  target_roles: JSON.stringify(['Implementation Manager']) };
const PLANT = 'Plan preventive maintenance of boilers and turbines at our power plant, lead root cause analysis and maintenance planning.';
const OPS = 'Own implementation: CRM configuration with HubSpot, workflow automation with Zapier and API integrations through go-live.';
const post = (title, location, description, remote) => ({ id: 'x', title, company: 'Acme', url: 'https://boards.greenhouse.io/acme/jobs/1', location, description, remote, source: 'greenhouse' });

test('marker bumped for the Indiana rule', () => { assert.equal(RULES_MARKER, 'profile_v30'); });

test('a known Indiana city or a US ZIP after IN is Indiana, without any American wording', () => {
  for (const l of ['Portage, IN', 'Indianapolis, IN', 'Evansville, IN', 'South Bend, IN', 'Fort Wayne, IN', 'Petersburg, IN', 'PORTAGE, IN', 'Portage, IN 46368', 'Smalltown, IN 47130']) {
    assert.ok(indianaPlace(l, PLANT, 'greenhouse'), l);
  }
});

test('Indian places with the ISO code stay India', () => {
  for (const l of ['Pithampur, IN', 'Pune, in', 'Noida, UP, in', 'Bangalore, KA, IN, 560066', 'Salem, IN', 'Satara, MH, IN', 'Bap, IN, 342301']) {
    assert.ok(!indianaPlace(l, PLANT, 'successfactors'), l);
  }
  assert.ok(!indianaPlace('Lafayette, IN', 'Our plant in Pune, India.', 'workday'), 'the text names India');
});

test('Sana: a plant job in Indiana is no longer an on-site job in India', () => {
  for (const l of ['Portage, IN', 'Indianapolis, IN', 'Petersburg, IN']) {
    const e = evaluate(sana, post('Maintenance Supervisor – Stationary Plants', l, PLANT, false));
    assert.notEqual(e.eligibility, 'ELIGIBLE', `${l}: ${e.reason}`);
  }
  const india = evaluate(sana, post('Maintenance Engineer (Power Plant)', 'Pithampur, IN', PLANT, false));
  assert.equal(india.eligibility, 'ELIGIBLE', india.reason);
});

test('Farhan: a remote job in Indianapolis is not remote from India', () => {
  const e = evaluate(farhan, post('Implementation Manager', 'Indianapolis, IN', OPS, true));
  assert.notEqual(e.eligibility, 'ELIGIBLE', e.reason);
});
