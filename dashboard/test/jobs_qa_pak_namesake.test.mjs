// Live list 17 Dec: 'Senior Lifecycle Operations Specialist', place 'Lahore, Punjab, PAK' (Built In), was shown on Farhan's Best matches as remote
// from India, because 'Punjab' is also an Indian state and the three-letter code PAK was not read. A three-letter country code now marks the
// namesake as the other country's place, as the spelled-out name already did. No personal data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { indianPlace, foreignLocation, evaluate } from '../worker/discovery.ts';

const farhan = { id: 'farhan_shaikh', qualification_threshold: 70, total_years_experience: 9,
  primary_skills: JSON.stringify(['Workflow Automation', 'CRM Configuration', 'Process Design', 'Stakeholder Management']),
  target_roles: JSON.stringify(['Revenue Operations Specialist', 'CRM Operations Specialist']) };

test('a namesake place followed by another country\'s three-letter code is abroad', () => {
  for (const l of ['Lahore, Punjab, PAK', 'Hyderabad, Sindh, PAK', 'Karachi, PAK', 'Dhaka, BGD', 'Colombo, LKA']) {
    assert.equal(indianPlace(l), false, l);
    assert.equal(foreignLocation(l), true, l);
  }
});

test('Indian places are unchanged', () => {
  for (const l of ['Mohali, Punjab, IND', 'Punjab, India', 'Hyderabad, Telangana, IND', 'Chennai, TN, IN', 'Bengaluru, Karnataka, IND', 'Hyderabad']) {
    assert.equal(indianPlace(l), true, l);
    assert.equal(foreignLocation(l), false, l);
  }
});

test('the live posting is no longer eligible as remote from India', () => {
  const e = evaluate(farhan, { id: 'x', title: 'Senior Lifecycle Operations Specialist', company: 'Acme', url: 'https://e.com/x', location: 'Lahore, Punjab, PAK',
    description: 'Run lifecycle operations: CRM configuration, workflow automation, process design and stakeholder management.', remote: true, source: 'builtin' });
  assert.notEqual(e.eligibility, 'ELIGIBLE', e.reason);
});
